# Deployment Guide

## Production URLs

| Service | URL | Platform |
|---------|-----|----------|
| **Frontend** | https://smart-canteen.peelapuneeth.workers.dev | Cloudflare Workers |
| **Backend API** | https://miniproj-m2b6.onrender.com/api | Render.com |
| **Database** | Neon PostgreSQL (smart-canteen project) | neon.tech |

## Demo Accounts

| Email | Password | Role |
|-------|----------|------|
| `cse24733206@matrusri.edu.in` | `password` | STUDENT — Puneeth Peela (roll 206) |
| `cse24733234@matrusri.edu.in` | `password` | STUDENT — Vinay Krishna (roll 234) |
| `staff@matrusri.edu.in` | `password` | KITCHEN_STAFF |
| `manager@matrusri.edu.in` | `password` | MANAGER |
| `prof@matrusri.edu.in` | `password` | PROFESSOR |

---

## Prerequisites

1. **Neon PostgreSQL** — https://neon.tech (free tier available)
2. **Render.com** — https://render.com (free tier available)
3. **Cloudflare** — https://dash.cloudflare.com (free tier available)
4. **GitHub account** — https://github.com

---

## Step 1: Set Up Neon Database

1. Create a free account at https://neon.tech
2. Create a new project called `smart-canteen`
3. Copy the connection string:
   ```
   postgresql://user:password@ep-xxx.us-east-2.aws.neon.tech/dbname?sslmode=require
   ```
4. Keep this string safe — you'll need it for the backend.

---

## Step 2: Run Database Migrations Locally

```bash
cd backend

# Create your .env file
cp .env.example .env
# Edit .env and set DATABASE_URL to your Neon connection string

# Install dependencies
npm install

# Generate Prisma client
npx prisma generate

# Run migration (creates all tables)
npx prisma migrate dev --name init

# Seed database with demo data
npm run prisma:seed
```

Demo accounts created by seed:
| Email | Password | Role |
|-------|----------|------|
| `cse24733206@matrusri.edu.in` | `password` | STUDENT — Puneeth Peela (roll 206) |
| `cse24733234@matrusri.edu.in` | `password` | STUDENT — Vinay Krishna (roll 234) |
| `staff@matrusri.edu.in` | `password` | KITCHEN_STAFF |
| `manager@matrusri.edu.in` | `password` | MANAGER |
| `prof@matrusri.edu.in` | `password` | PROFESSOR |

---

## Step 3: Deploy Backend to Render.com

1. Create a free account at https://render.com
2. Click **New** → **Web Service**
3. Connect GitHub and select `PuneethPeela/miniproj`
4. Configure:
   - **Name**: `miniproj`
   - **Runtime**: Node
   - **Root Directory**: `backend`
   - **Branch**: main
   - **Region**: Oregon (US West)
   - **Instance**: Free ($0/month)
5. Set **Build Command**:
   ```
   npm install --include=dev && npx prisma generate && npm run build
   ```
6. Set **Start Command**:
   ```
   node dist/index.js
   ```
7. Add **Environment Variables**:
   ```
   PORT=3000
   DATABASE_URL=<your-neon-connection-string>
   CLIENT_ORIGIN=https://smart-canteen.peelapuneeth.workers.dev
   JWT_SECRET=<generate with: openssl rand -hex 32>
   NODE_ENV=production
   ```
   > `JWT_SECRET` is **required** — with `NODE_ENV=production` the server refuses
   > to start if it is missing (fail-fast, no insecure fallback).
8. Click **Create Web Service**

> **Docker vs. npm:** `backend/Dockerfile` is a multi-stage Node 20 image
> (builder: `npm ci` → `prisma generate` → `npm run build`; runtime:
> `node dist/index.js`). If Render's Docker detection picks it up for the
> `backend` root directory, the Build/Start commands above are ignored.
> Either way, migrations are **not** run at deploy time — run them locally
> (Step 2).

---

## Step 4: Deploy Frontend to Cloudflare

