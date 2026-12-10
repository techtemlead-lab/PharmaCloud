import { NextRequest, NextResponse } from 'next/server';

const INTERNAL_API_BASE = (
  process.env.INTERNAL_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://127.0.0.1:8000/api'
).replace(/\/$/, '');

export function getBackendApiCandidates(): string[] {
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

export function isSecureCookieRequest(request: NextRequest): boolean {
  const forwardedProto = (request.headers.get('x-forwarded-proto') || '').split(',')[0].trim();
  if (forwardedProto === 'https' || request.nextUrl.protocol === 'https:') {
    return true;
  }
  const host = (request.headers.get('host') || request.nextUrl.host || '').split(':')[0].toLowerCase();
  const isLocalDevHost =
    host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
  return process.env.NODE_ENV === 'production' && !isLocalDevHost;
}

export function applyNoStoreHeaders(resp: NextResponse): NextResponse {
  resp.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  resp.headers.set('Pragma', 'no-cache');
  resp.headers.set('Vary', 'Cookie');
  return resp;
}

export function applyHttpOnlyAuthCookies(
  resp: NextResponse,
  request: NextRequest,
  accessToken: string | null | undefined,
  refreshToken?: string | null
): void {
  const secure = isSecureCookieRequest(request);
  if (accessToken) {
    resp.cookies.set('pharmacy_access_token', accessToken, {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 15,
    });
  }
  if (refreshToken) {
    resp.cookies.set('pharmacy_refresh_token', refreshToken, {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });
  }
}

export function clearHttpOnlyAuthCookies(resp: NextResponse): void {
  resp.cookies.delete('pharmacy_access_token');
  resp.cookies.delete('pharmacy_refresh_token');
  resp.cookies.delete('pharmacy_tenant_slug');
}

export async function proxyAuthToDjango(
  request: NextRequest,
  djangoPath: string,
  options: {
    method?: 'POST' | 'GET';
    bodyText?: string;
    extraHeaders?: Record<string, string>;
  } = {}
): Promise<Response | null> {
  const cleanPath = djangoPath.startsWith('/') ? djangoPath : `/${djangoPath}`;
  const method = options.method || 'POST';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(options.extraHeaders || {}),
  };

  const authHeader = request.headers.get('authorization');
  if (authHeader) headers.Authorization = authHeader;

  const tenantSlugHeader = request.headers.get('x-tenant-slug');
  if (tenantSlugHeader) headers['X-Tenant-Slug'] = tenantSlugHeader;

  const cookieHeader = request.headers.get('cookie');
  if (cookieHeader) headers.Cookie = cookieHeader;

  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) headers['X-Forwarded-For'] = forwardedFor;

  const internalSecret = process.env.INTERNAL_PROXY_SECRET;
  if (internalSecret) headers['X-Internal-Proxy-Secret'] = internalSecret;

  for (const base of getBackendApiCandidates()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`${base}${cleanPath}`, {
          method,
          headers,
          body: method === 'GET' ? undefined : (options.bodyText ?? '{}'),
          cache: 'no-store',
          signal: AbortSignal.timeout(25000),
        });
        return res;
      } catch (err) {
        if (err instanceof Error && err.name === 'TimeoutError') {
          break;
        }
        // Retry once on transient keep-alive socket reset
      }
    }
  }
  return null;
}

export function sanitizeAuthResponseBody(data: Record<string, unknown>): Record<string, unknown> {
  const sanitized = { ...data };
  delete sanitized.refresh;
  return sanitized;
}
