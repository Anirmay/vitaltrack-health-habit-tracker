import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';
import { sha256 } from '../utils/crypto.js';
import { AppError } from './errorHandler.js';

export const SESSION_COOKIE_NAME = 'vitaltrack_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  email: string;
  avatarColor: string;
  hasPassword: boolean;
  timezone: string;
  timeFormat: '12h' | '24h';
  dateFormat: string;
  theme: 'dark' | 'light' | 'system';
  defaultView: 'table' | 'calendar';
  notificationsEnabled: boolean;
  showStrikethrough: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      sessionId?: string;
    }
  }
}

export function setSessionCookie(res: Response, rawToken: string): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    path: '/',
  });
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.get('authorization');
    const bearerToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : undefined;
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] || bearerToken;
    if (!rawToken || typeof rawToken !== 'string') {
      throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
    }

    const tokenHash = sha256(rawToken);
    const result = await query<{
      session_id: string;
      expires_at: Date;
      id: string;
      full_name: string;
      email: string;
      avatar_color: string;
      has_password: boolean;
      timezone: string;
      time_format: '12h' | '24h';
      date_format: string;
      theme: 'dark' | 'light' | 'system';
      default_view: 'table' | 'calendar';
      notifications_enabled: boolean;
      show_strikethrough: boolean;
    }>(
      `SELECT
         s.id AS session_id,
         s.expires_at,
         u.id,
         u.full_name,
         u.email,
         u.avatar_color,
         (u.password_hash IS NOT NULL) AS has_password,
         p.timezone,
         p.time_format,
         p.date_format,
         p.theme,
         p.default_view,
         p.notifications_enabled,
         p.show_strikethrough
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN user_preferences p ON p.user_id = u.id
       WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
      [tokenHash],
    );

    if (result.rowCount === 0) {
      clearSessionCookie(res);
      throw new AppError('Session expired or invalid. Please log in again.', 401, 'UNAUTHORIZED');
    }

    const row = result.rows[0];
    req.sessionId = row.session_id;
    req.user = {
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      avatarColor: row.avatar_color,
      hasPassword: row.has_password,
      timezone: row.timezone,
      timeFormat: row.time_format,
      dateFormat: row.date_format,
      theme: row.theme,
      defaultView: row.default_view,
      notificationsEnabled: row.notifications_enabled,
      showStrikethrough: row.show_strikethrough,
    };

    // Sliding session renewal when less than 15 days remain
    const remainingMs = new Date(row.expires_at).getTime() - Date.now();
    if (remainingMs < SESSION_TTL_MS / 2) {
      await query(
        `UPDATE sessions SET expires_at = NOW() + INTERVAL '30 days' WHERE id = $1`,
        [row.session_id],
      );
      setSessionCookie(res, rawToken);
    }

    next();
  } catch (error) {
    next(error);
  }
}
