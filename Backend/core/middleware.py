import re
import urllib.parse

from django.conf import settings
from django.http import HttpResponse

from core.domain_utils import (
    extract_subdomain_from_host,
    is_origin_allowed_for_primary_domain,
)
from tenants.models import Tenant


def _is_origin_allowed(origin: str) -> bool:
    if not origin:
        return False
    normalized_origin = origin.strip().rstrip('/')
    allowed = {o.strip().rstrip('/') for o in getattr(settings, 'CORS_ALLOWED_ORIGINS', []) if o}
    if normalized_origin in allowed:
        return True
    if getattr(settings, 'DEBUG', False) or getattr(
        settings, 'CORS_ALLOW_LOCALHOST_SUBDOMAINS', False
    ):
        parsed = urllib.parse.urlparse(normalized_origin)
        host = (parsed.hostname or '').lower()
        if parsed.scheme in ('http', 'https') and (
            host in ('localhost', '127.0.0.1') or host.endswith('.localhost')
        ):
            return True
    if getattr(settings, 'CORS_ALLOW_PRIMARY_DOMAIN_SUBDOMAINS', True):
        primary_domain = getattr(settings, 'PRIMARY_DOMAIN', '')
        if primary_domain and is_origin_allowed_for_primary_domain(
            normalized_origin,
            primary_domain,
            allow_http=bool(getattr(settings, 'DEBUG', False)),
        ):
            return True
    for pattern in getattr(settings, 'CORS_ALLOWED_ORIGIN_REGEXES', []):
        if not pattern:
            continue
        try:
            if re.fullmatch(pattern, normalized_origin):
                return True
        except re.error:
            continue
    return False


class SimpleCORSMiddleware:
    """CORS middleware enforcing explicit origin allowlist without reflecting untrusted origins."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method == 'OPTIONS':
            response = HttpResponse(status=200)
        else:
            response = self.get_response(request)

        origin = (request.META.get('HTTP_ORIGIN') or '').strip()
        response['Vary'] = 'Origin'
        if _is_origin_allowed(origin):
            response['Access-Control-Allow-Origin'] = origin
            response['Access-Control-Allow-Credentials'] = 'true'
            response['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
            response['Access-Control-Allow-Headers'] = (
                'Authorization, Content-Type, X-Tenant-Slug, Accept'
            )
        return response


class SubdomainTenantMiddleware:
    """Resolves custom tenant subdomain from X-Tenant-Slug header or root-domain-aware HTTP_HOST."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        slug = (request.META.get('HTTP_X_TENANT_SLUG') or '').strip().lower()

        if not slug:
            raw_host = request.META.get('HTTP_HOST') or ''
            if not raw_host and getattr(settings, 'TRUST_X_FORWARDED_FOR', False):
                raw_host = request.META.get('HTTP_X_FORWARDED_HOST') or ''
            slug = extract_subdomain_from_host(raw_host) or ''

        request.subdomain_slug = slug or None
        request.resolved_tenant = (
            Tenant.objects.filter(slug_subdomain=slug).first() if slug else None
        )
        return self.get_response(request)
