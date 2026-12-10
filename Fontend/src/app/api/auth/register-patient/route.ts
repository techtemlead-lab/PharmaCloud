import { NextRequest, NextResponse } from 'next/server';

import {
  applyHttpOnlyAuthCookies,
  applyNoStoreHeaders,
  proxyAuthToDjango,
  sanitizeAuthResponseBody,
} from '@/lib/serverAuth';

export async function POST(request: NextRequest) {
  const bodyText = await request.text();
  const upstream = await proxyAuthToDjango(request, '/auth/register-patient/', {
    method: 'POST',
    bodyText: bodyText || '{}',
  });

  if (!upstream) {
    return applyNoStoreHeaders(
      NextResponse.json(
        { detail: 'Patient registration service is unavailable.' },
        { status: 503 }
      )
    );
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await upstream.json()) as Record<string, unknown>;
  } catch {
    data = { detail: 'Invalid response from registration server.' };
  }

  if (!upstream.ok) {
    return applyNoStoreHeaders(NextResponse.json(data, { status: upstream.status }));
  }

  const access = typeof data.access === 'string' ? data.access : '';
  const refresh = typeof data.refresh === 'string' ? data.refresh : '';
  const resp = applyNoStoreHeaders(
    NextResponse.json(sanitizeAuthResponseBody(data), { status: upstream.status })
  );
  applyHttpOnlyAuthCookies(resp, request, access, refresh);
  return resp;
}
