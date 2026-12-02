import { Router } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { dispatchDueNotifications } from '../services/notificationService.js';

export const cronRouter = Router();

cronRouter.post('/dispatch-notifications', async (req, res, next) => {
  try {
    const headerSecret = req.get('x-cron-secret') || req.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!env.cronSecret || headerSecret !== env.cronSecret) {
      throw new AppError('Invalid or missing cron secret.', 401, 'UNAUTHORIZED_CRON');
    }

    const summary = await dispatchDueNotifications(20);
    res.json({ ok: true, ...summary });
  } catch (err) {
    next(err);
  }
});
