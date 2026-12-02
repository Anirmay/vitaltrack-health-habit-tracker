# VitalTrack 1-Minute Notification Scheduler (Free Tier)

This folder replaces the 5-minute GitHub Actions workflow with a **1-minute** external cron trigger (zero paid services required).

## Option A: Cloudflare Workers Cron Trigger (Recommended — 100k free requests/day)

1. Install & authenticate Wrangler:
   ```bash
   cd cloudflare-worker
   npm install
   npx wrangler login
   ```
2. Store your Render `CRON_SECRET` securely as a Worker secret:
   ```bash
   npx wrangler secret put CRON_SECRET
   ```
3. Deploy the 1-minute Cron Worker (`* * * * *`):
   ```bash
   npm run deploy
   ```

## Option B: cron-job.org (Zero-CLI Web Dashboard — 1-minute free cron)

1. Sign up free at https://cron-job.org.
2. Create a new cronjob:
   - **URL:** `https://vitaltrack-app.onrender.com/api/cron/dispatch-notifications?window=5`
   - **Schedule:** Every **1 minute** (`* * * * *`)
   - **Request Method:** `POST`
   - **Headers:**
     - `x-cron-secret`: `<your CRON_SECRET>`
     - `Content-Type`: `application/json`
   - **Timeout:** `30` seconds (allows Render free tier to wake up cleanly)
