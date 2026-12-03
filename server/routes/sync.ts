import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  pullFullUserSnapshot,
  pushAndMergeUserSnapshot,
  type SyncPushPayload,
} from '../services/syncService.js';

export const syncRouter = Router();

syncRouter.use(requireAuth);

syncRouter.get('/pull', async (req, res, next) => {
  try {
    const snapshot = await pullFullUserSnapshot(req.user!.id);
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

syncRouter.post('/push', async (req, res, next) => {
  try {
    const payload = (req.body || {}) as SyncPushPayload;
    const result = await pushAndMergeUserSnapshot(req.user!.id, payload);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
