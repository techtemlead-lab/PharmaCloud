from django.db import transaction
from rest_framework import serializers

from core.serializers import PasswordWriteMixin, TenantConsistencyMixin

from .models import (
    AuditLog,
    Branch,
    Permission,
    Role,
    RolePermission,
    SuperAdmin,
    Tenant,
    User,
    UserRole,
)


class SuperAdminSerializer(PasswordWriteMixin, serializers.ModelSerializer):
    """Serializer for platform super admins with write-only password hashing."""

    password = serializers.CharField(write_only=True, min_length=8, required=False)

    class Meta:
        model = SuperAdmin
        fields = [
            'id',
            'full_name',
            'email',
            'password',
            'role_level',
            'is_active',
            'created_at',
        ]
        read_only_fields = ['id', 'created_at']


class TenantSummarySerializer(serializers.ModelSerializer):
    """Lightweight tenant representation for nested references."""

    class Meta:
        model = Tenant
        fields = ['id', 'pharmacy_name', 'slug_subdomain', 'logo_url', 'tagline', 'account_status']
        read_only_fields = fields


class TenantSerializer(serializers.ModelSerializer):
    """Full tenant representation for SaaS onboarding and administration."""

    class Meta:
        model = Tenant
        fields = [
            'id',
            'pharmacy_name',
            'slug_subdomain',
            'owner_name',
            'owner_email',
            'owner_phone',
            'drug_license_no',
            'logo_url',
            'tagline',
            'account_status',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']


class BranchSerializer(serializers.ModelSerializer):
    """Serializer for tenant branches enforcing branch-code and main-branch uniqueness."""

    class Meta:
        model = Branch
        fields = [
            'id',
            'tenant',
            'branch_name',
            'branch_code',
            'address',
            'phone',
            'is_main_branch',
            'is_active',
        ]
        read_only_fields = ['id']
        validators = []

    def validate(self, attrs):
        attrs = super().validate(attrs)
        tenant = attrs.get('tenant') if 'tenant' in attrs else getattr(self.instance, 'tenant', None)
        branch_code = (
            attrs.get('branch_code')
            if 'branch_code' in attrs
            else getattr(self.instance, 'branch_code', None)
        )
        is_main = (
            attrs.get('is_main_branch')
            if 'is_main_branch' in attrs
            else getattr(self.instance, 'is_main_branch', False)
        )

        if tenant is not None and branch_code:
            qs = Branch.objects.filter(tenant=tenant, branch_code=branch_code)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'branch_code': 'A branch with this code already exists for this tenant.'}
                )

        if tenant is not None and is_main:
            qs = Branch.objects.filter(tenant=tenant, is_main_branch=True)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'is_main_branch': 'This tenant already has a main branch.'}
                )

        return attrs


class PermissionSerializer(serializers.ModelSerializer):
    """Serializer for global RBAC permissions."""

    class Meta:
        model = Permission
        fields = ['id', 'module_name', 'permission_key', 'description']
        read_only_fields = ['id']


class RolePermissionSerializer(serializers.ModelSerializer):
    """Serializer for role-to-permission mappings with permission summary fields."""

    permission_key = serializers.CharField(source='permission.permission_key', read_only=True)
    module_name = serializers.CharField(source='permission.module_name', read_only=True)

    class Meta:
        model = RolePermission
        fields = ['id', 'role', 'permission', 'permission_key', 'module_name']
        read_only_fields = ['id', 'permission_key', 'module_name']


class RoleSerializer(serializers.ModelSerializer):
    """Serializer for tenant roles supporting atomic permission_ids assignment."""

    permission_ids = serializers.PrimaryKeyRelatedField(
        queryset=Permission.objects.all(),
        many=True,
        write_only=True,
        required=False,
    )
    permissions = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = Role
        fields = [
            'id',
            'tenant',
            'name',
            'description',
            'is_system_default',
            'created_at',
            'permission_ids',
            'permissions',
        ]
        read_only_fields = ['id', 'created_at', 'permissions']

    def get_permissions(self, obj):
        role_perms = obj.role_permissions.select_related('permission').all()
        return [
            {
                'id': rp.permission_id,
                'permission_key': rp.permission.permission_key,
                'module_name': rp.permission.module_name,
            }
            for rp in role_perms
        ]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        tenant = attrs.get('tenant') if 'tenant' in attrs else getattr(self.instance, 'tenant', None)
        name = attrs.get('name') if 'name' in attrs else getattr(self.instance, 'name', None)
        if tenant is not None and name:
            qs = Role.objects.filter(tenant=tenant, name=name)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'name': 'A role with this name already exists for this tenant.'}
                )
        return attrs

    def create(self, validated_data):
        permissions = validated_data.pop('permission_ids', None)
        with transaction.atomic():
            role = super().create(validated_data)
            if permissions is not None:
                RolePermission.objects.bulk_create(
                    [RolePermission(role=role, permission=perm) for perm in permissions]
                )
        return role

    def update(self, instance, validated_data):
        permissions = validated_data.pop('permission_ids', None)
        with transaction.atomic():
            role = super().update(instance, validated_data)
            if permissions is not None:
                RolePermission.objects.filter(role=role).delete()
                RolePermission.objects.bulk_create(
                    [RolePermission(role=role, permission=perm) for perm in permissions]
                )
        return role


