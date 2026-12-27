# HostelCare — Hostel Maintenance Management Web App

A full-stack, mobile-first, multi-tenant **Hostel Maintenance Management Web Application** built from the Antigravity Master Build Guide.

## Tech Stack
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 + Recharts + Socket.IO client + installable PWA (`manifest.webmanifest`, `sw.js`)
- **Backend**: Node.js + Express 5 + TypeScript + Prisma ORM + Socket.IO + Zod + Helmet + CORS + Rate Limiting + bcrypt + JWT access tokens + HttpOnly refresh-token rotation
- **Database**:
  - Local zero-install default: **SQLite via Prisma** (works immediately on Windows without Docker or PostgreSQL installed)
  - Production ready: **PostgreSQL via Prisma** (`docker-compose.yml` and `backend/prisma/schema.postgresql.prisma` included)
- **File Uploads**: Non-public local storage outside web root with MIME allowlist, magic-byte validation, random UUID filenames, and authorized download endpoint (`GET /api/v1/tickets/:id/attachments/:attachmentId`).
- **Tests**: Vitest + Supertest covering auth, RBAC, IDOR prevention, cross-hostel tenant isolation, internal-note privacy, full ticket lifecycle, atomic inventory deduction, upload validation, and scoped CSV exports.

## Live Website (GitHub Pages)
Push to `main` automatically deploys an interactive web preview via [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml). In GitHub **Settings → Pages → Build and deployment → Source**, choose **GitHub Actions**.
- When hosted on GitHub Pages (static hosting without a server), the app runs in **Interactive Preview Mode** stored in your browser so every screen, ticket workflow, and **Attendance with Face Verification** works immediately.
- For full multi-phone real-time sync with the Express + Prisma + PostgreSQL database, deploy the backend using [DEPLOYMENT.md](./DEPLOYMENT.md).

## Quick Start (Windows PowerShell)

```powershell
# 1) Install dependencies
npm.cmd install --prefix backend
npm.cmd install --prefix frontend

# 2) Push database schema, generate Prisma client & seed clearly-labelled DEMO data
Set-Location backend
npx.cmd prisma db push
npx.cmd prisma generate
npm.cmd run db:seed
Set-Location ..

# 3) Start both backend (http://localhost:4000) and frontend (http://localhost:5173)
npm.cmd run dev
```

On macOS/Linux, use `npm` and `npx` instead of `npm.cmd` and `npx.cmd`.

## Demo Seed Accounts (Development Only)
Password for all seeded demo accounts: `ChangeMe123!` (configurable via `DEMO_SEED_PASSWORD` in `backend/.env`).

| Role | Email | Scope |
|---|---|---|
| Super Admin | `superadmin@hostelcare.local` | All hostels & global settings |
| Hostel Admin / Warden | `warden.north@hostelcare.local` | North Ridge Residence (`NORTH`) |
| Maintenance Supervisor | `supervisor.north@hostelcare.local` | North Ridge Residence (`NORTH`) |
| Technician (Plumbing) | `tech.plumbing@hostelcare.local` | Assigned jobs only |
| Technician (Electrical) | `tech.electrical@hostelcare.local` | Assigned jobs only |
| Resident | `resident.asha@hostelcare.local` | Room A-101, own tickets only |
| Resident | `resident.dev@hostelcare.local` | Room A-102, own tickets only |
| Security / Reception | `security.north@hostelcare.local` | Permitted room/issue lookup |
| Hostel B Warden | `warden.south@hostelcare.local` | South Courtyard Hall (`SOUTH`) |

> **Security Note**: Remove or change all demo credentials before deploying to production.

## Running Verification Tests

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

## Key Features Implemented
- **Auth & Sessions**: Login/logout, short-lived JWT access tokens + rotating HttpOnly refresh cookies, account lockout after repeated failed attempts, password change with session revocation, forgot/reset password flow, admin-only user provisioning & deactivation.
- **Multi-Tenant Isolation**: Backend middleware (`resolveHostelScope`, `assertHostelAccess`) enforces hostel scoping on every route and query.
- **Ticketing Lifecycle**: Unique ticket numbers, Draft → Submitted → Under Review → Assigned → In Progress → Waiting for Parts / Resident → Resolved → Closed / Reopened / Rejected state machine enforced server-side with full `TicketStatusHistory`, SLA due dates, emergency alerts, photo evidence uploads, internal staff-only notes (never leaked to residents), bulk assign, and resident satisfaction ratings.
- **Hostel Structure & Assets**: Hostels, buildings, floors, rooms, auto-generated beds, active occupancy tracking, equipment asset register with serial numbers, warranty dates, and service records.
- **Inventory & Spare Parts**: SKU catalogue, suppliers, low-stock alerts, stock-in/stock-out, and atomic transactional part usage linked to work orders.
- **Preventive Maintenance**: Recurring schedules (`DAILY`/`WEEKLY`/`MONTHLY`/`QUARTERLY`/`YEARLY`) with checklists; completing a task automatically creates the next due occurrence.
- **Announcements & Realtime**: Audience-targeted notices (`ALL`, `BUILDING`, `FLOOR`, `ROOM`) plus authenticated Socket.IO updates scoped to authorized rooms.
- **Reports & Audit Log**: Role- and hostel-scoped ticket analytics, printable view, CSV export with formula-injection protection, and searchable audit trail.
- **Attendance with Face Verification**: Live webcam enrollment (2-frame averaged 128-dim perceptual descriptor), 2-step motion liveness check, server-side cosine similarity verification (`>= 78%`), check-in/check-out tracking, late arrival detection, admin manual overrides (audit-logged), CSV export, privacy control to delete enrolled face templates, and photo-upload fallback.
- **Mobile-First PWA**: Responsive sidebar/bottom navigation, light/dark mode, offline banner, web app manifest, service worker, and install instructions.

## Production Deployment
See [DEPLOYMENT.md](./DEPLOYMENT.md) for hosted PostgreSQL setup, Docker Compose, HTTPS/CORS/secrets configuration, multi-phone installation, backups, and troubleshooting.
