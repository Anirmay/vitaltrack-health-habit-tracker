import webpush from 'web-push';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';
import { getLocalDateParts } from '../utils/date.js';
import { isFcmConfigured, sendFcmToUser } from './fcmService.js';
import type { CategoryType } from './trackingService.js';

let vapidInitialized = false;

export function isVapidConfigured(): boolean {
  return Boolean(env.vapidPublicKey && env.vapidPrivateKey);
}

export function ensureVapidConfigured(): boolean {
  if (!isVapidConfigured()) return false;
  if (!vapidInitialized) {
    webpush.setVapidDetails(env.vapidSubject, env.vapidPublicKey, env.vapidPrivateKey);
    vapidInitialized = true;
  }
  return true;
}

function formatReminderMessage(category: CategoryType, columnName: string): {
  title: string;
  body: string;
  url: string;
} {
  switch (category) {
    case 'meal':
      return {
        title: 'Meal Reminder',
        body: `Meal Reminder: It's time for your ${columnName}.`,
        url: '/meal',
      };
    case 'protein':
      return {
        title: 'Protein Reminder',
        body: `Protein Reminder: Don't forget to eat your ${columnName} today.`,
        url: '/protein',
      };
    case 'exercise':
      return {
        title: 'Exercise Reminder',
        body: `Exercise Reminder: It's time for your ${columnName} workout.`,
        url: '/exercise',
      };
  }
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export async function sendPushToUser(
  userId: string,
  payload: { title: string; body: string; url: string; tag?: string },
): Promise<{ sent: number; failed: number }> {
  if (!ensureVapidConfigured()) {
    return { sent: 0, failed: 0 };
  }

  const subsRes = await query<{
    id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }>(
    'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1',
    [userId],
  );

  let sent = 0;
  let failed = 0;

  for (const sub of subsRes.rows) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        JSON.stringify(payload),
      );
      sent++;
    } catch (err: unknown) {
      failed++;
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await query('DELETE FROM push_subscriptions WHERE id = $1', [sub.id]);
      } else {
        console.error('[push] Delivery failed:', err);
      }
    }
  }

  return { sent, failed };
}

export async function dispatchDueNotifications(windowMinutes = 20): Promise<{
  checked: number;
  sent: number;
  skippedCompleted: number;
}> {
  const vapidReady = ensureVapidConfigured();
  const fcmReady = isFcmConfigured();
  if (!vapidReady && !fcmReady) {
    return { checked: 0, sent: 0, skippedCompleted: 0 };
  }

  // Fetch candidate columns for users with global notifications enabled and at least 1 Web Push or FCM device
  const candidates = await query<{
    user_id: string;
    timezone: string;
    column_id: string;
    category: CategoryType;
    column_name: string;
    reminder_time: string;
    start_date: string | null;
  }>(
    `SELECT
       tc.user_id,
       up.timezone,
       tc.id AS column_id,
       tc.category,
       tc.name AS column_name,
       tc.reminder_time,
       cs.start_date
     FROM tracking_columns tc
     JOIN user_preferences up ON up.user_id = tc.user_id
     LEFT JOIN category_settings cs ON cs.user_id = tc.user_id AND cs.category = tc.category
     WHERE up.notifications_enabled = TRUE
       AND tc.notification_enabled = TRUE
       AND tc.is_archived = FALSE
       AND tc.reminder_time IS NOT NULL
       AND (
         EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = tc.user_id)
         OR EXISTS (SELECT 1 FROM fcm_tokens ft WHERE ft.user_id = tc.user_id)
       )`,
  );

  const now = new Date();
  let checked = 0;
  let sent = 0;
  let skippedCompleted = 0;

  for (const row of candidates.rows) {
    checked++;
    const local = getLocalDateParts(row.timezone, now);

    if (row.start_date && local.dateStr < row.start_date) {
      continue;
    }

    const nowMins = local.hour * 60 + local.minute;
    const targetMins = hhmmToMinutes(row.reminder_time);
    const diff = nowMins - targetMins;

    // Trigger if target time is within [now - windowMinutes, now]
    if (diff < 0 || diff > windowMinutes) {
      continue;
    }

    // Skip if already completed on user's local date
    const recRes = await query<{ completed: boolean }>(
      `SELECT completed
       FROM daily_records
       WHERE user_id = $1 AND column_id = $2 AND record_date = $3::date`,
      [row.user_id, row.column_id, local.dateStr],
    );
    if (recRes.rows[0]?.completed) {
      skippedCompleted++;
      continue;
    }

    // Skip if already sent today; allow up to 3 attempts if a prior delivery failed
    const deliveryInsert = await query<{ id: string }>(
      `INSERT INTO notification_deliveries (user_id, column_id, local_date, status, attempt_count)
       VALUES ($1, $2, $3::date, 'sent', 1)
       ON CONFLICT (user_id, column_id, local_date) DO UPDATE
         SET status = 'sent',
             attempt_count = notification_deliveries.attempt_count + 1,
             sent_at = NOW(),
             error_message = NULL
         WHERE notification_deliveries.status = 'failed'
           AND notification_deliveries.attempt_count < 3
       RETURNING id`,
      [row.user_id, row.column_id, local.dateStr],
    );
    if (deliveryInsert.rowCount === 0) {
      continue;
    }

    const msg = formatReminderMessage(row.category, row.column_name);
    const payload = {
      ...msg,
      tag: `vitaltrack-${row.column_id}-${local.dateStr}`,
    };

    try {
      const [webResult, fcmResult] = await Promise.all([
        vapidReady ? sendPushToUser(row.user_id, payload) : Promise.resolve({ sent: 0, failed: 0 }),
        fcmReady ? sendFcmToUser(row.user_id, payload) : Promise.resolve({ sent: 0, failed: 0 }),
      ]);

      if (webResult.sent + fcmResult.sent > 0) {
        sent++;
      } else {
        await query(
          `UPDATE notification_deliveries
           SET status = 'failed', error_message = 'No active Web Push or FCM endpoints succeeded'
           WHERE id = $1`,
          [deliveryInsert.rows[0].id],
        );
      }
    } catch (err) {
      await query(
        `UPDATE notification_deliveries
         SET status = 'failed', error_message = $2
         WHERE id = $1`,
        [deliveryInsert.rows[0].id, (err as Error).message.slice(0, 250)],
      );
    }
  }

  return { checked, sent, skippedCompleted };
}