class UserSummarySerializer(serializers.ModelSerializer):
    """Lightweight staff/doctor summary serializer."""

    branch_name = serializers.CharField(source='branch.branch_name', read_only=True, default=None)

    class Meta:
        model = User
        fields = [
            'id',
            'full_name',
            'email',
            'phone',
            'branch_name',
            'user_type',
            'is_active',
            'specialty',
            'qualification',
            'experience_years',
            'consultation_fee',
            'bio',
            'available_days',
            'slot_start_hour',
            'slot_end_hour',
        ]
        read_only_fields = fields


class UserSerializer(PasswordWriteMixin, TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for tenant staff/doctors with tenant-branch consistency and role summaries."""

    tenant_scoped_fields = ('branch',)
    password = serializers.CharField(write_only=True, min_length=8, required=False)
    branch_name = serializers.CharField(source='branch.branch_name', read_only=True, default=None)
    roles = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = User
        fields = [
            'id',
            'tenant',
            'branch',
            'branch_name',
            'full_name',
            'email',
            'phone',
            'password',
            'user_type',
            'specialty',
            'qualification',
            'experience_years',
            'consultation_fee',
            'bio',
            'available_days',
            'slot_start_hour',
            'slot_end_hour',
            'is_active',
            'last_login_at',
            'roles',
        ]
        read_only_fields = ['id', 'branch_name', 'last_login_at', 'roles']

    def get_roles(self, obj):
        user_roles = obj.user_roles.select_related('role').all()
        return [
            {'id': str(ur.role_id), 'name': ur.role.name, 'user_role_id': str(ur.id)}
            for ur in user_roles
        ]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        tenant = attrs.get('tenant') if 'tenant' in attrs else getattr(self.instance, 'tenant', None)
        email = attrs.get('email') if 'email' in attrs else getattr(self.instance, 'email', None)
        if tenant is not None and email:
            qs = User.objects.filter(tenant=tenant, email=email)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'email': 'A user with this email already exists for this tenant.'}
                )
        return attrs


class UserRoleSerializer(serializers.ModelSerializer):
    """Serializer for assigning roles to users within the same tenant."""

    role_name = serializers.CharField(source='role.name', read_only=True)
    user_name = serializers.CharField(source='user.full_name', read_only=True)

    class Meta:
        model = UserRole
        fields = [
            'id',
            'user',
            'user_name',
            'role',
            'role_name',
            'assigned_by_user',
            'assigned_at',
        ]
        read_only_fields = ['id', 'user_name', 'role_name', 'assigned_at']

    def validate(self, attrs):
        attrs = super().validate(attrs)
        user = attrs.get('user') if 'user' in attrs else getattr(self.instance, 'user', None)
        role = attrs.get('role') if 'role' in attrs else getattr(self.instance, 'role', None)
        assigned_by = (
            attrs.get('assigned_by_user')
            if 'assigned_by_user' in attrs
            else getattr(self.instance, 'assigned_by_user', None)
        )

        if user is not None and role is not None and user.tenant_id != role.tenant_id:
            raise serializers.ValidationError(
                {'role': 'Role does not belong to the same tenant as the user.'}
            )
        if user is not None and assigned_by is not None and assigned_by.tenant_id != user.tenant_id:
            raise serializers.ValidationError(
                {'assigned_by_user': 'Assigning user does not belong to this tenant.'}
            )
        return attrs


class AuditLogSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for tenant audit logs ensuring actor belongs to the same tenant."""

    tenant_scoped_fields = ('user',)
    user_name = serializers.CharField(source='user.full_name', read_only=True, default=None)

    class Meta:
        model = AuditLog
        fields = [
            'id',
            'tenant',
            'user',
            'user_name',
            'action_type',
            'entity_name',
            'entity_id',
            'change_details',
            'created_at',
        ]
        read_only_fields = ['id', 'user_name', 'created_at']
