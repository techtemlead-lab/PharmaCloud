import { getMemoryAccessToken } from '@/lib/tokenMemory';

export function getWsBaseUrl(): string {
  const explicitWs = process.env.NEXT_PUBLIC_WS_URL;
  if (explicitWs) {
    return explicitWs.replace(/\/+$/, '');
  }

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000/api';
  const strippedApi = apiUrl.replace(/\/api\/?$/, '');
  if (strippedApi.startsWith('https://')) {
    return strippedApi.replace(/^https:\/\//, 'wss://');
  }
  if (strippedApi.startsWith('http://')) {
    return strippedApi.replace(/^http:\/\//, 'ws://');
  }
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.hostname}:8000`;
  }
  return 'ws://127.0.0.1:8000';
}

export function buildWsUrl(path: string, explicitToken?: string | null): string | null {
  const token = explicitToken || getMemoryAccessToken();
  if (!token) return null;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const sep = cleanPath.includes('?') ? '&' : '?';
  return `${getWsBaseUrl()}${cleanPath}${sep}token=${encodeURIComponent(token)}`;
}
