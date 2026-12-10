from drf_spectacular.extensions import OpenApiAuthenticationExtension
from drf_spectacular.openapi import AutoSchema
from rest_framework import serializers


class GenericPayloadSerializer(serializers.Serializer):
    """Fallback OpenAPI schema for custom APIViews without a dedicated serializer_class."""

    detail = serializers.JSONField(required=False)


class MultiActorJWTAuthenticationScheme(OpenApiAuthenticationExtension):
    """OpenAPI security scheme registration for MultiActorJWTAuthentication."""

    target_class = 'core.authentication.MultiActorJWTAuthentication'
    name = 'jwtAuth'

    def get_security_definition(self, auto_schema):
        return {
            'type': 'http',
            'scheme': 'bearer',
            'bearerFormat': 'JWT',
        }


class CleanAutoSchema(AutoSchema):
    """Custom AutoSchema eliminating fallback serializer warnings and list/retrieve ID collisions."""

    def get_operation_id(self) -> str:
        op_id = super().get_operation_id()
        if (
            self.method == 'GET'
            and '{' not in self.path
            and op_id.endswith('_retrieve')
            and 'List' in self.view.__class__.__name__
        ):
            return f"{op_id[:-9]}_list"
        return op_id

    def _get_serializer(self):
        view = self.view
        if getattr(view, 'serializer_class', None) is not None or hasattr(
            view, 'get_serializer_class'
        ):
            return super()._get_serializer()
        return GenericPayloadSerializer()