1. Install Wrangler CLI:
   ```bash
   npm install -g wrangler
   wrangler login
   ```

2. Create `wrangler.jsonc` in project root:
   ```json
   {
     "name": "smart-canteen",
     "compatibility_date": "2026-09-11",
     "assets": {
       "directory": "./frontend/dist",
       "not_found_handling": "single-page-application"
     }
   }
   ```

3. Build and deploy:
   ```bash
   cd frontend
   VITE_API_URL=https://miniproj-m2b6.onrender.com/api \
   VITE_SOCKET_URL=https://miniproj-m2b6.onrender.com \
   VITE_GOOGLE_CLIENT_ID=<your-google-client-id> \
   npm run build
   cd ..
   wrangler deploy
   ```
   > Without `VITE_GOOGLE_CLIENT_ID`, Google sign-in shows
   > "Google Sign-In is not configured" on the live site.

---

## Environment Variables Reference

### Backend (Render.com)
| Variable | Description | Value |
|----------|-------------|-------|
| `PORT` | Server port | `3000` |
| `DATABASE_URL` | Neon PostgreSQL URL | `postgresql://...` |
| `CLIENT_ORIGIN` | Frontend URL for CORS | `https://smart-canteen.peelapuneeth.workers.dev` |
| `JWT_SECRET` | Secret for JWT signing (required in production) | `<openssl rand -hex 32>` |
| `NODE_ENV` | Set to `production` on Render (enforces `JWT_SECRET`) | `production` |
| `GOOGLE_CLIENT_ID` | Google OAuth 2.0 client ID (public) | `....apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | Google OAuth 2.0 client secret | from Google Cloud Console |
| `GOOGLE_REDIRECT_URI` | Optional override of OAuth redirect URI | defaults to `CLIENT_ORIGIN` + `/auth/google/callback` |

> Token expiry is hardcoded to `7d` in `backend/src/services/auth.service.ts` —
> `JWT_EXPIRES_IN` is **not** read from the environment.

### Frontend (Cloudflare)
| Variable | Description | Value |
|----------|-------------|-------|
| `VITE_API_URL` | Backend API base URL | `https://miniproj-m2b6.onrender.com/api` |
| `VITE_SOCKET_URL` | WebSocket server URL | `https://miniproj-m2b6.onrender.com` |
| `VITE_GOOGLE_CLIENT_ID` | Same Google OAuth client ID as backend | `....apps.googleusercontent.com` |

> **Important:** `VITE_*` values are baked in at **build time**. If you build without them
> (e.g. plain `npm run build`), the bundle falls back to `http://localhost:3000` and the live
> site shows "Failed to fetch". Always pass them on the build command, or set them in a
> `frontend/.env` file before building.

---

## Google OAuth Setup (Google Cloud Console)

1. Go to **APIs & Services → OAuth consent screen**
   - User type: **Internal** (Google Workspace) or **External**
   - Under **Audience → Authorized domains**, add `matrusri.edu.in`
   - Scopes: `email`, `profile`, `openid`
2. Go to **APIs & Services → Credentials → Create credentials → OAuth client ID** (Web application)
3. Add **Authorized redirect URIs** (both, exact match):

| Environment | Redirect URI |
|-------------|--------------|
| Local dev | `http://localhost:5173/auth/google/callback` |
| Live (Cloudflare) | `https://smart-canteen.peelapuneeth.workers.dev/auth/google/callback` |

4. Copy the **Client ID** and **Client Secret**:
   - Client ID → Render env `GOOGLE_CLIENT_ID` **and** frontend env `VITE_GOOGLE_CLIENT_ID`
   - Client Secret → Render env `GOOGLE_CLIENT_SECRET` only (never expose in frontend)

Sign-in sends `hd=matrusri.edu.in` on the authorize URL, and the backend independently
re-verifies the returned email domain (plus the `hd` claim and `email_verified`) before
issuing a session.

---

## Security Notes

