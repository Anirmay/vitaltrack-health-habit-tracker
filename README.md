# VitalTrack — Daily Health, Habit & Reminder Android App (v2.0.0)

An offline-first **Android application** (Capacitor + native Java SQLite/AlarmManager/WorkManager) backed by PostgreSQL for cross-device sync, tracking daily **Meals**, **Protein-rich Foods**, **Exercise**, and **Independent Reminders**.

## Features (v2.0.0)

- **Three Dedicated Habit Categories + Independent Reminders**:
  - **Meal Check**, **Daily Protein Check**, and **Daily Exercise** with automatic midnight strikethrough, Table View, Calendar View, and per-column reminders.
  - **Reminders (`/reminders`)**: Independent reminders (`Once`, `Daily`, `Selected Weekdays`, `Weekly`, `Monthly`, `Yearly`, `Custom Interval`, with optional end date or infinite scheduling) and `Upcoming`, `Completed`, `Missed`, `Dismissed`, and `All` views.
- **Normal & Hard Reminder Levels**:
  - Choose `Normal` notifications or `Hard` full-screen lock-screen overlays (`ReminderActivity`) with adjustable **Snooze** (`-`/`+` 1–60m), **Complete** (`✓`), and **Dismiss** (`✗` without fake strikethrough).
- **Custom Sounds & Reminder Wallpapers**:
  - Built-in WAV tones, Android system notification/alarm/ringtone sounds, custom audio file picker, volume/vibration/duration controls, dynamic Android 8+ notification channels, and customizable gradient/solid/gallery photo wallpapers (brightness, blur, scrim).
- **Offline-First SQLite + Cloud Sync + Encrypted Backups**:
  - Local `vitaltrack.db` shared cleanly with native AlarmManager receivers & WorkManager background cloud sync (`CloudSyncWorker`), Android Keystore AES-256-GCM session token storage, and offline `.json`, AES-GCM password-encrypted `.vtbak.json`, `.zip`, and per-category `.csv` export/restore.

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
