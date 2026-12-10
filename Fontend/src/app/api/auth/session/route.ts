import { NextRequest, NextResponse } from 'next/server';

import {
  applyHttpOnlyAuthCookies,
  applyNoStoreHeaders,
  clearHttpOnlyAuthCookies,
  proxyAuthToDjango,
  sanitizeAuthResponseBody,
} from '@/lib/serverAuth';
import { extractSubdomainFromHost } from '@/lib/subdomain';

/**
 * Read-only-first session hydration endpoint.
 * 1. Verifies existing HttpOnly `pharmacy_access_token` via `/auth/me/` WITHOUT rotating refresh tokens.
 * 2. Only rotates `pharmacy_refresh_token` if access token is missing or invalid/expired.
 * 3. Always returns HTTP 200 `{ authenticated: false }` when unauthenticated to avoid noisy 401 console errors.
 */
export async function GET(request: NextRequest) {
  const accessToken =
    request.cookies.get('pharmacy_access_token')?.value.trim() || '';
  const refreshToken =
    request.cookies.get('pharmacy_refresh_token')?.value.trim() || '';

  if (!accessToken && !refreshToken) {
    return applyNoStoreHeaders(
      NextResponse.json({ authenticated: false }, { status: 200 })
    );
  }

  const hostHeader =
    request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  const subdomain = extractSubdomainFromHost(hostHeader);
  const extraHeaders: Record<string, string> = {};
  if (subdomain && !request.headers.get('x-tenant-slug')) {
    extraHeaders['X-Tenant-Slug'] = subdomain;
  }

  if (accessToken) {
    const meUpstream = await proxyAuthToDjango(request, '/auth/me/', {
      method: 'GET',
      extraHeaders: {
        ...extraHeaders,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (meUpstream && meUpstream.ok) {
      try {
        const meData = (await meUpstream.json()) as Record<string, unknown>;
        return applyNoStoreHeaders(
          NextResponse.json(
            {
              authenticated: true,
              access: accessToken,
              ...meData,
            },
            { status: 200 }
          )
        );
      } catch {
        // Fall through to refresh exchange
      }
    }
  }

  if (!refreshToken) {
    const resp = applyNoStoreHeaders(
      NextResponse.json({ authenticated: false }, { status: 200 })
    );
    if (accessToken) {
      resp.cookies.delete('pharmacy_access_token');
    }
    return resp;
  }

  const refreshUpstream = await proxyAuthToDjango(request, '/auth/refresh/', {
    method: 'POST',
    bodyText: JSON.stringify({ refresh: refreshToken }),
    extraHeaders,
  });

  if (!refreshUpstream) {
    return applyNoStoreHeaders(
      NextResponse.json(
        { authenticated: false, unavailable: true },
        { status: 503 }
      )
    );
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await refreshUpstream.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!refreshUpstream.ok || typeof data.access !== 'string' || !data.access) {
    const errResp = applyNoStoreHeaders(
      NextResponse.json({ authenticated: false }, { status: 200 })
    );
    if (
      refreshUpstream.status === 400 ||
      refreshUpstream.status === 401 ||
      refreshUpstream.status === 403
    ) {
      clearHttpOnlyAuthCookies(errResp);
    }
    return errResp;
  }

  const okResp = applyNoStoreHeaders(
    NextResponse.json(
      {
        authenticated: true,
        ...sanitizeAuthResponseBody(data),
      },
      { status: 200 }
    )
  );
  const rotatedRefresh =
    typeof data.refresh === 'string' && data.refresh ? data.refresh : undefined;
  applyHttpOnlyAuthCookies(okResp, request, data.access, rotatedRefresh);
  return okResp;
}
