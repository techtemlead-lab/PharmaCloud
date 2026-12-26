import { NextRequest, NextResponse } from 'next/server';

import {
  decodeJwtPayload,
  deriveRoleFromTokenPayload,
  isTokenExpired,
} from '@/lib/authToken';
import {
  canAccessRoute,
  getExpectedPortalForRoute,
  isKnownDashboardRoute,
  isPublicRoute,
  type EffectivePortalRole,
} from '@/lib/rbac';
import { applyHttpOnlyAuthCookies } from '@/lib/serverAuth';
import {
  extractSubdomainFromHost,
  getConfiguredRootDomain,
  ROOT_DOMAIN_COOKIE_NAME,
} from '@/lib/subdomain';

const INTERNAL_API_BASE = (
  process.env.INTERNAL_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://127.0.0.1:8000/api'
).replace(/\/$/, '');

function getApiBaseCandidates(): string[] {
  if (process.env.INTERNAL_API_URL) {
    return [INTERNAL_API_BASE];
  }
  const candidates = [INTERNAL_API_BASE];
  if (INTERNAL_API_BASE.includes('127.0.0.1')) {
    candidates.push(INTERNAL_API_BASE.replace('127.0.0.1', 'localhost'));
  } else if (INTERNAL_API_BASE.includes('localhost')) {
    candidates.push(INTERNAL_API_BASE.replace('localhost', '127.0.0.1'));
  }
  candidates.push('http://backend:8000/api');
  return Array.from(new Set(candidates));
}

const VALID_ROLES = new Set<EffectivePortalRole>([
  'SUPER_ADMIN',
  'PHARMACY_OWNER',
  'STAFF',
  'DOCTOR',
  'PATIENT',
]);

function applyNoStoreHeaders(resp: NextResponse): NextResponse {
  resp.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  resp.headers.set('Pragma', 'no-cache');
  resp.headers.set('Vary', 'Cookie');
  return resp;
}

