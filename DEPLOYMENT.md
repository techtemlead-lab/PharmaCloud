# PharmaCloud Production Deployment & CI/CD Guide

## 1. Architecture Overview

Traffic flows through a single Nginx Load Balancer (`port 80 / 443`) to horizontally scalable Frontend and Backend pools:

```text
Internet / Client Browser (yourdomain.com & *.yourdomain.com)
   │
   ▼
[ Nginx Load Balancer (:80 / :443) ]   <-- Gzip, SSL, static/media, edge rate-limit
   ├── /api/auth/{login,refresh,logout,register-*} ──▶ [ Next.js Pool (:3000 × N) ] (HttpOnly Cookie BFF)
   ├── /api/* & /ws/* & /admin/*                   ──▶ [ Uvicorn ASGI Pool (:8000 × N) ]
   ├── /static/* & /media/*                        ──▶ [ Shared Docker Volumes ]
   └── /* (SSR + Subdomain Storefronts)            ──▶ [ Next.js Pool (:3000 × N) ]
                                                               │
                                                               ▼
                                             [ PgBouncer ] ──▶ [ PostgreSQL 16 ]
                                             [ Redis 7 ]   ◀──▶ [ Celery Worker & Beat ]
```

---

## 2. Local Testing Behind Nginx (`http://localhost`)

1. Start or update the full stack including Nginx:
   ```bash
   docker compose up -d --build
   ```
2. Verify Nginx & upstream health:
   - Load balancer health: `http://localhost/nginx-health`
   - Frontend: `http://localhost/` and `http://dhaka-care.localhost/`
   - Backend API: `http://localhost/api/health/`
   - Developer JSON metadata: `http://localhost/project/dev`

---

## 3. Production VPS Deployment (`docker-compose.prod.yml`)

1. Copy `.env.example` to `.env` on your server and replace **all** placeholder secrets:
   ```bash
   cp .env.example .env
   ```
   Make sure to set strong random values for:
   - `SECRET_KEY` (64+ chars)
   - `POSTGRES_PASSWORD`
   - `INTERNAL_PROXY_SECRET`
   - `ALLOWED_HOSTS=yourdomain.com,.yourdomain.com`
   - `CORS_ALLOWED_ORIGINS=https://yourdomain.com`
   - `NEXT_PUBLIC_ROOT_DOMAIN=yourdomain.com`
   - `NEXT_PUBLIC_API_URL=/api`
   - `NEXT_PUBLIC_WS_URL=wss://yourdomain.com`

2. Deploy using the production script:
   ```bash
   chmod +x scripts/deploy.sh
   ./scripts/deploy.sh
   ```

3. Scale Backend or Frontend replicas horizontally at any time:
   ```bash
   BACKEND_REPLICAS=4 FRONTEND_REPLICAS=3 ./scripts/deploy.sh
   ```

---

## 4. Wildcard Subdomain DNS & HTTPS (Certbot)

1. Point wildcard DNS records to your VPS IP:
   - `A` record: `@` → `<VPS_IP>`
   - `A` record: `*` → `<VPS_IP>`
2. Generate wildcard TLS certificates:
   ```bash
   certbot certonly --manual --preferred-challenges dns -d yourdomain.com -d "*.yourdomain.com"
   ```
3. Copy `nginx/conf.d/ssl.conf.template` to `nginx/conf.d/default.conf`, replace `yourdomain.com` with your real domain, enable HTTPS env flags in `.env` (`SECURE_SSL_REDIRECT=True`, `SECURE_HSTS_SECONDS=31536000`, `SESSION_COOKIE_SECURE=True`, `CSRF_COOKIE_SECURE=True`, `JWT_COOKIE_SECURE=True`), and reload:
   ```bash
   docker compose -f docker-compose.prod.yml exec nginx nginx -s reload
   ```

---

## 5. GitHub Actions CI/CD Configuration

- **CI (`.github/workflows/ci.yml`)**: Runs automatically on PRs and pushes to `main`/`develop`:
  - `backend-ci`: `manage.py check`, `makemigrations --check --dry-run`, `test core.tests`
  - `frontend-ci`: `tsc --noEmit`, `npm run lint`, `npm run build`
  - `docker-and-nginx-ci`: Compose validation & Docker image build verification
- **CD (`.github/workflows/cd.yml`)**: Builds & pushes images to `ghcr.io` on every push to `main`.

To enable automatic SSH deployment on CD, add these **Repository Secrets** in GitHub (`Settings → Secrets and variables → Actions`):
- `DEPLOY_HOST`: Your VPS IP or hostname
- `DEPLOY_USER`: SSH username (e.g. `ubuntu`)
- `DEPLOY_SSH_KEY`: Private SSH key
- `DEPLOY_PATH`: Absolute repo folder on VPS (e.g. `/opt/pharmacloud`)
- `DEPLOY_PORT` *(optional)*: SSH port (default `22`)

And add Repository Variable:
- `ENABLE_AUTO_DEPLOY=true` *(or trigger manually via `workflow_dispatch`)*
