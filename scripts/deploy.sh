#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"

if [ ! -f .env ]; then
  echo "ERROR: .env file not found. Copy .env.example to .env and configure secrets first." >&2
  exit 1
fi

CI_BACKEND_IMAGE="${BACKEND_IMAGE:-}"
CI_FRONTEND_IMAGE="${FRONTEND_IMAGE:-}"
CI_NGINX_IMAGE="${NGINX_IMAGE:-}"

set -a
# shellcheck disable=SC1091
source .env
set +a

if [ -n "${CI_BACKEND_IMAGE}" ]; then export BACKEND_IMAGE="${CI_BACKEND_IMAGE}"; fi
if [ -n "${CI_FRONTEND_IMAGE}" ]; then export FRONTEND_IMAGE="${CI_FRONTEND_IMAGE}"; fi
if [ -n "${CI_NGINX_IMAGE}" ]; then export NGINX_IMAGE="${CI_NGINX_IMAGE}"; fi

if [ "${SECRET_KEY:-}" = "" ] || [ "${SECRET_KEY:-}" = "django-insecure-change-me-in-production" ] || [ "${SECRET_KEY:-}" = "replace-with-a-64-char-cryptographically-random-secret-key" ]; then
  echo "ERROR: Refusing to deploy with an empty or default SECRET_KEY in .env." >&2
  exit 1
fi

echo "==> Pulling latest container images for ${COMPOSE_FILE}..."
docker compose -f "${COMPOSE_FILE}" pull

echo "==> Starting database, PgBouncer, Redis & running migrations..."
docker compose -f "${COMPOSE_FILE}" up -d postgres pgbouncer redis
docker compose -f "${COMPOSE_FILE}" run --rm migrate

echo "==> Starting scaled Backend, Celery, Frontend & Nginx Load Balancer..."
docker compose -f "${COMPOSE_FILE}" up -d --no-build --remove-orphans

echo "==> Waiting for Nginx & API health checks..."
for attempt in $(seq 1 30); do
  if curl -fsS http://127.0.0.1/nginx-health >/dev/null && curl -fsSkL http://127.0.0.1/api/health/ >/dev/null; then
    echo "Health check passed! Stack is live."
    break
  fi
  if [ "${attempt}" -eq 30 ]; then
    echo "ERROR: Health check failed after 30 attempts." >&2
    docker compose -f "${COMPOSE_FILE}" ps
    exit 1
  fi
  sleep 2
done

echo "==> Reloading Nginx upstream pool..."
docker compose -f "${COMPOSE_FILE}" exec -T nginx nginx -s reload || true

echo "==> Cleaning up dangling Docker images..."
docker image prune -f >/dev/null 2>&1 || true

docker compose -f "${COMPOSE_FILE}" ps
echo "Deployment complete."
