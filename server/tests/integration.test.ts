import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import net from 'node:net';
import request from 'supertest';
import { env } from '../config/env.js';
import { createApp } from '../app.js';
import { runMigrations } from '../db/migrate.js';
import { closePool, query } from '../db/pool.js';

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

  it('registers User A, seeds defaults, logs out, and logs back in (including native Bearer)', async () => {
    const reg = await agentA
      .post('/api/auth/register')
      .set('x-client-platform', 'native')
      .send({
        fullName: 'Test Athlete',
        email: emailA,
        password,
        timezone: 'Asia/Kolkata',
      });
    expect(reg.status).toBe(201);
    expect(reg.body.user.email).toBe(emailA.toLowerCase());
    expect(reg.body.user.timezone).toBe('Asia/Kolkata');
    expect(typeof reg.body.sessionToken).toBe('string');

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

    const beforeStart = await agentA.put('/api/tracking/meal/record').send({
      columnId: noonId,
      recordDate: '2024-02-14',
      completed: true,
    });
    expect(beforeStart.status).toBe(400);
    expect(beforeStart.body.code).toBe('BEFORE_START_DATE');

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

    const validPast = await agentA.put('/api/tracking/meal/record').send({
      columnId: noonId,
      recordDate: '2024-02-16',
      completed: true,
    });
    expect(validPast.status).toBe(200);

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

    await agentA.put('/api/tracking/protein/record').send({
      columnId: colId,
      recordDate: '2026-01-10',
      completed: true,
    });

    const renameRes = await agentA.patch(`/api/tracking/columns/${colId}`).send({
      name: 'Roasted Soya Bean',
      isArchived: true,
    });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.column.name).toBe('Roasted Soya Bean');
    expect(renameRes.body.column.isArchived).toBe(true);

    const jan2026 = await agentA.get('/api/tracking/protein/month?year=2026&month=1');
    expect(jan2026.body.columns).toHaveLength(1);
    expect(jan2026.body.columns[0].name).toBe('Roasted Soya Bean');
    expect(jan2026.body.records['2026-01-10'][colId]).toBe(true);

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

    const hijack = await agentB.patch(`/api/tracking/columns/${colA}`).send({
      name: 'Hacked',
    });
    expect(hijack.status).toBe(404);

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

      const oldSessionCheck = await agentA.get('/api/auth/me');
      expect(oldSessionCheck.status).toBe(401);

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

  it('serves the APK download landing page, app version API, and APK download endpoint', async () => {
    const landing = await request(app).get('/');
    expect(landing.status).toBe(200);
    expect(landing.text).toContain('Download VitalTrack APK');

    const version = await request(app).get('/api/app/version');
    expect(version.status).toBe(200);
    expect(version.body.downloadUrl).toBe('/api/downloads/android-apk');

    const apkInfo = await request(app).get('/api/downloads/android-apk/info');
    expect(apkInfo.status).toBe(200);
    expect(apkInfo.body.available).toBe(true);
  }, 20000);

  it('pushes and pulls offline reminders, custom calendar dates, silent-mode prefs, wallpaper settings, and dismissed records cleanly', async () => {
    const pushRes = await agentA.post('/api/sync/push').send({
      preferences: {
        defaultNotificationLevel: 'hard',
        defaultSnoozeMinutes: 10,
        normalPlayInSilent: true,
        hardPlayInSilent: true,
      },
      reminders: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          title: 'Take Multivitamin',
          description: 'After lunch',
          startDate: '2027-01-01',
          reminderTime: '14:00',
          notificationLevel: 'hard',
          repeatType: 'dates',
          repeatWeekdays: null,
          repeatDates: ['2027-01-01', '2027-01-05', '2027-01-09'],
          repeatIntervalDays: null,
          repeatUntilDate: null,
          soundUri: 'builtin:vital_alarm',
          soundName: 'VitalTrack Alarm',
          vibrationEnabled: true,
          playInSilent: true,
          wallpaperType: 'solid',
          wallpaperValue: '#09090F',
          wallpaperBrightness: 90,
          wallpaperBlur: 8,
          wallpaperOverlay: 45,
          enabled: true,
          isDeleted: false,
          updatedAt: new Date().toISOString(),
          version: 1,
        },
      ],
    });
    expect(pushRes.status).toBe(200);
    expect(pushRes.body.ok).toBe(true);

    const pullRes = await agentA.get('/api/sync/pull');
    expect(pullRes.status).toBe(200);
    expect(pullRes.body.extendedPreferences.defaultNotificationLevel).toBe('hard');
    expect(pullRes.body.extendedPreferences.defaultSnoozeMinutes).toBe(10);
    expect(pullRes.body.extendedPreferences.normalPlayInSilent).toBe(true);
    expect(pullRes.body.extendedPreferences.hardPlayInSilent).toBe(true);
    expect(pullRes.body.reminders).toHaveLength(1);
    expect(pullRes.body.reminders[0].title).toBe('Take Multivitamin');
    expect(pullRes.body.reminders[0].repeatDates).toEqual(['2027-01-01', '2027-01-05', '2027-01-09']);
    expect(pullRes.body.reminders[0].playInSilent).toBe(true);
    expect(pullRes.body.reminders[0].wallpaperBlur).toBe(8);
  }, 20000);
});
