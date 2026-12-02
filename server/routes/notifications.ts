import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  isVapidConfigured,
  sendPushToUser,
} from '../services/notificationService.js';
import { isFcmConfigured, sendFcmToUser } from '../services/fcmService.js';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

notificationsRouter.get('/status', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const subRes = await query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM push_subscriptions WHERE user_id = $1',
      [userId],
    );
    const fcmRes = await query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM fcm_tokens WHERE user_id = $1',
      [userId],
    );

    const historyRes = await query<{
      id: string;
      local_date: string;
      sent_at: string;
      status: string;
      column_name: string;
      category: string;
    }>(
      `SELECT nd.id, nd.local_date, nd.sent_at, nd.status, tc.name AS column_name, tc.category
       FROM notification_deliveries nd
       JOIN tracking_columns tc ON tc.id = nd.column_id
       WHERE nd.user_id = $1
       ORDER BY nd.sent_at DESC
       LIMIT 15`,
      [userId],
    );

    res.json({
      vapidConfigured: isVapidConfigured(),
      vapidPublicKey: env.vapidPublicKey || null,
      subscriptionCount: subRes.rows[0].count,
      fcmConfigured: isFcmConfigured(),
      fcmDeviceCount: fcmRes.rows[0].count,
      globalEnabled: req.user!.notificationsEnabled,
      recentDeliveries: historyRes.rows.map((h) => ({
        id: h.id,
        localDate: h.local_date,
        sentAt: h.sent_at,
        status: h.status,
        columnName: h.column_name,
        category: h.category,
      })),
    });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/subscribe', async (req, res, next) => {
  try {
    const body = z
      .object({
        endpoint: z.string().url(),
        keys: z.object({
          p256dh: z.string().min(1),
          auth: z.string().min(1),
        }),
      })
      .parse(req.body);

    await query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (endpoint) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             p256dh = EXCLUDED.p256dh,
             auth = EXCLUDED.auth,
             user_agent = EXCLUDED.user_agent,
             updated_at = NOW()`,
      [
        req.user!.id,
        body.endpoint,
        body.keys.p256dh,
        body.keys.auth,
        req.get('user-agent') || null,
      ],
    );

    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.delete('/subscribe', async (req, res, next) => {
  try {
    const body = z
      .object({
        endpoint: z.string().url().optional(),
      })
      .parse(req.body || {});

    if (body.endpoint) {
      await query(
        'DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2',
        [req.user!.id, body.endpoint],
      );
    } else {
      await query('DELETE FROM push_subscriptions WHERE user_id = $1', [req.user!.id]);
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/fcm/register', async (req, res, next) => {
  try {
    const body = z
      .object({
        token: z.string().min(10).max(512),
        platform: z.enum(['android', 'ios']).optional(),
        deviceName: z.string().max(120).optional(),
      })
      .parse(req.body);

    await query(
      `INSERT INTO fcm_tokens (user_id, token, platform, device_name, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (token) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             platform = EXCLUDED.platform,
             device_name = EXCLUDED.device_name,
             updated_at = NOW()`,
      [req.user!.id, body.token, body.platform || 'android', body.deviceName || null],
    );

    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.delete('/fcm/register', async (req, res, next) => {
  try {
    const body = z.object({ token: z.string().optional() }).parse(req.body || {});
    if (body.token) {
      await query('DELETE FROM fcm_tokens WHERE user_id = $1 AND token = $2', [
        req.user!.id,
        body.token,
      ]);
    } else {
      await query('DELETE FROM fcm_tokens WHERE user_id = $1', [req.user!.id]);
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/test', async (req, res, next) => {
  try {
    const vapidReady = isVapidConfigured();
    const fcmReady = isFcmConfigured();
    if (!vapidReady && !fcmReady) {
      throw new AppError(
        'Neither Web Push VAPID keys nor Firebase Cloud Messaging are configured on the server.',
        501,
        'PUSH_NOT_CONFIGURED',
      );
    }

    const payload = {
      title: 'VitalTrack Test Reminder',
      body: 'Push notifications are active! You will receive reminders here at your scheduled times.',
      url: '/',
      tag: 'vitaltrack-test',
    };

    const [webRes, fcmRes] = await Promise.all([
      vapidReady ? sendPushToUser(req.user!.id, payload) : Promise.resolve({ sent: 0, failed: 0 }),
      fcmReady ? sendFcmToUser(req.user!.id, payload) : Promise.resolve({ sent: 0, failed: 0 }),
    ]);

    const totalSent = webRes.sent + fcmRes.sent;
    if (totalSent === 0) {
      throw new AppError(
        'No active push subscription or Android FCM token found for your account. Enable push notifications first.',
        400,
        'NO_SUBSCRIPTION',
      );
    }

    res.json({ ok: true, sent: totalSent, webSent: webRes.sent, fcmSent: fcmRes.sent });
  } catch (err) {
    next(err);
  }
});
