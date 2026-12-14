import ipaddress
import urllib.parse
from typing import Optional

from django.conf import settings

RESERVED_SUBDOMAINS = frozenset({
    'localhost',
    '127.0.0.1',
    'www',
    'api',
    'app',
    'admin',
    'mail',
    'static',
    'media',
    'backend',
})


def _is_ip_literal(host: str) -> bool:
    """Return True if host is an IPv4 or IPv6 literal."""
    if not host:
        return False
    candidate = host.strip().strip('[]')
    try:
        ipaddress.ip_address(candidate)
        return True
    except ValueError:
        return False


def normalize_host(raw: str) -> str:
    """Normalize a host header or URL into lowercase bare hostname (no scheme, path, or port)."""
    value = (raw or '').strip()
    if not value:
        return ''
    if ',' in value:
        value = value.split(',')[0].strip()
    if '://' in value:
        parsed = urllib.parse.urlparse(value)
        host = (parsed.hostname or '').strip()
    else:
        stripped = value.split('/')[0].split('?')[0].split('#')[0].strip()
        if stripped.startswith('[') and ']' in stripped:
            host = stripped[1:stripped.index(']')]
        else:
            host = stripped.split(':')[0].strip()
    return host.rstrip('.').lower()


def normalize_primary_domain(raw: str) -> str:
    """Normalize configured PRIMARY_DOMAIN; strip leading 'www.' and ignore localhost literals."""
    host = normalize_host(raw)
    if not host or host in ('localhost', '127.0.0.1') or _is_ip_literal(host):
        return ''
    if host.startswith('www.'):
        host = host[4:]
    return host


def extract_subdomain_from_host(
    host_header: str,
    primary_domain: Optional[str] = None,
) -> Optional[str]:
    """
    Extract tenant slug from HTTP_HOST in a root-domain-aware way.

    When PRIMARY_DOMAIN is set (e.g. `pharma.techteamlead.com`):
    - `pharma.techteamlead.com` and `www.pharma.techteamlead.com` -> None
    - `dhaka-care.pharma.techteamlead.com` -> 'dhaka-care'
    - `api.pharma.techteamlead.com` or multi-level `a.b.pharma.techteamlead.com` -> None
    """
    host = normalize_host(host_header)
    if not host or host in ('localhost', '127.0.0.1', 'backend') or _is_ip_literal(host):
        return None

    if host.endswith('.localhost'):
        sub = host[: -len('.localhost')]
        if sub and '.' not in sub and sub not in RESERVED_SUBDOMAINS:
            return sub
        return None

    configured_raw = (
        primary_domain
        if primary_domain is not None
        else getattr(settings, 'PRIMARY_DOMAIN', '')
    )
    root = normalize_primary_domain(configured_raw)

    if root:
        if host == root or host == f'www.{root}':
            return None
        suffix = f'.{root}'
        if host.endswith(suffix):
            sub = host[: -len(suffix)]
            if sub and '.' not in sub and sub not in RESERVED_SUBDOMAINS:
                return sub
        return None

    parts = [p for p in host.split('.') if p]
    if len(parts) >= 3 and parts[0] not in RESERVED_SUBDOMAINS:
        return parts[0]
    return None


def is_origin_allowed_for_primary_domain(
    origin: str,
    primary_domain: str,
    allow_http: bool = False,
) -> bool:
    """
    Validate Origin header against primary_domain and single-level tenant subdomains.

    Accepts `https://<root>`, `https://www.<root>`, and `https://<slug>.<root>`
    (and `http://` variants only when allow_http=True).
    """
    raw = (origin or '').strip()
    if not raw:
        return False

    try:
        parsed = urllib.parse.urlparse(raw)
    except ValueError:
        return False

    scheme = (parsed.scheme or '').lower()
    if scheme not in ('https', 'http'):
        return False
    if scheme == 'http' and not allow_http:
        return False
    if parsed.username or parsed.password or (parsed.path not in ('', '/')):
        return False

    root = normalize_primary_domain(primary_domain)
    if not root:
        return False

    host = (parsed.hostname or '').rstrip('.').lower()
    if not host:
        return False

    if host == root or host == f'www.{root}':
        return True

    suffix = f'.{root}'
    if host.endswith(suffix):
        sub = host[: -len(suffix)]
        return bool(sub and '.' not in sub)

    return False
