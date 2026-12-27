# Live Multi-Device Sync Setup (3 Minutes — Free Tier)

Your app already supports **automatic real-time sync across all phones, tablets, and laptops** using **Firebase Cloud Firestore** (no separate server to run or wake from sleep!).

## Step 1: Create a Free Firebase Project
1. Go to https://console.firebase.google.com and click **Add project** (e.g., `hostelcare`).
2. Inside the project, go to **Build → Authentication → Get started → Sign-in method** and enable **Email/Password**.
3. Go to **Build → Firestore Database → Create database** (choose any nearby region, e.g., `asia-south1`).
4. In **Firestore Database → Rules**, paste the contents of [firestore.rules](./firestore.rules) and click **Publish**.

## Step 2: Copy Your Web App Config
1. Click the gear icon (**Project settings**) → **Your apps** → click the web icon (`</>`), register an app name (e.g., `hostelcare-web`).
2. Copy the 6 values shown in `firebaseConfig`.

## Step 3: Paste Into Vercel Environment Variables
In your Vercel project (**hostall → Settings → Environment Variables**), add these 6 keys:

| Key | Value from Firebase |
|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` |
| `VITE_FIREBASE_STORAGE_BUCKET` | `storageBucket` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` |
| `VITE_FIREBASE_APP_ID` | `appId` |

Then click **Deployments → Redeploy** on the latest commit.

## Step 4: Verify Multi-Device Sync!
- The top bar switches from amber **Single-Device Preview** to green **Live Multi-Device Sync Active (Firebase Cloud)**.
- Log in with the 3 accounts (auto-created in Firebase Auth on first login with password `ChangeMe123!`):
  - **Warden**: `warden@hostelcare.local`
  - **Student**: `student@hostelcare.local`
  - **Main Gate**: `gate@hostelcare.local`
- Apply for an outpass on **Phone A (Student)** → it instantly appears on **Phone B (Warden)**!
- Approve as **Warden** → **Main Gate** immediately sees it, taps **Mark Exit Time**, and the **Warden** gets a live toast notification!

> **Alternative (Self-Hosted PostgreSQL + Express API):** Deploy `backend/` using [render.yaml](./render.yaml) (1-click Render Blueprint) and set `VITE_DEMO_MODE=false`, `VITE_API_URL`, and `VITE_SOCKET_URL` in Vercel.
