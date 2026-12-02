# VitalTrack — Daily Health & Habit Tracking PWA

A production-ready, installable Progressive Web App (PWA) for tracking daily **Meals**, **Protein-rich Foods**, and **Exercise** with automatic midnight strikethrough, compact monthly Calendar View, column-level settings, and real Web Push notifications.

## Features

- **Three Dedicated Tracking Categories**:
  - **Meal Check**: Default `Noon Meal` and `Night Meal` columns, monthly generation, leap-year support, past corrections, and future-month protection.
  - **Daily Protein Check**: Starts with Date + `Add Column (+)`, unlimited custom food columns, sticky Date column with horizontal scrolling, rename/reorder/archive/delete with historical data preservation.
  - **Daily Exercise**: Default `Upper Body`, `Leg`, and `Belly` columns, multi-select exercises, and explicit `No Exercise` tracking (`✗` on past/no-exercise days).
- **Automatic Midnight Strikethrough**:
  - Evaluates per category in the user's configured timezone at 12:00 AM.
  - Strikes through any past row with at least 1 completed task (even if partial), never strikes through today/future/0-completion rows, and dynamically removes strikethrough if tasks are unchecked.
  - Includes a per-category **Show / Hide Strikethrough** visibility toggle that never mutates saved records.
- **Dual Viewing Modes**:
  - Instant switching between **Table View** and compact **Calendar View** (7-column grid, colored task chips, `+N more` overflow, clickable day detail sheet/modal), synchronized via PostgreSQL.
- **Dashboard & Live Clock**:
  - Real-time clock updating every second in user's timezone (`12h`/`24h`), progress rings, current & longest streaks, 14-day Recharts trend chart, quick task completion buttons, and upcoming reminders.
- **Real Web Push Notifications**:
  - Service Worker (`public/sw.js`) + `web-push` VAPID backend + PostgreSQL deduplication (`notification_deliveries`) + automatic skipping for tasks already completed today.
- **Authentication & Privacy**:
  - Email/password signup & login (`bcryptjs` 12 rounds), HttpOnly DB-backed session cookies, password reset flow, profile editing, optional Google OAuth 2.0, and strict user-scoped API queries.
- **PWA & Offline Sync**:
  - Web App Manifest, custom icons, offline asset & API caching, and IndexedDB mutation queue (`offlineQueue.ts`) that syncs automatically when connectivity returns.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Framer Motion, Recharts, Lucide Icons
- **Backend**: Node.js, Express 4, TypeScript (`NodeNext`), Zod, `web-push`, `node-cron`, `nodemailer`
- **Database**: PostgreSQL 16+ with versioned SQL migrations (`server/db/migrations/`)

## Local Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment**:
   Copy `.env.example` to `.env` and fill in your PostgreSQL connection string and VAPID keys:
   ```bash
   cp .env.example .env
   npx web-push generate-vapid-keys
   ```

3. **Run database migrations**:
   ```bash
   npm run migrate
   ```
   *(Migrations also run automatically on server startup.)*

4. **Start development servers** (Express API on `:4000` + Vite on `:5173`):
   ```bash
   npm run dev
   ```

5. **Run typecheck, tests, and production build**:
   ```bash
   npm run typecheck
   npm test
   npm run build
   npm start
   ```

## Environment Variables

See `.env.example` for all supported variables:
- `DATABASE_URL` — PostgreSQL connection string
- `SESSION_SECRET` — Random 64-char secret
- `APP_URL` — Public base URL (e.g. `https://your-app.onrender.com`)
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` — Web Push VAPID credentials
- `CRON_SECRET` — Secret header (`x-cron-secret`) for `/api/cron/dispatch-notifications`
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — Optional Google OAuth 2.0 credentials
- `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` — Optional SMTP email for password reset links

## Render Deployment & Background Notifications

The repository includes `render.yaml` for deploying the unified Node.js service + PostgreSQL database on Render.
Because Render's free Web Service plan sleeps after 15 minutes of inactivity and Render Cron Jobs require a paid plan, `.github/workflows/notification-cron.yml` is included to ping `POST /api/cron/dispatch-notifications` every 10 minutes on GitHub Actions (add `APP_URL` and `CRON_SECRET` to your GitHub repository secrets).
