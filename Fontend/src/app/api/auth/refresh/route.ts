import { NextRequest, NextResponse } from 'next/server';

import {
  applyHttpOnlyAuthCookies,
  applyNoStoreHeaders,
  proxyAuthToDjango,
  sanitizeAuthResponseBody,
} from '@/lib/serverAuth';

export async function POST(request: NextRequest) {
  const refreshToken =
    request.cookies.get('pharmacy_refresh_token')?.value.trim() || '';

  if (!refreshToken) {
    return applyNoStoreHeaders(
      NextResponse.json({ detail: 'No active refresh session cookie.' }, { status: 401 })
    );
  }

  const upstream = await proxyAuthToDjango(request, '/auth/refresh/', {
    method: 'POST',
    bodyText: JSON.stringify({ refresh: refreshToken }),
  });

  if (!upstream) {
    return applyNoStoreHeaders(
      NextResponse.json(
        { detail: 'Token refresh service is unavailable.' },
        { status: 503 }
      )
    );
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await upstream.json()) as Record<string, unknown>;
  } catch {
    data = { detail: 'Invalid refresh response.' };
  }

  if (!upstream.ok || typeof data.access !== 'string' || !data.access) {
    const errResp = applyNoStoreHeaders(
      NextResponse.json(data, { status: upstream.status === 400 ? 401 : upstream.status })
    );
    return errResp;
  }

  const resp = applyNoStoreHeaders(
    NextResponse.json(sanitizeAuthResponseBody(data), { status: 200 })
  );
  const rotatedRefresh = typeof data.refresh === 'string' && data.refresh ? data.refresh : undefined;
  applyHttpOnlyAuthCookies(resp, request, data.access, rotatedRefresh);
  return resp;
}
