export const RESERVED_SUBDOMAINS = new Set([
  'www',
  'app',
  'api',
  'admin',
  'mail',
  'static',
  'media',
  'localhost',
  'backend',
]);

export const ROOT_DOMAIN_COOKIE_NAME = 'pharmacy_root_domain';

const IPV4_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$/;

export function normalizeHost(raw: string): string {
  let value = (raw || '').trim();
  if (!value) return '';
  if (value.includes(',')) {
    value = value.split(',')[0].trim();
  }
  if (value.includes('://')) {
    try {
      const parsed = new URL(value);
      value = parsed.hostname || '';
    } catch {
      value = value.replace(/^[a-z]+:\/\//i, '');
    }
  }
  value = value.split('/')[0].split('?')[0].split('#')[0].trim();
  if (value.startsWith('[') && value.includes(']')) {
    value = value.slice(1, value.indexOf(']'));
  } else {
    value = value.split(':')[0].trim();
  }
  return value.replace(/\.+$/, '').toLowerCase();
}

function parseCandidateRootDomain(raw?: string): string {
  let host = normalizeHost(raw || '');
  if (!host || host === 'localhost' || host === '127.0.0.1' || IPV4_PATTERN.test(host)) {
    return '';
  }
  if (host.startsWith('www.')) {
    host = host.slice(4);
  }
  return host;
}

function readRootDomainCookie(): string {
  if (typeof document === 'undefined') return '';
  const pairs = (document.cookie || '').split(';');
  const prefix = `${ROOT_DOMAIN_COOKIE_NAME}=`;
  for (const part of pairs) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return trimmed.slice(prefix.length);
      }
    }
  }
  return '';
}

export function getConfiguredRootDomain(override?: string): string {
  if (override !== undefined) {
    return parseCandidateRootDomain(override);
  }

  // Bracket notation prevents Next.js from statically inlining server runtime env vars
  const candidates = [
    typeof process !== 'undefined' ? process.env['PRIMARY_DOMAIN'] : '',
    typeof process !== 'undefined' ? process.env['ROOT_DOMAIN'] : '',
    readRootDomainCookie(),
    process.env.NEXT_PUBLIC_ROOT_DOMAIN || '',
  ];

  for (const candidate of candidates) {
    const parsed = parseCandidateRootDomain(candidate);
    if (parsed) {
      return parsed;
    }
  }
  return '';
}

/**
 * Extract the tenant subdomain slug from a Host header or URL host.
 * Supports `<slug>.localhost:3000` in local dev and `<slug>.<rootDomain>` in production.
 * When a root domain (e.g. `pharma.techteamlead.com`) is configured, the root domain itself
 * and `www.<root>` cleanly return `null` rather than misparsing the first label as a tenant slug.
 */
export function extractSubdomainFromHost(
  hostHeader: string,
  rootDomainOverride?: string
): string | null {
  const host = normalizeHost(hostHeader);
  if (!host || host === '127.0.0.1' || host === 'localhost' || host === 'backend' || IPV4_PATTERN.test(host)) {
    return null;
  }

  if (host.endsWith('.localhost')) {
    const sub = host.slice(0, -'.localhost'.length);
    if (sub && !sub.includes('.') && !RESERVED_SUBDOMAINS.has(sub)) {
      return sub;
    }
    return null;
  }

  const configuredRoot = getConfiguredRootDomain(rootDomainOverride);
  if (configuredRoot) {
    if (host === configuredRoot || host === `www.${configuredRoot}`) {
      return null;
    }
    const suffix = `.${configuredRoot}`;
    if (host.endsWith(suffix)) {
      const sub = host.slice(0, -suffix.length);
      if (sub && !sub.includes('.') && !RESERVED_SUBDOMAINS.has(sub)) {
        return sub;
      }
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
  const normalizedConfiguredRoot = getConfiguredRootDomain();
  const browserProtocol =
    typeof window !== 'undefined' ? window.location.protocol || '' : '';
  const browserPort =
    typeof window !== 'undefined' ? window.location.port || '' : '';

  if (normalizedConfiguredRoot) {
    let parsedProto = '';
    let parsedPort = '';
    if (envRoot && (envRoot.startsWith('http://') || envRoot.startsWith('https://'))) {
      try {
        const parsed = new URL(envRoot);
        parsedProto = parsed.protocol;
        parsedPort = parsed.port || '';
      } catch {
        // ignore invalid URL
      }
    }
    return {
      protocol: browserProtocol || parsedProto || 'https:',
      rootHost: normalizedConfiguredRoot,
      port: browserPort || parsedPort,
    };
  }

  if (envRoot) {
    const hasProto = envRoot.startsWith('http://') || envRoot.startsWith('https://');
    try {
      const parsed = new URL(hasProto ? envRoot : `https://${envRoot}`);
      const host = parsed.hostname.toLowerCase();
      const protocol = hasProto
        ? parsed.protocol
        : browserProtocol ||
          (host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1'
            ? 'http:'
            : 'https:');
      return {
        protocol,
        rootHost: host === '127.0.0.1' ? 'localhost' : host,
        port: parsed.port || browserPort || '',
      };
    } catch {
      // Fallback to browser/default detection below
    }
  }

  if (typeof window !== 'undefined') {
    const protocol = browserProtocol || 'http:';
    const port = browserPort;
    const hostname = normalizeHost(window.location.hostname || 'localhost') || 'localhost';
    if (hostname === '127.0.0.1' || hostname === 'localhost' || hostname.endsWith('.localhost')) {
      return { protocol, rootHost: 'localhost', port };
    }
    const activeSub = extractSubdomainFromHost(hostname);
    const rootHost =
      activeSub && hostname.startsWith(`${activeSub}.`)
        ? hostname.slice(activeSub.length + 1)
        : hostname;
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