function attachRootDomainCookie(
  resp: NextResponse,
  request: NextRequest,
  rootDomain: string
): NextResponse {
  if (!rootDomain) return resp;
  if (request.cookies.get(ROOT_DOMAIN_COOKIE_NAME)?.value === rootDomain) {
    return resp;
  }
  const forwardedProto = (
    request.headers.get('x-forwarded-proto') ||
    request.nextUrl.protocol.replace(':', '') ||
    'http'
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  resp.cookies.set(ROOT_DOMAIN_COOKIE_NAME, rootDomain, {
    path: '/',
    sameSite: 'lax',
    httpOnly: false,
    secure: forwardedProto === 'https',
  });
  return resp;
}

function buildRequestOrigin(request: NextRequest, hostHeader: string): string {
  const protoHeader = (
    request.headers.get('x-forwarded-proto') ||
    request.nextUrl.protocol.replace(':', '') ||
    'http'
  )
    .split(',')[0]
    .trim();
  const protocol = protoHeader.endsWith(':') ? protoHeader : `${protoHeader}:`;
  const cleanHost = hostHeader.split(',')[0].trim() || request.nextUrl.host;
  return `${protocol}//${cleanHost}`;
}

function buildRootOriginParts(request: NextRequest, hostHeader: string): {
  protocol: string;
  rootHostWithPort: string;
} {
  const protoHeader = (
    request.headers.get('x-forwarded-proto') ||
    request.nextUrl.protocol.replace(':', '') ||
    'http'
  )
    .split(',')[0]
    .trim();
  const protocol = protoHeader.endsWith(':') ? protoHeader : `${protoHeader}:`;

  const [rawHostname = 'localhost', rawPort = ''] = hostHeader.split(',')[0].trim().toLowerCase().split(':');
  const configuredRoot = getConfiguredRootDomain();
  let rootHostname = rawHostname === '127.0.0.1' ? 'localhost' : rawHostname;
  const sub = extractSubdomainFromHost(hostHeader);
  if (sub) {
    if (rootHostname === `${sub}.localhost`) {
      rootHostname = 'localhost';
    } else if (rootHostname.startsWith(`${sub}.`)) {
      rootHostname = rootHostname.slice(sub.length + 1);
    }
  } else if (configuredRoot && (rootHostname === configuredRoot || rootHostname === `www.${configuredRoot}`)) {
    rootHostname = configuredRoot;
  }
  const portSuffix = rawPort ? `:${rawPort}` : '';
  return { protocol, rootHostWithPort: `${rootHostname}${portSuffix}` };
}

interface MePayload {
  actor_type?: string;
  effective_role?: string;
  user?: { user_type?: string };
  tenant?: { slug_subdomain?: string } | null;
  permissions?: unknown;
}

async function tryRefreshAccessToken(
  refreshToken: string
): Promise<{ access: string; refresh?: string } | null> {
  if (!refreshToken) return null;
  for (const apiBase of getApiBaseCandidates()) {
    try {
      const res = await fetch(`${apiBase}/auth/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: refreshToken }),
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { access?: string; refresh?: string };
      if (typeof data?.access === 'string' && data.access) {
        return {
          access: data.access,
          refresh: typeof data.refresh === 'string' && data.refresh ? data.refresh : undefined,
        };
      }
      return null;
    } catch {
      // Try alternate loopback host if network fetch fails
    }
  }
  return null;
}

async function verifyTokenLive(
  accessToken: string,
  tenantSlug?: string | null
): Promise<{ status: number; payload: MePayload | null } | null> {
  for (const apiBase of getApiBaseCandidates()) {
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      };
      if (tenantSlug) {
        headers['X-Tenant-Slug'] = tenantSlug;
      }
      const res = await fetch(`${apiBase}/auth/me/`, {
        method: 'GET',
        headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(6000),
      });
      let payload: MePayload | null = null;
      if (res.ok) {
        payload = (await res.json()) as MePayload;
      }
      return { status: res.status, payload };
    } catch {
      // Try alternate loopback host if network fetch fails
    }
  }
  return null;
}

function resolveVerifiedRoleFromMe(mePayload: MePayload): EffectivePortalRole | null {
  if (
    mePayload.effective_role &&
    VALID_ROLES.has(mePayload.effective_role as EffectivePortalRole)
  ) {
    return mePayload.effective_role as EffectivePortalRole;
  }
  if (mePayload.actor_type === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (mePayload.actor_type === 'PATIENT') return 'PATIENT';
  if (mePayload.actor_type === 'STAFF') {
    const ut = String(mePayload.user?.user_type || '').toUpperCase();
    if (ut === 'DOCTOR') return 'DOCTOR';
    if (ut === 'OWNER' || ut === 'MANAGER') return 'PHARMACY_OWNER';
    return 'STAFF';
  }
  return null;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hostHeader = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  const configuredRoot = getConfiguredRootDomain();
  const subdomain = extractSubdomainFromHost(hostHeader);
  const pathStorefrontMatch = pathname.match(/^\/t\/([a-z0-9-]+)(?:\/(.*))?$/i);

  // Redirect legacy `/t/<slug>` and `/t/<slug>/<rest>` paths cleanly to real subdomain `<slug>.localhost:3000/<rest>`
  if (pathStorefrontMatch) {
    const targetSlug = pathStorefrontMatch[1].toLowerCase();
    const restPath = pathStorefrontMatch[2] ? `/${pathStorefrontMatch[2].replace(/^\/+/, '')}` : '/';
    const { protocol, rootHostWithPort } = buildRootOriginParts(request, hostHeader);
    const targetUrl = `${protocol}//${targetSlug}.${rootHostWithPort}${restPath}${search || ''}`;
    return NextResponse.redirect(targetUrl, 307);
  }

  const requestHeaders = new Headers(request.headers);
  if (subdomain) {
    requestHeaders.set('x-tenant-subdomain', subdomain);

    // Internally serve `/storefront/<slug>` and its public sub-routes
    if (pathname === '/') {
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = `/storefront/${subdomain}`;
      return attachRootDomainCookie(
        NextResponse.rewrite(rewriteUrl, { request: { headers: requestHeaders } }),
        request,
        configuredRoot
      );
    }

    if (
      pathname === '/medicines' ||
      pathname.startsWith('/medicines/') ||
      pathname === '/doctors' ||
      pathname.startsWith('/doctors/') ||
      pathname === '/track-order' ||
      pathname.startsWith('/track-order/')
    ) {
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = `/storefront/${subdomain}${pathname}`;
      return attachRootDomainCookie(
        NextResponse.rewrite(rewriteUrl, { request: { headers: requestHeaders } }),
        request,
        configuredRoot
      );
    }

    if (pathname === '/register' || pathname === '/signup') {
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = `/storefront/${subdomain}/register`;
      return attachRootDomainCookie(
        NextResponse.rewrite(rewriteUrl, { request: { headers: requestHeaders } }),
        request,
        configuredRoot
      );
    }
  }

  // Server-side JWT Access Token & RBAC permission enforcement for private dashboard routes
  if (!isPublicRoute(pathname) && isKnownDashboardRoute(pathname)) {
    const reqOrigin = buildRequestOrigin(request, hostHeader);
    const expectedPortal = getExpectedPortalForRoute(pathname);
    const allAccessCookies = Array.from(
      new Set(
        request.cookies
          .getAll('pharmacy_access_token')
          .map((c) => c.value.trim())
          .filter(Boolean)
      )
    );
    const hasDuplicateAccessCookies = allAccessCookies.length > 1;
    const refreshToken =
      request.cookies
        .getAll('pharmacy_refresh_token')
        .map((c) => c.value.trim())
        .find(Boolean) || '';

    const redirectToLogin = (reason: string, clearCookies: boolean): NextResponse => {
      const loginUrl = new URL('/login', reqOrigin);
      loginUrl.searchParams.set('next', `${pathname}${search || ''}`);
      loginUrl.searchParams.set('portal', expectedPortal);
      loginUrl.searchParams.set('reason', reason);
      const resp = applyNoStoreHeaders(NextResponse.redirect(loginUrl, 307));
      if (clearCookies) {
        resp.cookies.delete('pharmacy_access_token');
        resp.cookies.delete('pharmacy_refresh_token');
        resp.cookies.delete('pharmacy_tenant_slug');
      }
      return resp;
    };

    if (allAccessCookies.length === 0 && !refreshToken) {
      if (!subdomain && expectedPortal === 'PATIENT') {
        const loginUrl = new URL('/login', reqOrigin);
        loginUrl.searchParams.set('portal', 'PATIENT');
        loginUrl.searchParams.set('reason', 'patient_subdomain_required');
        return applyNoStoreHeaders(NextResponse.redirect(loginUrl, 307));
      }
      return redirectToLogin('auth_required', false);
    }

    // Prefer structurally valid, non-expired access tokens first when duplicate cookies exist
    const validCandidates = allAccessCookies.filter((tok) => {
      const decoded = decodeJwtPayload(tok);
      return Boolean(decoded && deriveRoleFromTokenPayload(decoded) && !isTokenExpired(decoded));
    });

    let meResult: { status: number; payload: MePayload | null } | null = null;
    let verifiedAccessToken: string | null = null;
    let refreshedToken: string | null = null;
    let rotatedRefreshToken: string | undefined = undefined;

    for (const candidate of validCandidates) {
      const res = await verifyTokenLive(candidate, subdomain);
      if (res && res.status === 200 && res.payload) {
        meResult = res;
        verifiedAccessToken = candidate;
        break;
      }
      if (!meResult) {
        meResult = res;
      }
    }

    // If no valid access cookie succeeded, attempt refresh using the refresh cookie
    if ((!meResult || meResult.status !== 200) && refreshToken) {
      const refreshedPair = await tryRefreshAccessToken(refreshToken);
      if (refreshedPair?.access) {
        const refreshedCheck = await verifyTokenLive(refreshedPair.access, subdomain);
        meResult = refreshedCheck;
        if (refreshedCheck && refreshedCheck.status === 200 && refreshedCheck.payload) {
          verifiedAccessToken = refreshedPair.access;
          refreshedToken = refreshedPair.access;
          rotatedRefreshToken = refreshedPair.refresh;
        }
      }
    }

    if (allAccessCookies.length > 0 && validCandidates.length === 0 && !refreshedToken && (!meResult || meResult.status !== 200)) {
      return redirectToLogin('token_expired', true);
    }

    if (meResult && (meResult.status === 401 || meResult.status === 403)) {
      return redirectToLogin('session_invalid', true);
    }

    // Pure server-to-server network failure while structurally valid non-expired JWT exists:
    // validate claims/tenant isolation/RBAC here and let AppProviders perform live /auth/me/ verification on client.
    if (!meResult && validCandidates.length > 0) {
      const fallbackTokenStr = validCandidates[0];
      const decodedFallback = decodeJwtPayload(fallbackTokenStr);
      const fallbackRole = deriveRoleFromTokenPayload(decodedFallback);
      const fallbackPerms = Array.isArray(decodedFallback?.permissions)
        ? decodedFallback.permissions.map((p) => String(p))
        : [];

      if (
        fallbackRole === 'PATIENT' &&
        subdomain &&
        decodedFallback?.tenant_slug &&
        decodedFallback.tenant_slug.toLowerCase() !== subdomain.toLowerCase()
      ) {
        return redirectToLogin('session_invalid', true);
      }

      if (!fallbackRole || !canAccessRoute(fallbackRole, pathname, fallbackPerms)) {
        const deniedUrl = new URL('/access-denied', reqOrigin);
        deniedUrl.searchParams.set('from', pathname);
        deniedUrl.searchParams.set('required', expectedPortal);
        deniedUrl.searchParams.set('current', fallbackRole || 'UNKNOWN');
        return applyNoStoreHeaders(NextResponse.redirect(deniedUrl, 307));
      }

      return applyNoStoreHeaders(NextResponse.next({ request: { headers: requestHeaders } }));
    }

    if (!meResult || meResult.status !== 200 || !meResult.payload || !verifiedAccessToken) {
      return redirectToLogin('auth_unavailable', false);
    }

    const verifiedRole = resolveVerifiedRoleFromMe(meResult.payload);
    const verifiedPermissions = Array.isArray(meResult.payload.permissions)
      ? meResult.payload.permissions.map((p) => String(p))
      : [];

    const cookieToPersist =
      refreshedToken || (hasDuplicateAccessCookies ? verifiedAccessToken : null);

    if (!verifiedRole || !canAccessRoute(verifiedRole, pathname, verifiedPermissions)) {
      const deniedUrl = new URL('/access-denied', reqOrigin);
      deniedUrl.searchParams.set('from', pathname);
      deniedUrl.searchParams.set('required', expectedPortal);
      deniedUrl.searchParams.set('current', verifiedRole || 'UNKNOWN');
      const deniedResp = applyNoStoreHeaders(NextResponse.redirect(deniedUrl, 307));
      if (cookieToPersist || rotatedRefreshToken) {
        applyHttpOnlyAuthCookies(deniedResp, request, cookieToPersist, rotatedRefreshToken);
      }
      return deniedResp;
    }

    // Never allow a PATIENT session to use /patient-portal on the root SaaS domain — send to their pharmacy subdomain
    if (!subdomain && verifiedRole === 'PATIENT') {
      const decodedVerified = decodeJwtPayload(verifiedAccessToken);
      const patientSlug = (
        meResult.payload.tenant?.slug_subdomain ||
        decodedVerified?.tenant_slug ||
        ''
      )
        .trim()
        .toLowerCase();
      if (patientSlug) {
        const { protocol, rootHostWithPort } = buildRootOriginParts(request, hostHeader);
        const redirectResp = applyNoStoreHeaders(
          NextResponse.redirect(
            `${protocol}//${patientSlug}.${rootHostWithPort}${pathname}${search || ''}`,
            307
          )
        );
        if (cookieToPersist || rotatedRefreshToken) {
          applyHttpOnlyAuthCookies(redirectResp, request, cookieToPersist, rotatedRefreshToken);
        }
        return redirectResp;
      }
      return redirectToLogin('patient_subdomain_required', true);
    }

    const passResp = applyNoStoreHeaders(
      NextResponse.next({ request: { headers: requestHeaders } })
    );
    if (cookieToPersist || rotatedRefreshToken) {
      applyHttpOnlyAuthCookies(passResp, request, cookieToPersist, rotatedRefreshToken);
    }
    return attachRootDomainCookie(passResp, request, configuredRoot);
  }

  return attachRootDomainCookie(
    NextResponse.next({ request: { headers: requestHeaders } }),
    request,
    configuredRoot
  );
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
