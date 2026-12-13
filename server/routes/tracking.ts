import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  type CategoryType,
  createColumn,
  deleteColumn,
  getMonthData,
  reorderColumns,
  setExerciseNoExercise,
  toggleDailyRecord,
  updateCategorySettings,
  updateColumn,
} from '../services/trackingService.js';

export const trackingRouter = Router();

trackingRouter.use(requireAuth);

const categoryParamSchema = z.enum(['meal', 'protein', 'exercise']);

function parseCategory(raw: string): CategoryType {
  const res = categoryParamSchema.safeParse(raw);
  if (!res.success) {
    throw new AppError('Invalid tracking category.', 400, 'INVALID_CATEGORY');
  }
  return res.data;
}

trackingRouter.get('/:category/month', async (req, res, next) => {
  try {
    const category = parseCategory(req.params.category);
    const now = new Date();
    const year = Number(req.query.year || now.getUTCFullYear());
    const month = Number(req.query.month || now.getUTCMonth() + 1);

    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new AppError('Invalid year.', 400, 'INVALID_YEAR');
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new AppError('Invalid month.', 400, 'INVALID_MONTH');
    }

    const data = await getMonthData(
      req.user!.id,
      category,
      year,
      month,
      req.user!.timezone,
    );
    res.json(data);
  } catch (err) {
    next(err);
  }
});

trackingRouter.patch('/:category/settings', async (req, res, next) => {
  try {
    const category = parseCategory(req.params.category);
    const body = z
      .object({
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        defaultView: z.enum(['table', 'calendar']).nullable().optional(),
        showStrikethrough: z.boolean().optional(),
      })
      .parse(req.body);

    const updated = await updateCategorySettings(req.user!.id, category, body);
    res.json({ settings: updated });
  } catch (err) {
    next(err);
  }
});

trackingRouter.put('/:category/record', async (req, res, next) => {
  try {
    const category = parseCategory(req.params.category);
    const body = z
      .object({
        columnId: z.string().uuid(),
        recordDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        completed: z.boolean(),
        dismissed: z.boolean().optional(),
      })
      .parse(req.body);

    await toggleDailyRecord(req.user!.id, category, req.user!.timezone, body);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

trackingRouter.put('/exercise/day-status', async (req, res, next) => {
  try {
    const body = z
      .object({
        recordDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        noExercise: z.boolean(),
      })
      .parse(req.body);

    await setExerciseNoExercise(req.user!.id, req.user!.timezone, body);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

trackingRouter.post('/:category/columns', async (req, res, next) => {
  try {
    const category = parseCategory(req.params.category);
    const body = z
      .object({
        name: z.string().trim().min(1, 'Column name is required').max(48),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        reminderTime: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .nullable()
          .optional(),
        notificationEnabled: z.boolean().optional(),
        notificationLevel: z.enum(['normal', 'hard']).optional(),
        soundUri: z.string().max(500).nullable().optional(),
        soundName: z.string().max(120).nullable().optional(),
        playInSilent: z.boolean().nullable().optional(),
        vibrationEnabled: z.boolean().nullable().optional(),
        ringingDurationSec: z.number().int().min(5).max(600).nullable().optional(),
        snoozeMinutes: z.number().int().min(1).max(120).nullable().optional(),
        wallpaperType: z.enum(['gradient', 'solid', 'image']).nullable().optional(),
        wallpaperValue: z.string().max(1000).nullable().optional(),
        wallpaperBrightness: z.number().int().min(10).max(180).nullable().optional(),
        wallpaperBlur: z.number().int().min(0).max(50).nullable().optional(),
        wallpaperOverlay: z.number().int().min(0).max(90).nullable().optional(),
      })
      .parse(req.body);

    const column = await createColumn(req.user!.id, category, body);
    res.status(201).json({ column });
  } catch (err) {
    next(err);
  }
});

trackingRouter.patch('/columns/:columnId', async (req, res, next) => {
  try {
    const columnId = z.string().uuid().parse(req.params.columnId);
    const body = z
      .object({
        name: z.string().trim().min(1).max(48).optional(),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        reminderTime: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .nullable()
          .optional(),
        notificationEnabled: z.boolean().optional(),
        notificationLevel: z.enum(['normal', 'hard']).optional(),
        soundUri: z.string().max(500).nullable().optional(),
        soundName: z.string().max(120).nullable().optional(),
        playInSilent: z.boolean().nullable().optional(),
        vibrationEnabled: z.boolean().nullable().optional(),
        ringingDurationSec: z.number().int().min(5).max(600).nullable().optional(),
        snoozeMinutes: z.number().int().min(1).max(120).nullable().optional(),
        wallpaperType: z.enum(['gradient', 'solid', 'image']).nullable().optional(),
        wallpaperValue: z.string().max(1000).nullable().optional(),
        wallpaperBrightness: z.number().int().min(10).max(180).nullable().optional(),
        wallpaperBlur: z.number().int().min(0).max(50).nullable().optional(),
        wallpaperOverlay: z.number().int().min(0).max(90).nullable().optional(),
        displayOrder: z.number().int().min(0).optional(),
        isArchived: z.boolean().optional(),
      })
      .parse(req.body);

    const column = await updateColumn(req.user!.id, columnId, body);
    res.json({ column });
  } catch (err) {
    next(err);
  }
});

trackingRouter.put('/:category/columns/reorder', async (req, res, next) => {
  try {
    const category = parseCategory(req.params.category);
    const body = z
      .object({
        columnIds: z.array(z.string().uuid()).min(1),
      })
      .parse(req.body);

    await reorderColumns(req.user!.id, category, body.columnIds);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

trackingRouter.delete('/columns/:columnId', async (req, res, next) => {
  try {
    const columnId = z.string().uuid().parse(req.params.columnId);
    await deleteColumn(req.user!.id, columnId);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
