import os

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from tenants.models import SuperAdmin


class Command(BaseCommand):
    help = 'Idempotently create or update both Django Admin superuser and SaaS SuperAdmin.'

    def handle(self, *args, **options):
        username = (os.environ.get('DJANGO_SUPERUSER_USERNAME') or 'superadmin@gamil.com').strip()
        email = (os.environ.get('DJANGO_SUPERUSER_EMAIL') or 'superadmin@gamil.com').strip()
        password = os.environ.get('DJANGO_SUPERUSER_PASSWORD') or 'Adm!n@1234#'

        AuthUser = get_user_model()
        auth_user, _ = AuthUser.objects.get_or_create(
            username=username,
            defaults={
                'email': email,
                'is_staff': True,
                'is_superuser': True,
                'is_active': True,
            },
        )
        auth_user.email = email
        auth_user.is_staff = True
        auth_user.is_superuser = True
        auth_user.is_active = True
        auth_user.set_password(password)
        auth_user.save()

        saas_admin, _ = SuperAdmin.objects.get_or_create(
            email=email,
            defaults={
                'full_name': 'Platform Super Admin',
                'role_level': SuperAdmin.RoleLevel.SUPER_ADMIN,
                'is_active': True,
            },
        )
        saas_admin.is_active = True
        saas_admin.set_password(password)
        saas_admin.save()

        self.stdout.write(self.style.SUCCESS(f'Superadmin provisioned cleanly: {email}'))
