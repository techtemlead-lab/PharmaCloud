from django.contrib.auth.hashers import make_password
from rest_framework import serializers


class TenantConsistencyMixin:
    """Validates that tenant-scoped and branch-scoped foreign keys match the target tenant/branch."""

    tenant_scoped_fields: tuple[str, ...] = ()
    branch_scoped_fields: tuple[str, ...] = ()

    def validate(self, attrs):
        attrs = super().validate(attrs)
        tenant = attrs.get('tenant') if 'tenant' in attrs else getattr(self.instance, 'tenant', None)
        tenant_changed = 'tenant' in attrs and (
            self.instance is None or attrs['tenant'] != getattr(self.instance, 'tenant', None)
        )

        if tenant is not None:
            for field in self.tenant_scoped_fields:
                if field in attrs:
                    obj = attrs[field]
                elif tenant_changed and self.instance is not None:
                    obj = getattr(self.instance, field, None)
                else:
                    obj = None

                if obj is not None and obj.tenant_id != tenant.id:
                    raise serializers.ValidationError(
                        {field: 'Selected resource does not belong to this tenant.'}
                    )

        branch = attrs.get('branch') if 'branch' in attrs else getattr(self.instance, 'branch', None)
        branch_changed = 'branch' in attrs and (
            self.instance is None or attrs['branch'] != getattr(self.instance, 'branch', None)
        )

        if branch is not None:
            for field in self.branch_scoped_fields:
                if field in attrs:
                    obj = attrs[field]
                elif branch_changed and self.instance is not None:
                    obj = getattr(self.instance, field, None)
                else:
                    obj = None

                if obj is not None and obj.branch_id != branch.id:
                    raise serializers.ValidationError(
                        {field: 'Selected resource does not belong to this branch.'}
                    )

        return attrs


class PasswordWriteMixin:
    """Hashes a write-only `password` field into `password_hash` on create/update."""

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if self.instance is None and not attrs.get('password'):
            raise serializers.ValidationError({'password': 'This field is required.'})
        return attrs

    def _apply_password(self, validated_data: dict) -> dict:
        raw_password = validated_data.pop('password', None)
        if raw_password is not None:
            validated_data['password_hash'] = make_password(raw_password)
        return validated_data

    def create(self, validated_data):
        validated_data = self._apply_password(validated_data)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data = self._apply_password(validated_data)
        return super().update(instance, validated_data)
