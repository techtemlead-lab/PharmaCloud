import urllib.parse

from django.conf import settings
from django.http import HttpResponse

from tenants.models import Tenant


def _is_origin_allowed(origin: str) -> bool:
    if not origin:
        return False
    allowed = set(getattr(settings, 'CORS_ALLOWED_ORIGINS', []))
    if origin in allowed:
        return True
    if getattr(settings, 'DEBUG', False) or getattr(
        settings, 'CORS_ALLOW_LOCALHOST_SUBDOMAINS', False
    ):
        parsed = urllib.parse.urlparse(origin)
        host = (parsed.hostname or '').lower()
        if parsed.scheme in ('http', 'https') and (
            host in ('localhost', '127.0.0.1') or host.endswith('.localhost')
        ):
            return True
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
    """Resolves custom tenant subdomain from X-Tenant-Slug header or HTTP_HOST (e.g., rosida.pharmacy.com)."""

    RESERVED_HOSTS = {'localhost', '127.0.0.1', 'www', 'api'}

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        slug = (request.META.get('HTTP_X_TENANT_SLUG') or '').strip().lower()

        if not slug:
            host = (request.META.get('HTTP_HOST') or '').split(':')[0].lower()
            parts = [p for p in host.split('.') if p]
            if len(parts) >= 3 and parts[0] not in self.RESERVED_HOSTS:
                slug = parts[0]
            elif len(parts) == 2 and parts[1] == 'localhost' and parts[0] not in self.RESERVED_HOSTS:
                slug = parts[0]

        request.subdomain_slug = slug or None
        request.resolved_tenant = (
            Tenant.objects.filter(slug_subdomain=slug).first() if slug else None
        )
        return self.get_response(request)
