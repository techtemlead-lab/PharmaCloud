#!/bin/sh
set -e

if [ -n "$POSTGRES_HOST" ]; then
  echo "Waiting for PostgreSQL at ${POSTGRES_HOST}:${POSTGRES_PORT:-5432}..."
  python - <<'PY'
import os
import socket
import time

host = os.environ.get("POSTGRES_HOST", "postgres")
port = int(os.environ.get("POSTGRES_PORT", "5432"))

for _ in range(45):
    try:
        with socket.create_connection((host, port), timeout=2):
            print("PostgreSQL is reachable.")
            break
    except OSError:
        time.sleep(1)
else:
    raise SystemExit(f"PostgreSQL at {host}:{port} did not become ready in time.")
PY
fi

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "Checking and generating Django database migrations..."
  python manage.py makemigrations --noinput
  echo "Applying Django database migrations..."
  python manage.py migrate --noinput
  python manage.py collectstatic --noinput || true
  echo "Ensuring default superadmin account..."
  python manage.py ensure_superadmin
fi

if [ "${SEED_DEMO_DATA:-false}" = "true" ]; then
  echo "Checking whether initial demo data needs seeding..."
  python - <<'PY'
import os
import django

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "saascore.settings")
django.setup()

from django.conf import settings
from django.core.management import call_command
from tenants.models import Tenant

allow_prod = os.environ.get("ALLOW_PROD_DEMO_SEED", "false").lower() == "true"
if not settings.DEBUG and not allow_prod:
    print("[security] Skipping SEED_DEMO_DATA because DEBUG is False and ALLOW_PROD_DEMO_SEED is not true.")
elif Tenant.objects.count() == 0:
    print("Seeding initial PharmaCloud SaaS demo data...")
    call_command("seed_dummy_data", allow_in_production=allow_prod)
else:
    print("Database already populated; skipping demo seed.")
PY
fi

exec "$@"
