export const RESERVED_SUBDOMAINS = new Set(['www', 'app', 'api', 'admin', 'localhost']);

/**
 * Extract the tenant subdomain slug from a Host header or URL host.
 * Supports `<slug>.localhost:3000` in local dev and `<slug>.domain.com` in production.
 */
export function extractSubdomainFromHost(hostHeader: string): string | null {
  const host = (hostHeader || '').split(':')[0].toLowerCase().trim();
  if (!host || host === '127.0.0.1' || host === 'localhost') {
    return null;
  }

  if (host.endsWith('.localhost')) {
    const sub = host.slice(0, -'.localhost'.length);
    if (sub && !sub.includes('.') && !RESERVED_SUBDOMAINS.has(sub)) {
      return sub;
    }
    return null;
  }

  const parts = host.split('.').filter(Boolean);
  if (parts.length >= 3) {
    const sub = parts[0];
    if (sub && !RESERVED_SUBDOMAINS.has(sub)) {
      return sub;
    }
  }
  return null;
}

export function getRootHostInfo(): { protocol: string; rootHost: string; port: string } {
  const envRoot = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || '').trim();
  if (envRoot) {
    const hasProto = envRoot.startsWith('http://') || envRoot.startsWith('https://');
    try {
      const parsed = new URL(hasProto ? envRoot : `https://${envRoot}`);
      const host = parsed.hostname.toLowerCase();
      const protocol = hasProto
        ? parsed.protocol
        : host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1'
          ? 'http:'
          : 'https:';
      return {
        protocol,
        rootHost: host === '127.0.0.1' ? 'localhost' : host,
        port: parsed.port || '',
      };
    } catch {
      // Fallback to browser/default detection below
    }
  }

  if (typeof window !== 'undefined') {
    const protocol = window.location.protocol || 'http:';
    const port = window.location.port || '';
    const hostname = (window.location.hostname || 'localhost').toLowerCase();
    if (hostname === '127.0.0.1' || hostname === 'localhost' || hostname.endsWith('.localhost')) {
      return { protocol, rootHost: 'localhost', port };
    }
    const parts = hostname.split('.').filter(Boolean);
    const rootHost = parts.length >= 3 ? parts.slice(1).join('.') : hostname;
    return { protocol, rootHost, port };
  }

  return { protocol: 'http:', rootHost: 'localhost', port: '3000' };
}

function normalizePath(path: string): string {
  const clean = (path || '/').trim();
  if (!clean) return '/';
  return clean.startsWith('/') ? clean : `/${clean}`;
}

/**
 * Build full tenant storefront URL (e.g. `http://dhaka-care.localhost:3000/`).
 */
export function getTenantStorefrontUrl(slug: string, path = '/'): string {
  const cleanSlug = (slug || '').trim().toLowerCase();
  if (!cleanSlug) return getPlatformUrl(path);
  const { protocol, rootHost, port } = getRootHostInfo();
  const portSuffix = port ? `:${port}` : '';
  return `${protocol}//${cleanSlug}.${rootHost}${portSuffix}${normalizePath(path)}`;
}

/**
 * Build human-readable storefront host string (e.g. `dhaka-care.localhost:3000`).
 */
export function getTenantDisplayHost(slug: string): string {
  const cleanSlug = (slug || '').trim().toLowerCase();
  const { rootHost, port } = getRootHostInfo();
  const portSuffix = port ? `:${port}` : '';
  return cleanSlug ? `${cleanSlug}.${rootHost}${portSuffix}` : `${rootHost}${portSuffix}`;
}

/**
 * Build root platform URL (e.g. `http://localhost:3000/login`).
 */
export function getPlatformUrl(path = '/'): string {
  const { protocol, rootHost, port } = getRootHostInfo();
  const portSuffix = port ? `:${port}` : '';
  return `${protocol}//${rootHost}${portSuffix}${normalizePath(path)}`;
}
