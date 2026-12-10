from django.conf import settings
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from core.views import HealthCheckAPIView

admin.site.site_header = 'PharmaCloud Administration'
admin.site.site_title = 'PharmaCloud Admin'
admin.site.index_title = 'Multi-Tenant SaaS Control Panel'

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/health/', HealthCheckAPIView.as_view(), name='api-health'),
    path('api/schema/', SpectacularAPIView.as_view(), name='api-schema'),
    path('api/docs/', SpectacularSwaggerView.as_view(url_name='api-schema'), name='api-docs'),
    path('api/', include('tenants.urls')),
    path('api/', include('subscriptions.urls')),
    path('api/', include('pharmacy.urls')),
    path('api/', include('patients.urls')),
    re_path(r'^static/(?P<path>.*)$', serve, {'document_root': settings.STATIC_ROOT}),
    re_path(r'^media/(?P<path>.*)$', serve, {'document_root': settings.MEDIA_ROOT}),
]
