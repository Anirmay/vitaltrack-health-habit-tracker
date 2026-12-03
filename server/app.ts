import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { appVersionRouter, fetchLatestGithubRelease } from './routes/appVersion.js';
import { authRouter } from './routes/auth.js';
import { dashboardRouter } from './routes/dashboard.js';
import { downloadsRouter } from './routes/downloads.js';
import { healthRouter } from './routes/health.js';
import { settingsRouter } from './routes/settings.js';
import { syncRouter } from './routes/sync.js';
import { trackingRouter } from './routes/tracking.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  const allowedOrigins = new Set([
    env.appUrl.replace(/\/$/, ''),
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
  ]);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!env.isProduction || !origin || allowedOrigins.has(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api', apiRateLimiter);
  app.use('/api/health', healthRouter);
  app.use('/api/app', appVersionRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/tracking', trackingRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/downloads', downloadsRouter);
  app.use('/api/sync', syncRouter);

  const distDir = path.resolve(__dirname, '../dist');
  app.use('/assets', express.static(path.join(distDir, 'assets')));
  app.use('/icons', express.static(path.join(distDir, 'icons')));

  // Simple Android APK landing page at root
  app.get('/', async (_req, res) => {
    const info = await fetchLatestGithubRelease();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>VitalTrack Android App — Download</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0; font-family: Inter, system-ui, -apple-system, sans-serif;
      background: #070a10; color: #f1f5f9; min-height: 100vh;
      display: flex; align-items: center; justify-content: center; padding: 24px;
    }
    .card {
      max-width: 440px; width: 100%; background: #0d111a;
      border: 1px solid rgba(148,163,184,0.16); border-radius: 24px;
      padding: 32px 26px; text-align: center;
      box-shadow: 0 24px 60px rgba(0,0,0,0.55);
    }
    .logo {
      width: 64px; height: 64px; border-radius: 18px; margin: 0 auto 18px;
      background: linear-gradient(135deg, #7c3aed, #4f46e5);
      display: flex; align-items: center; justify-content: center;
      font-size: 28px; font-weight: 800; color: #fff;
      box-shadow: 0 12px 28px rgba(124,58,237,0.35);
    }
    h1 { margin: 0 0 8px; font-size: 24px; font-weight: 800; }
    p { margin: 0 0 22px; color: #94a3b8; font-size: 14px; line-height: 1.55; }
    .badge {
      display: inline-block; padding: 4px 12px; border-radius: 999px;
      background: rgba(139,92,246,0.16); color: #c4b5fd;
      font-size: 12px; font-weight: 600; margin-bottom: 16px;
    }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      width: 100%; padding: 14px 20px; border-radius: 14px;
      background: linear-gradient(90deg, #7c3aed, #4f46e5);
      color: #fff; text-decoration: none; font-weight: 700; font-size: 15px;
      box-shadow: 0 10px 25px rgba(124,58,237,0.3);
    }
    .btn:hover { opacity: 0.94; }
    .meta {
      margin-top: 18px; font-size: 12px; color: #64748b; line-height: 1.5;
    }
    .meta a { color: #a78bfa; text-decoration: none; }
  </style>
</head>
<body>
  <main class="card">
    <div class="logo">✓</div>
    <div class="badge">Android APK • ${escapeHtml(info.tagName)}</div>
    <h1>VitalTrack</h1>
    <p>Personal daily Meal, Protein &amp; Exercise habit tracker with offline sync, automatic midnight strikethrough, Calendar View, and exact Android reminders.</p>
    <a class="btn" href="/api/downloads/android-apk">Download VitalTrack APK (${escapeHtml(info.tagName)})</a>
    <div class="meta">
      Install on Android to keep your existing data automatically synced.<br/>
      <a href="${escapeHtml(info.releaseUrl)}">View release notes on GitHub</a> • <a href="/api/health">API Health</a>
    </div>
  </main>
</body>
</html>`);
  });

  // Preserve /reset-password UI route so email reset links continue working cleanly
  app.get('/reset-password', (_req, res, next) => {
    const indexPath = path.join(distDir, 'index.html');
    res.sendFile(indexPath, (err) => {
      if (err) next(err);
    });
  });

  app.use(errorHandler);
  return app;
}
