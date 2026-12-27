# HostelCare Production Deployment Guide

## 1. Switching from Local SQLite to Production PostgreSQL
1. In `backend/prisma/schema.prisma`, change the datasource provider from `"sqlite"` to `"postgresql"`. (Or copy `backend/prisma/schema.postgresql.prisma` over `schema.prisma`.)
2. Set `DATABASE_URL` in your hosting environment to your managed PostgreSQL connection string:
   ```
   DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/hostelcare?sslmode=require"
   ```
3. Run:
   ```bash
   cd backend
   npx prisma generate
   npx prisma db push
   ```

## 2. Running with Docker Compose
```bash
cp .env.example .env
# Edit .env with strong random JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (>= 32 chars)
docker compose up -d --build
```
- Frontend: `http://localhost:8080`
- Backend API: `http://localhost:4000/api/v1/health`
- PostgreSQL: `localhost:5432`

## 3. Required Production Environment Variables
| Variable | Purpose |
|---|---|
| `NODE_ENV=production` | Enables strict CORS and production error sanitization |
| `DATABASE_URL` | Managed PostgreSQL connection string |
| `CORS_ORIGIN` | Exact HTTPS frontend origin (e.g., `https://hostel.example.com`) |
| `JWT_ACCESS_SECRET` | Random secret (≥ 32 bytes) |
| `JWT_REFRESH_SECRET` | Distinct random secret (≥ 32 bytes) |
| `COOKIE_SECURE=true` | Required over HTTPS |
| `UPLOAD_DIR` | Persistent volume path outside public web root (or S3 config) |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional email alerts |

## 4. Using HostelCare Across Multiple Phones
1. Deploy both backend and frontend behind HTTPS on a stable domain (e.g., Render / Railway / Fly.io + Vercel / Cloudflare Pages, or a VPS with Nginx + Let's Encrypt).
2. Open the HTTPS URL on Android Chrome or iOS Safari and tap **Add to Home Screen / Install App**.
3. Sign in with separate accounts — all devices share the same central database and receive live Socket.IO updates.
4. For temporary local Wi-Fi testing only, keep `host: 0.0.0.0` and allow TCP ports `4000` and `5173` on your private network firewall.

## 5. Backups & Health Checks
- Health check endpoint: `GET /api/v1/health`
- PostgreSQL backup: `pg_dump "$DATABASE_URL" > hostelcare-backup-$(date +%F).sql`
- PostgreSQL restore: `psql "$DATABASE_URL" < hostelcare-backup-YYYY-MM-DD.sql`
- Back up your persistent `UPLOAD_DIR` volume or configure S3-compatible object storage.

## 6. Troubleshooting
- **PowerShell `npm.ps1 cannot be loaded`**: Use `npm.cmd` and `npx.cmd`, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- **Login returns 401 after refresh**: Ensure `CORS_ORIGIN` matches the exact frontend URL and `COOKIE_SECURE` is `false` on HTTP localhost / `true` on HTTPS production.
- **Email reset/alerts not sending**: SMTP is intentionally disabled when `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` are unset. In-app notifications and Socket.IO alerts remain active.