- **`JWT_SECRET` is mandatory in production** — the server fails fast at startup
  when `NODE_ENV=production` and no secret is set (never falls back to a known key).
  Generate one with `openssl rand -hex 32`.
- **Rate limiting** (in-memory, per IP): all `/api` routes 600 req/15 min;
  login/register/Google 50 req/15 min; password-reset OTP endpoints 10 req/15 min.
  Buckets reset on server restart. Render's free instance sleeps, which also
  resets them.
- **Security headers** via `helmet` (HSTS, X-Frame-Options, nosniff, …) and CORS
  locked to `CLIENT_ORIGIN`.
- **Password checks are constant-time** (`crypto.timingSafeEqual`) for both
  passwords and reset OTPs; passwords are salted scrypt hashes.
- **WebSocket auth**: socket connections must present the same JWT
  (`socket.auth.token`); students can only join their own order rooms,
  staff can join any order/kitchen room.
- **Role-gated endpoints**: menu mutations require `KITCHEN_STAFF`; order status
  changes, token lookup, the active-order feed, and the batch aggregator require
  `KITCHEN_STAFF`/`MANAGER`/`PROFESSOR`; stock-request creation and `mine`
  require `KITCHEN_STAFF`, while `pending`/`approve`/`reject` require `MANAGER`.
- Known trade-offs kept for UX/demo purposes: login responses distinguish
  unknown-email vs wrong-password (enumeration), public staff self-signup, and
  the token stored in `localStorage`. Password-reset OTPs are always sent
  through an **Ethereal test account** (preview URL is logged to the server
  console) — there are no SMTP environment variables in the code yet, so
  production reset emails are not delivered to real inboxes.

---

## Local Development

```bash
# Terminal 1 — Backend
cd backend
cp .env.example .env   # Set DATABASE_URL to your Neon string
npm install
npx prisma generate
npx prisma migrate dev
npm run prisma:seed
npm run dev

# Terminal 2 — Frontend
cd frontend
npm install
npm run dev
```

Frontend: http://localhost:5173 | Backend: http://localhost:3000

---

## Features Included

### Student
- Register / Login with JWT authentication
- Browse menu with search and category filter
- Add items to cart and place orders
- Track order status in real-time (PENDING → CONFIRMED → PREPARING → READY → PICKED_UP)
- Pick up orders when ready
- Cancel pending orders
- View queue status and estimated wait time

### Kitchen Staff
- View active orders with real-time updates
- Advance order status (PENDING → CONFIRMED → PREPARING → READY)
- Manage menu items (Add / Edit / Delete / Toggle availability)
- View queue analytics

### Manager
- Approve or reject stock restock requests (`/api/stock-requests/pending`, `…/approve`, `…/reject`)
- Same kitchen, queue and analytics access as kitchen staff (`MANAGER` counts as a staff role)
- Note: menu create/update/delete is restricted to `KITCHEN_STAFF` only

### Real-time
- Socket.io WebSocket events for live order updates
- Queue status broadcast to all connected clients
- Kitchen dashboard auto-updates on new orders

---

## Project Structure

```
/
├── backend/
│   ├── src/
│   │   ├── controllers/     # Request handlers
│   │   ├── services/        # Business logic
│   │   ├── routes/          # API routes
│   │   ├── middleware/       # Auth, validation, errors
│   │   ├── lib/             # Prisma client, Socket helpers
│   │   └── types/           # TypeScript enums & interfaces
│   ├── prisma/
│   │   ├── schema.prisma    # Database schema
│   │   └── seed.ts          # Demo data seeder
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/      # Reusable UI components
│   │   ├── pages/           # Route pages
│   │   ├── contexts/        # Auth & Socket providers
│   │   ├── hooks/           # Custom React hooks
│   │   ├── lib/             # API client, Socket config
│   │   └── types/           # TypeScript types
│   └── package.json
├── docs/
│   ├── TRD.md               # Technical Requirements Document
│   └── MRD.md               # Market Requirements Document
├── wrangler.jsonc            # Cloudflare Workers config
└── DEPLOYMENT.md            # This file
```
