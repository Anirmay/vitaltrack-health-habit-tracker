import type pg from 'pg';
import { query, withTransaction } from '../db/pool.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../middleware/auth.js';
import {
  generateOpaqueToken,
  hashPassword,
  sha256,
  verifyPassword,
} from '../utils/crypto.js';
import { normalizeTimezone } from '../utils/date.js';

export async function provisionUserDefaults(
  client: pg.PoolClient,
  userId: string,
  timezone: string,
): Promise<void> {
  const safeTz = normalizeTimezone(timezone);

  await client.query(
    `INSERT INTO user_preferences (user_id, timezone)
     VALUES ($1, $2)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId, safeTz],
  );

  for (const category of ['meal', 'protein', 'exercise'] as const) {
    await client.query(
      `INSERT INTO category_settings (user_id, category, show_strikethrough)
       VALUES ($1, $2, TRUE)
       ON CONFLICT (user_id, category) DO NOTHING`,
      [userId, category],
    );
  }

  const existingCols = await client.query(
    'SELECT COUNT(*)::int AS cnt FROM tracking_columns WHERE user_id = $1',
    [userId],
  );

  if (existingCols.rows[0].cnt === 0) {
    const defaults = [
      { category: 'meal', name: 'Noon Meal', color: '#10b981', order: 0 },
      { category: 'meal', name: 'Night Meal', color: '#3b82f6', order: 1 },
      { category: 'exercise', name: 'Upper Body', color: '#8b5cf6', order: 0 },
      { category: 'exercise', name: 'Leg', color: '#06b6d4', order: 1 },
      { category: 'exercise', name: 'Belly', color: '#f59e0b', order: 2 },
    ];

    for (const col of defaults) {
      await client.query(
        `INSERT INTO tracking_columns (user_id, category, name, color, display_order, is_default)
         VALUES ($1, $2, $3, $4, $5, TRUE)`,
        [userId, col.category, col.name, col.color, col.order],
      );
    }
  }
}

export async function getUserProfileById(userId: string): Promise<AuthenticatedUser> {
  const result = await query<{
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
       u.id, u.full_name, u.email, u.avatar_color,
       (u.password_hash IS NOT NULL) AS has_password,
       p.timezone, p.time_format, p.date_format, p.theme,
       p.default_view, p.notifications_enabled, p.show_strikethrough
     FROM users u
     JOIN user_preferences p ON p.user_id = u.id
     WHERE u.id = $1`,
    [userId],
  );

  if (result.rowCount === 0) {
    throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
  }

  const row = result.rows[0];
  return {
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
}

export async function createSession(
  userId: string,
  userAgent?: string,
): Promise<string> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256(rawToken);
  await query(
    `INSERT INTO sessions (user_id, token_hash, user_agent, expires_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '30 days')`,
    [userId, tokenHash, userAgent || null],
  );
  return rawToken;
}

export async function registerUser(input: {
  fullName: string;
  email: string;
  password: string;
  timezone?: string;
  userAgent?: string;
}): Promise<{ user: AuthenticatedUser; sessionToken: string }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
  if (existing.rowCount && existing.rowCount > 0) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
  }

  const passwordHash = await hashPassword(input.password);
  const avatarColors = ['#8b5cf6', '#3b82f6', '#10b981', '#06b6d4', '#ec4899', '#f59e0b'];
  const avatarColor = avatarColors[Math.floor(Math.random() * avatarColors.length)];

  const userId = await withTransaction(async (client) => {
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO users (full_name, email, password_hash, avatar_color)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [input.fullName.trim(), normalizedEmail, passwordHash, avatarColor],
    );
    const id = inserted.rows[0].id;
    await provisionUserDefaults(client, id, input.timezone || 'UTC');
    return id;
  });

  const sessionToken = await createSession(userId, input.userAgent);
  const user = await getUserProfileById(userId);
  return { user, sessionToken };
}

export async function loginUser(input: {
  email: string;
  password: string;
  userAgent?: string;
}): Promise<{ user: AuthenticatedUser; sessionToken: string }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const result = await query<{ id: string; password_hash: string | null }>(
    'SELECT id, password_hash FROM users WHERE email = $1',
    [normalizedEmail],
  );

  if (result.rowCount === 0 || !result.rows[0].password_hash) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const valid = await verifyPassword(input.password, result.rows[0].password_hash);
  if (!valid) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const sessionToken = await createSession(result.rows[0].id, input.userAgent);
  const user = await getUserProfileById(result.rows[0].id);
  return { user, sessionToken };
}

export async function upsertGoogleUser(input: {
  googleId: string;
  email: string;
  fullName: string;
  timezone?: string;
  userAgent?: string;
}): Promise<{ user: AuthenticatedUser; sessionToken: string }> {
  const normalizedEmail = input.email.trim().toLowerCase();

  const userId = await withTransaction(async (client) => {
    const byGoogle = await client.query<{ id: string }>(
      'SELECT id FROM users WHERE google_id = $1',
      [input.googleId],
    );
    if (byGoogle.rowCount && byGoogle.rowCount > 0) {
      return byGoogle.rows[0].id;
    }

    const byEmail = await client.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [normalizedEmail],
    );
    if (byEmail.rowCount && byEmail.rowCount > 0) {
      await client.query(
        'UPDATE users SET google_id = $1, updated_at = NOW() WHERE id = $2',
        [input.googleId, byEmail.rows[0].id],
      );
      return byEmail.rows[0].id;
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO users (full_name, email, google_id)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [input.fullName.trim() || normalizedEmail.split('@')[0], normalizedEmail, input.googleId],
    );
    const id = inserted.rows[0].id;
    await provisionUserDefaults(client, id, input.timezone || 'UTC');
    return id;
  });

  const sessionToken = await createSession(userId, input.userAgent);
  const user = await getUserProfileById(userId);
  return { user, sessionToken };
}
