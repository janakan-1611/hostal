# HostelCare — 3-Login Hostel Outpass, Face Attendance & Gate System

A neat, mobile-first, phone-installable (PWA) web application focused on **student outpass requests, warden approval, face-verified student attendance, main gate exit/entry time notifications, and room/hostel complaints**.

## Exactly 3 Logins Only
Password for all demo accounts: `ChangeMe123!`

| Role | Email | Capabilities |
|---|---|---|
| **Warden** | `warden@hostelcare.local` | Approve/reject outpasses (with reason), view face-verified attendance logs, receive live Main Gate exit/entry notifications, resolve student complaints |
| **Student** | `student@hostelcare.local` | Apply for outpasses, mark hostel presence **only by verifying face**, raise room/hostel complaints through Warden, receive approval & gate alerts |
| **Main Gate / Security** | `gate@hostelcare.local` | Verify approved outpasses by pass code, log exact **Exit Time** & **Return Entry Time** (sends instant notification to Warden & Student) |

## Key Features
- **Student Outpass Requests**: Apply with destination, reason, parent phone, planned leaving & return time; generates unique pass code (`OP-XXX-1234`).
- **Warden Approval**: One-click approve or reject (mandatory reason) with instant student notification.
- **Main Gate Exit & Entry Tracking**: Security verifies approved passes and stamps exact Exit and Return Entry times; immediately alerts both the Warden and the Student.
- **Face-Verified Attendance Only**: Students enroll with consent and mark presence exclusively via live webcam face verification (2-frame motion liveness check + cosine similarity match `>= 78%`). Includes photo-upload fallback and delete-my-face-data privacy control.
- **Student Complaints**: Raise room or hostel premises complaints with category, priority, description, and optional photo evidence; track status updates from the Warden.
- **Downloadable on Phones (PWA)**: Install directly to Android/iPhone Home Screen from Chrome or Safari.

## Run Locally (Windows PowerShell)
```powershell
npm.cmd install --prefix backend
npm.cmd install --prefix frontend
Set-Location backend
.\node_modules\.bin\prisma.cmd db push
.\node_modules\.bin\prisma.cmd generate
npm.cmd run db:seed
Set-Location ..
npm.cmd run dev
```

## Testing & Build
```powershell
npm.cmd test --prefix backend
npm.cmd run build
```

## Live Hosting
- **Vercel**: Configured via `vercel.json` (auto-builds `frontend/dist` with `VITE_BASE=/`).
- **GitHub Pages**: Static build published to repo root (`index.html`, `assets/`, `.nojekyll`) and updated automatically via `.github/workflows/deploy-pages.yml`.
- For full multi-device database sync, deploy the backend following [DEPLOYMENT.md](./DEPLOYMENT.md) and set `VITE_DEMO_MODE=false`, `VITE_API_URL`, and `VITE_SOCKET_URL`.
