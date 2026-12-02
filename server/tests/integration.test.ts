import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import webpush from 'web-push';
import { env } from '../config/env.js';
import { createApp } from '../app.js';
import { runMigrations } from '../db/migrate.js';
import { closePool, query } from '../db/pool.js';
import { resetFcmTokenCacheForTest, sendFcmToUser } from '../services/fcmService.js';
import { getLocalDateParts } from '../utils/date.js';

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('VitalTrack Full-Stack API & PostgreSQL Integration Tests', () => {
  const app = createApp();
  const agentA = request.agent(app);
  const agentB = request.agent(app);

  const emailA = `vitaltrack_test_a_${Date.now()}@example.com`;
  const emailB = `vitaltrack_test_b_${Date.now()}@example.com`;
  const password = 'StrongPassword123!';

  beforeAll(async () => {
    await runMigrations();
  }, 20000);

  afterAll(async () => {
    await query('DELETE FROM users WHERE email = ANY($1)', [[emailA, emailB]]);
    await closePool();
  }, 20000);

  it('registers User A, seeds defaults, logs out, and logs back in', async () => {
    const reg = await agentA.post('/api/auth/register').send({
      fullName: 'Test Athlete',
      email: emailA,
      password,
      timezone: 'Asia/Kolkata',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.email).toBe(emailA.toLowerCase());
    expect(reg.body.user.timezone).toBe('Asia/Kolkata');

    const me1 = await agentA.get('/api/auth/me');
    expect(me1.status).toBe(200);
    expect(me1.body.user.fullName).toBe('Test Athlete');

    await agentA.post('/api/auth/logout');
    const meAfterLogout = await agentA.get('/api/auth/me');
    expect(meAfterLogout.status).toBe(401);

    const login = await agentA.post('/api/auth/login').send({
      email: emailA,
      password,
    });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe(emailA.toLowerCase());
  }, 20000);

  it('enforces start dates, future-month restrictions, and leap-year day counts on Meal Check', async () => {
    const feb2024 = await agentA.get('/api/tracking/meal/month?year=2024&month=2');
    expect(feb2024.status).toBe(200);
    expect(feb2024.body.daysInMonth).toBe(29);
    expect(feb2024.body.columns.map((c: { name: string }) => c.name)).toEqual([
      'Noon Meal',
      'Night Meal',
    ]);

    const noonId = feb2024.body.columns[0].id;
    const localToday: string = feb2024.body.localToday;
    const startRes = await agentA.patch('/api/tracking/meal/settings').send({
      startDate: '2024-02-15',
    });
    expect(startRes.status).toBe(200);

    // Before start date must fail
    const beforeStart = await agentA.put('/api/tracking/meal/record').send({
      columnId: noonId,
      recordDate: '2024-02-14',
      completed: true,
    });
    expect(beforeStart.status).toBe(400);
    expect(beforeStart.body.code).toBe('BEFORE_START_DATE');

    // Future month must fail
    const [ty, tm] = localToday.split('-').map(Number);
    const nextMonthY = tm === 12 ? ty + 1 : ty;
    const nextMonthM = tm === 12 ? 1 : tm + 1;
    const futureDate = `${nextMonthY}-${String(nextMonthM).padStart(2, '0')}-01`;
    const futureRes = await agentA.put('/api/tracking/meal/record').send({
      columnId: noonId,
      recordDate: futureDate,
      completed: true,
    });
    expect(futureRes.status).toBe(400);
    expect(futureRes.body.code).toBe('FUTURE_MONTH_RESTRICTED');

    // Valid past date >= startDate succeeds
    const validPast = await agentA.put('/api/tracking/meal/record').send({
      columnId: noonId,
      recordDate: '2024-02-16',
      completed: true,
    });
    expect(validPast.status).toBe(200);

    // Current date succeeds
    const validToday = await agentA.put('/api/tracking/meal/record').send({
      columnId: noonId,
      recordDate: localToday,
      completed: true,
    });
    expect(validToday.status).toBe(200);
  }, 20000);

  it('supports Protein custom columns, rename, and archive preserving historical records', async () => {
    const initial = await agentA.get('/api/tracking/protein/month?year=2026&month=12');
    expect(initial.body.columns).toHaveLength(0);

    await agentA.patch('/api/tracking/protein/settings').send({
      startDate: '2026-01-01',
    });

    const addRes = await agentA.post('/api/tracking/protein/columns').send({
      name: 'Soya Bean',
      color: '#10b981',
      reminderTime: '13:00',
      notificationEnabled: true,
    });
    expect(addRes.status).toBe(201);
    const colId = addRes.body.column.id;

    // Mark a record in Jan 2026
    await agentA.put('/api/tracking/protein/record').send({
      columnId: colId,
      recordDate: '2026-01-10',
      completed: true,
    });

    // Rename & Archive
    const renameRes = await agentA.patch(`/api/tracking/columns/${colId}`).send({
      name: 'Roasted Soya Bean',
      isArchived: true,
    });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.column.name).toBe('Roasted Soya Bean');
    expect(renameRes.body.column.isArchived).toBe(true);

    // Jan 2026 still includes archived column because it has a record there
    const jan2026 = await agentA.get('/api/tracking/protein/month?year=2026&month=1');
    expect(jan2026.body.columns).toHaveLength(1);
    expect(jan2026.body.columns[0].name).toBe('Roasted Soya Bean');
    expect(jan2026.body.records['2026-01-10'][colId]).toBe(true);

    // Feb 2026 has 0 active columns because archived columns don't carry forward
    const feb2026 = await agentA.get('/api/tracking/protein/month?year=2026&month=2');
    expect(feb2026.body.columns).toHaveLength(0);
  }, 20000);

  it('handles Exercise defaults and No Exercise mutual exclusion', async () => {
    await agentA.patch('/api/tracking/exercise/settings').send({
      startDate: '2026-01-01',
    });
    const exMonth = await agentA.get('/api/tracking/exercise/month?year=2026&month=11');
    expect(exMonth.body.columns.map((c: { name: string }) => c.name)).toEqual([
      'Upper Body',
      'Leg',
      'Belly',
    ]);
    const upperId = exMonth.body.columns[0].id;

    await agentA.put('/api/tracking/exercise/record').send({
      columnId: upperId,
      recordDate: '2026-11-10',
      completed: true,
    });

    // Marking No Exercise clears exercise completions for that date
    await agentA.put('/api/tracking/exercise/day-status').send({
      recordDate: '2026-11-10',
      noExercise: true,
    });

    const updated = await agentA.get('/api/tracking/exercise/month?year=2026&month=11');
    expect(updated.body.dayStatuses['2026-11-10'].noExercise).toBe(true);
    expect(updated.body.records['2026-11-10'][upperId]).toBe(false);
  }, 20000);

  it('isolates data strictly between users and exports JSON/CSV', async () => {
    const regB = await agentB.post('/api/auth/register').send({
      fullName: 'User Beta',
      email: emailB,
      password,
    });
    expect(regB.status).toBe(201);

    const aMonth = await agentA.get('/api/tracking/meal/month?year=2024&month=2');
    const colA = aMonth.body.columns[0].id;

    // User B cannot modify User A's column
    const hijack = await agentB.patch(`/api/tracking/columns/${colA}`).send({
      name: 'Hacked',
    });
    expect(hijack.status).toBe(404);

    // Dashboard & Exports work for User A
    const dash = await agentA.get('/api/dashboard');
    expect(dash.status).toBe(200);
    expect(dash.body.categories.meal.todayCompleted).toBeGreaterThanOrEqual(1);

    const exportJson = await agentA.get('/api/settings/export?format=json');
    expect(exportJson.status).toBe(200);
    const exportCsv = await agentA.get('/api/settings/export?format=csv');
    expect(exportCsv.status).toBe(200);
    expect(exportCsv.text).toContain('category,record_date,column_name,completed');
  }, 20000);

  it('delivers password reset email over SMTP, resets password, and revokes old sessions', async () => {
    let capturedEmail = '';
    const smtpServer = net.createServer((socket) => {
      let inData = false;
      socket.write('220 localhost SMTP Test\r\n');
      socket.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        if (inData) {
          capturedEmail += text;
          if (capturedEmail.includes('\r\n.\r\n')) {
            inData = false;
            socket.write('250 2.0.0 OK\r\n');
          }
          return;
        }
        const upper = text.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-localhost\r\n250 AUTH PLAIN LOGIN\r\n');
        } else if (upper.startsWith('AUTH ')) {
          socket.write('235 2.7.0 Authentication successful\r\n');
        } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
          socket.write('250 2.1.0 OK\r\n');
        } else if (upper.startsWith('DATA')) {
          inData = true;
          socket.write('354 Start mail input\r\n');
        } else if (upper.startsWith('QUIT')) {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      });
    });

    await new Promise<void>((resolve) => smtpServer.listen(0, '127.0.0.1', resolve));
    const port = (smtpServer.address() as net.AddressInfo).port;

    const prevHost = env.smtpHost;
    const prevPort = env.smtpPort;
    const prevUser = env.smtpUser;
    const prevPass = env.smtpPass;
    const prevSecure = env.smtpSecure;

    env.smtpHost = '127.0.0.1';
    env.smtpPort = port;
    env.smtpUser = 'testuser';
    env.smtpPass = 'testpass';
    env.smtpSecure = false;

    try {
      const forgotRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: emailA });
      expect(forgotRes.status).toBe(200);
      expect(forgotRes.body.smtpConfigured).toBe(true);

      const unwrapped = capturedEmail.replace(/=\r?\n/g, '');
      const match = unwrapped.match(/token=3D([A-Za-z0-9_%-]+)|token=([A-Za-z0-9_%-]+)/);
      const rawToken = decodeURIComponent(match?.[1] || match?.[2] || '');
      expect(rawToken.length).toBeGreaterThan(10);

      const newPass = 'ResetStrongPass456!';
      const resetRes = await request(app)
        .post('/api/auth/reset-password')
        .send({ token: rawToken, newPassword: newPass });
      expect(resetRes.status).toBe(200);

      // Existing session for User A must now be revoked
      const oldSessionCheck = await agentA.get('/api/auth/me');
      expect(oldSessionCheck.status).toBe(401);

      // Logging in with new password works
      const reLogin = await agentA
        .post('/api/auth/login')
        .send({ email: emailA, password: newPass });
      expect(reLogin.status).toBe(200);
    } finally {
      env.smtpHost = prevHost;
      env.smtpPort = prevPort;
      env.smtpUser = prevUser;
      env.smtpPass = prevPass;
      env.smtpSecure = prevSecure;
      smtpServer.close();
    }
  }, 20000);

  it('delivers encrypted Web Push notification via cron, deduplicates, and skips completed tasks', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-push-'));
    const keyFile = path.join(tmpDir, 'key.pem');
    const certFile = path.join(tmpDir, 'cert.pem');
    const opensslBin =
      process.platform === 'win32'
        ? 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe'
        : 'openssl';
    execFileSync(opensslBin, [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-keyout',
      keyFile,
      '-out',
      certFile,
      '-days',
      '1',
      '-nodes',
      '-subj',
      '/CN=127.0.0.1',
    ]);

    const receivedPushes: { headers: Record<string, string | string[] | undefined>; bodySize: number }[] = [];
    const pushServer = https.createServer(
      { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) },
      (req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          receivedPushes.push({
            headers: req.headers,
            bodySize: Buffer.concat(chunks).length,
          });
          res.writeHead(201);
          res.end();
        });
      },
    );

    await new Promise<void>((resolve) => pushServer.listen(0, '127.0.0.1', resolve));
    const pushPort = (pushServer.address() as net.AddressInfo).port;

    const vapidKeys = webpush.generateVAPIDKeys();
    const prevPub = env.vapidPublicKey;
    const prevPriv = env.vapidPrivateKey;
    const prevCron = env.cronSecret;
    const prevTlsReject = process.env.NODE_TLS_REJECT_UNAUTHORIZED;

    env.vapidPublicKey = vapidKeys.publicKey;
    env.vapidPrivateKey = vapidKeys.privateKey;
    env.cronSecret = 'test-cron-secret-xyz';
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

    try {
      // Generate real client P-256 ECDH subscription keys
      const clientECDH = crypto.createECDH('prime256v1');
      clientECDH.generateKeys();
      const p256dh = clientECDH.getPublicKey('base64url');
      const auth = crypto.randomBytes(16).toString('base64url');

      const subRes = await agentA.post('/api/notifications/subscribe').send({
        endpoint: `https://127.0.0.1:${pushPort}/push/sub-1`,
        keys: { p256dh, auth },
      });
      expect(subRes.status).toBe(201);

      // Set Night Meal (not yet completed today) reminder to current local HH:MM
      const mealMonth = await agentA.get('/api/tracking/meal/month?year=2026&month=12');
      const nightCol = mealMonth.body.columns.find((c: { name: string }) => c.name === 'Night Meal');
      const noonCol = mealMonth.body.columns.find((c: { name: string }) => c.name === 'Noon Meal');
      const localParts = getLocalDateParts('Asia/Kolkata');

      await agentA.patch(`/api/tracking/columns/${nightCol.id}`).send({
        reminderTime: localParts.hhmm,
        notificationEnabled: true,
      });
      // Also set Noon Meal (already completed today) to test skip-completed logic
      await agentA.patch(`/api/tracking/columns/${noonCol.id}`).send({
        reminderTime: localParts.hhmm,
        notificationEnabled: true,
      });

      // First cron dispatch -> should send Night Meal (1) and skip completed Noon Meal (1)
      const cron1 = await request(app)
        .post('/api/cron/dispatch-notifications')
        .set('x-cron-secret', 'test-cron-secret-xyz');
      expect(cron1.status).toBe(200);
      expect(cron1.body.sent).toBeGreaterThanOrEqual(1);
      expect(cron1.body.skippedCompleted).toBeGreaterThanOrEqual(1);
      expect(receivedPushes.length).toBeGreaterThanOrEqual(1);
      expect(receivedPushes[0].headers['content-encoding']).toBe('aes128gcm');
      expect(receivedPushes[0].bodySize).toBeGreaterThan(20);

      const countAfterFirst = receivedPushes.length;

      // Second cron dispatch same day -> deduplicated, sends 0 new notifications for Night Meal
      const cron2 = await request(app)
        .post('/api/cron/dispatch-notifications')
        .set('x-cron-secret', 'test-cron-secret-xyz');
      expect(cron2.status).toBe(200);
      expect(receivedPushes.length).toBe(countAfterFirst);
    } finally {
      env.vapidPublicKey = prevPub;
      env.vapidPrivateKey = prevPriv;
      env.cronSecret = prevCron;
      if (prevTlsReject === undefined) {
        delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
      } else {
        process.env.NODE_TLS_REJECT_UNAUTHORIZED = prevTlsReject;
      }
      pushServer.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 20000);

  it('registers native FCM device token, sends high-priority FCM HTTP v1 payload, and serves APK download route', async () => {
    const fcmPayloads: { path: string; auth: string | undefined; body: unknown }[] = [];
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const httpModule = await import('node:http');
    const mockServer = httpModule.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (req.url === '/token') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ access_token: 'mock-fcm-access-token', expires_in: 3600 }));
          return;
        }
        fcmPayloads.push({
          path: req.url || '',
          auth: req.headers.authorization,
          body: JSON.parse(raw),
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ name: 'projects/vt/messages/1' }));
      });
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = (mockServer.address() as net.AddressInfo).port;
    const baseMock = `http://127.0.0.1:${mockPort}`;

    const prevFcm = env.firebaseServiceAccountJson;
    resetFcmTokenCacheForTest();
    env.firebaseServiceAccountJson = JSON.stringify({
      project_id: 'vitaltrack-test-proj',
      client_email: 'fcm@vitaltrack-test.iam.gserviceaccount.com',
      private_key: privatePem,
      token_uri: `${baseMock}/token`,
    });

    try {
      const regRes = await agentA.post('/api/notifications/fcm/register').send({
        token: 'fcm-device-token-sample-1234567890',
        platform: 'android',
        deviceName: 'Pixel-Test',
      });
      expect(regRes.status).toBe(201);

      const statusRes = await agentA.get('/api/notifications/status');
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.fcmConfigured).toBe(true);
      expect(statusRes.body.fcmDeviceCount).toBe(1);

      const meRes = await agentA.get('/api/auth/me');
      const fcmSend = await sendFcmToUser(
        meRes.body.user.id,
        {
          title: 'Meal Reminder',
          body: "Meal Reminder: It's time for your Noon Meal.",
          url: '/meal',
        },
        baseMock,
      );
      expect(fcmSend.sent).toBe(1);
      expect(fcmPayloads).toHaveLength(1);
      expect(fcmPayloads[0].path).toBe('/v1/projects/vitaltrack-test-proj/messages:send');
      expect(fcmPayloads[0].auth).toBe('Bearer mock-fcm-access-token');
      expect((fcmPayloads[0].body as { message: { android: { priority: string } } }).message.android.priority).toBe('high');

      // Verify Android APK download endpoint
      const apkInfo = await request(app).get('/api/downloads/android-apk/info');
      expect(apkInfo.status).toBe(200);
      expect(apkInfo.body.available).toBe(true);

      // Verify cron rejects invalid secret with 401
      const prevCronSecret = env.cronSecret;
      env.cronSecret = 'strict-cron-secret-123';
      try {
        const badCron = await request(app)
          .post('/api/cron/dispatch-notifications')
          .set('x-cron-secret', 'wrong-secret');
        expect(badCron.status).toBe(401);
      } finally {
        env.cronSecret = prevCronSecret;
      }
    } finally {
      env.firebaseServiceAccountJson = prevFcm;
      resetFcmTokenCacheForTest();
      mockServer.close();
    }
  }, 20000);
});
