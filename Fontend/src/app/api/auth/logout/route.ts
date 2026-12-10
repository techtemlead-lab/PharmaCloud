import { NextRequest, NextResponse } from 'next/server';

import {
  applyNoStoreHeaders,
  clearHttpOnlyAuthCookies,
  proxyAuthToDjango,
} from '@/lib/serverAuth';

export async function POST(request: NextRequest) {
  const refreshToken =
    request.cookies.get('pharmacy_refresh_token')?.value.trim() || '';
  const accessCookie =
    request.cookies.get('pharmacy_access_token')?.value.trim() || '';

  const forwardedHeaders = new Headers(request.headers);
  if (!forwardedHeaders.get('authorization') && accessCookie) {
    forwardedHeaders.set('authorization', `Bearer ${accessCookie}`);
  }
  const enrichedReq = new NextRequest(request.url, {
    method: 'POST',
    headers: forwardedHeaders,
  });

  await proxyAuthToDjango(enrichedReq, '/auth/logout/', {
    method: 'POST',
    bodyText: JSON.stringify(refreshToken ? { refresh: refreshToken } : {}),
  });

  const resp = applyNoStoreHeaders(
    NextResponse.json({ detail: 'Logged out successfully.' }, { status: 200 })
  );
  clearHttpOnlyAuthCookies(resp);
  return resp;
}
