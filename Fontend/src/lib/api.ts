import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import Cookies from 'js-cookie';

import { decodeJwtPayload } from '@/lib/authToken';
import { extractSubdomainFromHost } from '@/lib/subdomain';
import {
  clearMemoryAccessToken,
  getMemoryAccessToken,
  setMemoryAccessToken,
} from '@/lib/tokenMemory';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000/api';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = getMemoryAccessToken();
  const decoded = token ? decodeJwtPayload(token) : null;
  const hostSlug =
    typeof window !== 'undefined' ? extractSubdomainFromHost(window.location.host) : null;
  const tenantSlug =
    decoded?.actor_type === 'PATIENT'
      ? hostSlug
      : hostSlug || Cookies.get('pharmacy_tenant_slug');

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (tenantSlug) {
    config.headers['X-Tenant-Slug'] = tenantSlug;
  }
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    if (config.headers && 'delete' in config.headers && typeof config.headers.delete === 'function') {
      config.headers.delete('Content-Type');
    } else if (config.headers) {
      delete (config.headers as Record<string, unknown>)['Content-Type'];
    }
  }
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessTokenFromCookie(): Promise<string | null> {
  if (typeof window === 'undefined') return null;

  const runRefresh = async (): Promise<string | null> => {
    try {
      // First check if another tab already rotated and updated the HttpOnly access cookie
      const sessRes = await axios.get<{ authenticated?: boolean; access?: string }>(
        '/api/auth/session',
        { withCredentials: true, timeout: 10000 }
      );
      if (sessRes.data?.authenticated && sessRes.data.access) {
        const existingOrRefreshed = sessRes.data.access;
        if (existingOrRefreshed !== getMemoryAccessToken()) {
          setMemoryAccessToken(existingOrRefreshed);
          window.dispatchEvent(
            new CustomEvent('pharmacloud:token-refreshed', { detail: existingOrRefreshed })
          );
          return existingOrRefreshed;
        }
      }

      // Otherwise exchange HttpOnly refresh cookie for a fresh token pair
      const res = await axios.post<{ access?: string }>(
        '/api/auth/refresh',
        {},
        { withCredentials: true, timeout: 10000 }
      );
      const newAccess = res.data?.access;
      if (!newAccess) return null;
      setMemoryAccessToken(newAccess);
      window.dispatchEvent(new CustomEvent('pharmacloud:token-refreshed', { detail: newAccess }));
      return newAccess;
    } catch {
      return null;
    }
  };

  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    try {
      return await navigator.locks.request('pharmacloud_auth_refresh', runRefresh);
    } catch {
      return runRefresh();
    }
  }
  return runRefresh();
}

function expireClientSession() {
  clearMemoryAccessToken();
  Cookies.remove('pharmacy_tenant_slug', { path: '/' });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem('pharmacloud_auth_session');
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new Event('pharmacloud:session-expired'));
  }
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
    const status = error.response?.status;
    const reqUrl = original?.url || '';

    const isAuthLifecycleEndpoint =
      reqUrl.includes('/auth/login') ||
      reqUrl.includes('/auth/refresh') ||
      reqUrl.includes('/auth/logout') ||
      reqUrl.includes('/auth/register');

    if (status === 401 && original && !isAuthLifecycleEndpoint) {
      if (!original._retry) {
        original._retry = true;
        if (!refreshPromise) {
          refreshPromise = refreshAccessTokenFromCookie().finally(() => {
            refreshPromise = null;
          });
        }
        const nextAccess = await refreshPromise;
        if (nextAccess) {
          original.headers.Authorization = `Bearer ${nextAccess}`;
          return apiClient.request(original);
        }
      }
      expireClientSession();
    }
    return Promise.reject(error);
  }
);

export function extractApiError(error: unknown): string {
  if (error instanceof AxiosError) {
    const data = error.response?.data;
    if (typeof data === 'string') return data;
    if (data && typeof data === 'object') {
      if ('detail' in data && typeof data.detail === 'string') return data.detail;
      const entries = Object.entries(data as Record<string, unknown>);
      if (entries.length > 0) {
        const [field, msgs] = entries[0];
        if (Array.isArray(msgs) && msgs.length > 0) {
          return `${field}: ${String(msgs[0])}`;
        }
        return `${field}: ${String(msgs)}`;
      }
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return 'An unexpected error occurred.';
}

export function resolveMediaUrl(url: string | null | undefined): string {
  const clean = (url || '').trim();
  if (!clean) return '';
  if (
    clean.startsWith('http://') ||
    clean.startsWith('https://') ||
    clean.startsWith('blob:') ||
    clean.startsWith('data:')
  ) {
    return clean;
  }
  const backendOrigin = API_BASE_URL.replace(/\/api\/?$/, '');
  return `${backendOrigin}${clean.startsWith('/') ? '' : '/'}${clean}`;
}
