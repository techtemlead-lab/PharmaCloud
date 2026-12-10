from decimal import Decimal

from django.db import models
from django.db.models import Q

from core.models import PasswordAuthMixin, UUIDModel


class SuperAdmin(UUIDModel, PasswordAuthMixin):
    """Platform-level administrator managing tenants, subscriptions, and global settings."""

    class RoleLevel(models.TextChoices):
        SUPER_ADMIN = 'SUPER_ADMIN', 'Super Admin'
        PLATFORM_ADMIN = 'PLATFORM_ADMIN', 'Platform Admin'
        SUPPORT_ADMIN = 'SUPPORT_ADMIN', 'Support Admin'
        BILLING_ADMIN = 'BILLING_ADMIN', 'Billing Admin'

    full_name = models.CharField(max_length=150)
    email = models.EmailField(unique=True)
    role_level = models.CharField(
        max_length=30,
        choices=RoleLevel.choices,
        default=RoleLevel.SUPER_ADMIN,
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'super_admins'
        ordering = ['-created_at']

    def __str__(self) -> str:
        return f'{self.full_name} ({self.email})'


class Tenant(UUIDModel):
    """Pharmacy organization workspace isolated by tenant boundaries."""

    class AccountStatus(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        TRIAL = 'TRIAL', 'Trial'
        ACTIVE = 'ACTIVE', 'Active'
        SUSPENDED = 'SUSPENDED', 'Suspended'
        CANCELLED = 'CANCELLED', 'Cancelled'

    pharmacy_name = models.CharField(max_length=200)
    slug_subdomain = models.SlugField(max_length=100, unique=True)
    owner_name = models.CharField(max_length=150)
    owner_email = models.EmailField(unique=True)
    owner_phone = models.CharField(max_length=30)
    drug_license_no = models.CharField(max_length=100, blank=True, default='')
    logo_url = models.CharField(max_length=500, blank=True, default='')
    tagline = models.CharField(max_length=200, blank=True, default='')
    account_status = models.CharField(
        max_length=20,
        choices=AccountStatus.choices,
        default=AccountStatus.PENDING,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'tenants'
        ordering = ['pharmacy_name']
        indexes = [
            models.Index(fields=['account_status'], name='idx_tenant_account_status'),
        ]

    def __str__(self) -> str:
        return f'{self.pharmacy_name} ({self.slug_subdomain})'


class Branch(UUIDModel):
    """Physical pharmacy branch belonging to a tenant."""

    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.CASCADE,
        related_name='branches',
    )
    branch_name = models.CharField(max_length=150)
    branch_code = models.CharField(max_length=50)
    address = models.CharField(max_length=500, blank=True, default='')
    phone = models.CharField(max_length=30, blank=True, default='')
    is_main_branch = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'branches'
        ordering = ['-is_main_branch', 'branch_name']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'branch_code'],
                name='uq_branch_tenant_code',
            ),
            models.UniqueConstraint(
                fields=['tenant'],
                condition=Q(is_main_branch=True),
                name='uq_tenant_single_main_branch',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'is_active'], name='idx_branch_tenant_active'),
        ]

    def __str__(self) -> str:
        return f'{self.branch_name} [{self.branch_code}]'


class Role(UUIDModel):
    """Tenant-scoped RBAC role (e.g., Manager, Pharmacist, Cashier, Doctor)."""

    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.CASCADE,
        related_name='roles',
    )
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=255, blank=True, default='')
    is_system_default = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'roles'
        ordering = ['name']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'name'],
                name='uq_role_tenant_name',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.name} ({self.tenant.slug_subdomain})'


class Permission(UUIDModel):
    """Global catalog of granular module permissions assignable to tenant roles."""

    module_name = models.CharField(max_length=100, db_index=True)
    permission_key = models.CharField(max_length=120, unique=True)
    description = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        db_table = 'permissions'
        ordering = ['module_name', 'permission_key']

    def __str__(self) -> str:
        return self.permission_key


