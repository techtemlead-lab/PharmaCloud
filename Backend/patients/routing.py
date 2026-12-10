from django.urls import re_path

from patients.consumers import ChatConsumer, NotificationConsumer

websocket_urlpatterns = [
    re_path(r'^ws/notifications/$', NotificationConsumer.as_asgi()),
    re_path(
        r'^ws/chat/(?P<patient_id>[0-9a-f-]+)/(?P<doctor_id>[0-9a-f-]+)/$',
        ChatConsumer.as_asgi(),
    ),
]
