from django.contrib import admin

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


@admin.register(SuperAdmin)
class SuperAdminAdmin(admin.ModelAdmin):
    list_display = ('full_name', 'email', 'role_level', 'is_active', 'created_at')
    search_fields = ('full_name', 'email')
    list_filter = ('role_level', 'is_active')


@admin.register(Tenant)
class TenantAdmin(admin.ModelAdmin):
    list_display = ('pharmacy_name', 'slug_subdomain', 'owner_name', 'account_status', 'created_at')
    search_fields = ('pharmacy_name', 'slug_subdomain', 'owner_email', 'drug_license_no')
    list_filter = ('account_status',)


@admin.register(Branch)
class BranchAdmin(admin.ModelAdmin):
    list_display = ('branch_name', 'branch_code', 'tenant', 'is_main_branch', 'is_active')
    search_fields = ('branch_name', 'branch_code', 'tenant__pharmacy_name')
    list_filter = ('is_main_branch', 'is_active')


@admin.register(Role)
class RoleAdmin(admin.ModelAdmin):
    list_display = ('name', 'tenant', 'is_system_default', 'created_at')
    search_fields = ('name', 'tenant__pharmacy_name')
    list_filter = ('is_system_default',)


@admin.register(Permission)
class PermissionAdmin(admin.ModelAdmin):
    list_display = ('permission_key', 'module_name', 'description')
    search_fields = ('permission_key', 'module_name')
    list_filter = ('module_name',)


@admin.register(RolePermission)
class RolePermissionAdmin(admin.ModelAdmin):
    list_display = ('role', 'permission')
    search_fields = ('role__name', 'permission__permission_key')


@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    list_display = ('full_name', 'email', 'tenant', 'branch', 'user_type', 'is_active')
    search_fields = ('full_name', 'email', 'phone', 'tenant__pharmacy_name')
    list_filter = ('user_type', 'is_active')


@admin.register(UserRole)
class UserRoleAdmin(admin.ModelAdmin):
    list_display = ('user', 'role', 'assigned_by_user', 'assigned_at')
    search_fields = ('user__full_name', 'role__name')


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ('action_type', 'entity_name', 'entity_id', 'tenant', 'user', 'created_at')
    search_fields = ('entity_name', 'tenant__pharmacy_name', 'user__full_name')
    list_filter = ('action_type',)
