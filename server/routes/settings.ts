import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { getUserProfileById } from '../services/authService.js';
import { isValidTimezone } from '../utils/date.js';

export const settingsRouter = Router();

settingsRouter.use(requireAuth);

const updatePreferencesSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']).optional(),
  timezone: z.string().optional(),
  timeFormat: z.enum(['12h', '24h']).optional(),
  dateFormat: z.enum(['DD MMM YYYY', 'YYYY-MM-DD', 'MM/DD/YYYY']).optional(),
  defaultView: z.enum(['table', 'calendar']).optional(),
  notificationsEnabled: z.boolean().optional(),
  showStrikethrough: z.boolean().optional(),
});

settingsRouter.get('/', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const user = await getUserProfileById(userId);

    const catRes = await query<{
      category: 'meal' | 'protein' | 'exercise';
      start_date: string | null;
      default_view: 'table' | 'calendar' | null;
      show_strikethrough: boolean;
    }>(
      `SELECT category, start_date, default_view, show_strikethrough
       FROM category_settings
       WHERE user_id = $1
       ORDER BY category`,
      [userId],
    );

    const colRes = await query<{
      id: string;
      category: 'meal' | 'protein' | 'exercise';
      name: string;
      color: string;
      display_order: number;
      reminder_time: string | null;
      notification_enabled: boolean;
      is_default: boolean;
      is_archived: boolean;
    }>(
      `SELECT id, category, name, color, display_order, reminder_time, notification_enabled, is_default, is_archived
       FROM tracking_columns
       WHERE user_id = $1
       ORDER BY category, is_archived ASC, display_order ASC, created_at ASC`,
      [userId],
    );

    res.json({
      user,
      categories: catRes.rows.map((r) => ({
        category: r.category,
        startDate: r.start_date,
        defaultView: r.default_view,
        showStrikethrough: r.show_strikethrough,
      })),
      columns: colRes.rows.map((c) => ({
        id: c.id,
        category: c.category,
        name: c.name,
        color: c.color,
        displayOrder: c.display_order,
        reminderTime: c.reminder_time,
        notificationEnabled: c.notification_enabled,
        isDefault: c.is_default,
        isArchived: c.is_archived,
      })),
    });
  } catch (err) {
    next(err);
  }
});

settingsRouter.patch('/', async (req, res, next) => {
  try {
    const parsed = updatePreferencesSchema.parse(req.body);
    if (parsed.timezone && !isValidTimezone(parsed.timezone)) {
      throw new AppError('Invalid IANA timezone identifier.', 400, 'INVALID_TIMEZONE');
    }

    const userId = req.user!.id;
    await query(
      `UPDATE user_preferences
       SET theme = COALESCE($1, theme),
           timezone = COALESCE($2, timezone),
           time_format = COALESCE($3, time_format),
           date_format = COALESCE($4, date_format),
           default_view = COALESCE($5, default_view),
           notifications_enabled = COALESCE($6, notifications_enabled),
           show_strikethrough = COALESCE($7, show_strikethrough),
           updated_at = NOW()
       WHERE user_id = $8`,
      [
        parsed.theme ?? null,
        parsed.timezone ?? null,
        parsed.timeFormat ?? null,
        parsed.dateFormat ?? null,
        parsed.defaultView ?? null,
        parsed.notificationsEnabled ?? null,
        parsed.showStrikethrough ?? null,
        userId,
      ],
    );

    const user = await getUserProfileById(userId);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

settingsRouter.get('/export', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const format = req.query.format === 'csv' ? 'csv' : 'json';

    const user = await getUserProfileById(userId);
    const categories = (
      await query(
        'SELECT category, start_date, default_view, show_strikethrough FROM category_settings WHERE user_id = $1',
        [userId],
      )
    ).rows;
    const columns = (
      await query(
        'SELECT id, category, name, color, display_order, reminder_time, notification_enabled, is_archived FROM tracking_columns WHERE user_id = $1 ORDER BY category, display_order',
        [userId],
      )
    ).rows;
    const records = (
      await query<{
        category: string;
        record_date: string;
        column_id: string;
        column_name: string;
        completed: boolean;
        completed_at: string | null;
      }>(
        `SELECT dr.category, dr.record_date, dr.column_id, tc.name AS column_name, dr.completed, dr.completed_at
         FROM daily_records dr
         JOIN tracking_columns tc ON tc.id = dr.column_id
         WHERE dr.user_id = $1
         ORDER BY dr.record_date ASC, dr.category ASC, tc.display_order ASC`,
        [userId],
      )
    ).rows;
    const dayStatuses = (
      await query(
        'SELECT category, record_date, no_exercise FROM daily_day_statuses WHERE user_id = $1 ORDER BY record_date ASC',
        [userId],
      )
    ).rows;

    if (format === 'csv') {
      const escapeCsv = (v: unknown) => {
        const str = String(v ?? '');
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      };
      const lines = ['category,record_date,column_name,completed,completed_at'];
      for (const r of records) {
        lines.push(
          [
            escapeCsv(r.category),
            escapeCsv(r.record_date),
            escapeCsv(r.column_name),
            escapeCsv(r.completed),
            escapeCsv(r.completed_at || ''),
          ].join(','),
        );
      }
      for (const s of dayStatuses) {
        if (s.no_exercise) {
          lines.push(
            [
              escapeCsv(s.category),
              escapeCsv(s.record_date),
              escapeCsv('No Exercise'),
              escapeCsv('true'),
              escapeCsv(''),
            ].join(','),
          );
        }
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="vitaltrack-export.csv"');
      res.send(lines.join('\n'));
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="vitaltrack-export.json"');
    res.send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          user: {
            fullName: user.fullName,
            email: user.email,
            timezone: user.timezone,
          },
          categories,
          columns,
          records,
          dayStatuses,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    next(err);
  }
});
