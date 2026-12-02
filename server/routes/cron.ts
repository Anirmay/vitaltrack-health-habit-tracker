import crypto from 'node:crypto';
import { Router } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { dispatchDueNotifications } from '../services/notificationService.js';

export const cronRouter = Router();

function safeSecretEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

cronRouter.post('/dispatch-notifications', async (req, res, next) => {
  try {
    const headerSecret =
      req.get('x-cron-secret') ||
      req.get('authorization')?.replace(/^Bearer\s+/i, '') ||
      '';
    if (!env.cronSecret || !headerSecret || !safeSecretEqual(headerSecret, env.cronSecret)) {
      throw new AppError('Invalid or missing cron secret.', 401, 'UNAUTHORIZED_CRON');
    }

    const rawWindow = Number(req.query.window || 5);
    const windowMinutes = Number.isFinite(rawWindow)
      ? Math.max(1, Math.min(20, Math.floor(rawWindow)))
      : 5;

    const summary = await dispatchDueNotifications(windowMinutes);
    res.json({ ok: true, windowMinutes, ...summary });
  } catch (err) {
    next(err);
  }
});