class RolePermission(UUIDModel):
    """Join table granting a Permission to a tenant Role."""

    role = models.ForeignKey(
        Role,
        on_delete=models.CASCADE,
        related_name='role_permissions',
    )
    permission = models.ForeignKey(
        Permission,
        on_delete=models.CASCADE,
        related_name='role_permissions',
    )

    class Meta:
        db_table = 'role_permissions'
        constraints = [
            models.UniqueConstraint(
                fields=['role', 'permission'],
                name='uq_role_permission',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.role.name} -> {self.permission.permission_key}'


class User(UUIDModel, PasswordAuthMixin):
    """Pharmacy staff or doctor account scoped to a tenant and optional branch."""

    class UserType(models.TextChoices):
        OWNER = 'OWNER', 'Owner'
        MANAGER = 'MANAGER', 'Manager'
        PHARMACIST = 'PHARMACIST', 'Pharmacist'
        CASHIER = 'CASHIER', 'Cashier'
        DOCTOR = 'DOCTOR', 'Doctor'
        STAFF = 'STAFF', 'Staff'

    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.CASCADE,
        related_name='users',
    )
    branch = models.ForeignKey(
        Branch,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='users',
    )
    full_name = models.CharField(max_length=150)
    email = models.EmailField()
    phone = models.CharField(max_length=30, blank=True, default='')
    user_type = models.CharField(
        max_length=20,
        choices=UserType.choices,
        default=UserType.STAFF,
    )
    is_active = models.BooleanField(default=True)
    last_login_at = models.DateTimeField(null=True, blank=True)

    # Optional clinical & telemedicine profile fields (used for DOCTOR accounts)
    specialty = models.CharField(max_length=120, blank=True, default='')
    qualification = models.CharField(max_length=200, blank=True, default='')
    experience_years = models.PositiveIntegerField(default=0)
    consultation_fee = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal('500.00'),
    )
    bio = models.TextField(blank=True, default='')
    available_days = models.CharField(
        max_length=120,
        blank=True,
        default='Sun,Mon,Tue,Wed,Thu',
    )
    slot_start_hour = models.PositiveSmallIntegerField(default=10)
    slot_end_hour = models.PositiveSmallIntegerField(default=20)

    class Meta:
        db_table = 'users'
        ordering = ['full_name']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'email'],
                name='uq_user_tenant_email',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'user_type'], name='idx_user_tenant_type'),
            models.Index(fields=['tenant', 'is_active'], name='idx_user_tenant_active'),
        ]

    def __str__(self) -> str:
        return f'{self.full_name} ({self.email})'


class UserRole(UUIDModel):
    """Assigns a tenant Role to a tenant User with assignment audit metadata."""

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='user_roles',
    )
    role = models.ForeignKey(
        Role,
        on_delete=models.CASCADE,
        related_name='user_roles',
    )
    assigned_by_user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_user_roles',
    )
    assigned_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'user_roles'
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'role'],
                name='uq_user_role',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.user.full_name} - {self.role.name}'


class AuditLog(UUIDModel):
    """Immutable tenant audit trail recording user actions and entity change diffs."""

    class ActionType(models.TextChoices):
        CREATE = 'CREATE', 'Create'
        UPDATE = 'UPDATE', 'Update'
        DELETE = 'DELETE', 'Delete'
        LOGIN = 'LOGIN', 'Login'
        LOGOUT = 'LOGOUT', 'Logout'
        VERIFY = 'VERIFY', 'Verify'
        DISPENSE = 'DISPENSE', 'Dispense'
        EXPORT = 'EXPORT', 'Export'
        OTHER = 'OTHER', 'Other'

    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.CASCADE,
        related_name='audit_logs',
    )
    user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='audit_logs',
    )
    action_type = models.CharField(max_length=20, choices=ActionType.choices)
    entity_name = models.CharField(max_length=100)
    entity_id = models.UUIDField(null=True, blank=True)
    change_details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'audit_logs'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['tenant', 'created_at'], name='idx_audit_tenant_created'),
            models.Index(
                fields=['tenant', 'entity_name', 'entity_id'],
                name='idx_audit_tenant_entity',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.action_type} {self.entity_name} ({self.created_at})'
