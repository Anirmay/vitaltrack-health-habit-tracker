import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';
import {
  clearSessionCookie,
  requireAuth,
  setSessionCookie,
} from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import {
  getUserProfileById,
  loginUser,
  registerUser,
  upsertGoogleUser,
} from '../services/authService.js';
import {
  generateOpaqueToken,
  hashPassword,
  sha256,
  verifyPassword,
} from '../utils/crypto.js';
import { isSmtpConfigured, sendPasswordResetEmail } from '../utils/email.js';

export const authRouter = Router();

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80),
  email: z.string().trim().email('Please enter a valid email address').max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  timezone: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
});

const resetPasswordSchema = z.object({
  token: z.string().min(10, 'Invalid reset token'),
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80),
  email: z.string().trim().email('Please enter a valid email address').max(254),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

authRouter.get('/providers', (_req, res) => {
  res.json({
    google: Boolean(env.googleClientId && env.googleClientSecret),
    smtp: isSmtpConfigured(),
  });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

authRouter.post('/register', authRateLimiter, async (req, res, next) => {
  try {
    const parsed = registerSchema.parse(req.body);
    const { user, sessionToken } = await registerUser({
      ...parsed,
      userAgent: req.get('user-agent'),
    });
    setSessionCookie(res, sessionToken);
    const isNative = req.get('x-client-platform') === 'native';
    res.status(201).json(isNative ? { user, sessionToken } : { user });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authRateLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const { user, sessionToken } = await loginUser({
      ...parsed,
      userAgent: req.get('user-agent'),
    });
    setSessionCookie(res, sessionToken);
    const isNative = req.get('x-client-platform') === 'native';
    res.json(isNative ? { user, sessionToken } : { user });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    const authHeader = req.get('authorization');
    const bearerToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : undefined;
    const rawToken = req.cookies?.vitaltrack_session || bearerToken;
    if (rawToken && typeof rawToken === 'string') {
      await query('DELETE FROM sessions WHERE token_hash = $1', [sha256(rawToken)]);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', authRateLimiter, async (req, res, next) => {
  try {
    const { email } = forgotPasswordSchema.parse(req.body);
    const normalizedEmail = email.toLowerCase();

    const userRes = await query<{ id: string; full_name: string }>(
      'SELECT id, full_name FROM users WHERE email = $1',
      [normalizedEmail],
    );

    if (userRes.rowCount && userRes.rowCount > 0) {
      const user = userRes.rows[0];
      const rawToken = generateOpaqueToken(32);
      const tokenHash = sha256(rawToken);

      await query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
        [user.id, tokenHash],
      );

      const baseUrl = env.appUrl.replace(/\/$/, '');
      const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
      await sendPasswordResetEmail(normalizedEmail, user.full_name, resetUrl);
    }

    res.json({
      message: 'If an account with that email exists, password reset instructions have been sent.',
      smtpConfigured: isSmtpConfigured(),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', authRateLimiter, async (req, res, next) => {
  try {
    const { token, newPassword } = resetPasswordSchema.parse(req.body);
    const tokenHash = sha256(token);

    await withTransaction(async (client) => {
      const tokenRes = await client.query<{ id: string; user_id: string }>(
        `SELECT id, user_id
         FROM password_reset_tokens
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()`,
        [tokenHash],
      );

      if (tokenRes.rowCount === 0) {
        throw new AppError('This password reset link is invalid or has expired.', 400, 'INVALID_RESET_TOKEN');
      }

      const row = tokenRes.rows[0];
      const newHash = await hashPassword(newPassword);

      await client.query(
        'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
        [newHash, row.user_id],
      );
      await client.query(
        'UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1',
        [row.id],
      );
      await client.query('DELETE FROM sessions WHERE user_id = $1', [row.user_id]);
    });

    clearSessionCookie(res);
    res.json({ message: 'Password updated successfully. Please log in with your new password.' });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const userId = req.user!.id;

    const userRes = await query<{ password_hash: string | null }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [userId],
    );
    const currentHash = userRes.rows[0]?.password_hash;

    if (currentHash) {
      if (!currentPassword) {
        throw new AppError('Current password is required.', 400, 'CURRENT_PASSWORD_REQUIRED');
      }
      const ok = await verifyPassword(currentPassword, currentHash);
      if (!ok) {
        throw new AppError('Current password is incorrect.', 400, 'INVALID_CURRENT_PASSWORD');
      }
    }

    const newHash = await hashPassword(newPassword);
    await withTransaction(async (client) => {
      await client.query(
        'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
        [newHash, userId],
      );
      // Invalidate all other sessions except current
      await client.query(
        'DELETE FROM sessions WHERE user_id = $1 AND id <> $2',
        [userId, req.sessionId!],
      );
    });

    res.json({ message: 'Password changed successfully.' });
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/profile', requireAuth, async (req, res, next) => {
  try {
    const parsed = updateProfileSchema.parse(req.body);
    const userId = req.user!.id;
    const normalizedEmail = parsed.email.toLowerCase();

    const conflict = await query(
      'SELECT id FROM users WHERE email = $1 AND id <> $2',
      [normalizedEmail, userId],
    );
    if (conflict.rowCount && conflict.rowCount > 0) {
      throw new AppError('Another account is already using this email.', 409, 'EMAIL_EXISTS');
    }

    await query(
      `UPDATE users
       SET full_name = $1,
           email = $2,
           avatar_color = COALESCE($3, avatar_color),
           updated_at = NOW()
       WHERE id = $4`,
      [parsed.fullName, normalizedEmail, parsed.avatarColor || null, userId],
    );

    const user = await getUserProfileById(userId);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

authRouter.delete('/account', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const body = z
      .object({
        password: z.string().optional(),
        confirmationText: z.string().optional(),
      })
      .parse(req.body || {});

    const userRes = await query<{ password_hash: string | null }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [userId],
    );
    const hash = userRes.rows[0]?.password_hash;

    if (hash) {
      if (!body.password || !(await verifyPassword(body.password, hash))) {
        throw new AppError('Incorrect password.', 400, 'INVALID_PASSWORD');
      }
    } else if (body.confirmationText !== 'DELETE') {
      throw new AppError('Please type DELETE to confirm account deletion.', 400, 'CONFIRMATION_REQUIRED');
    }

    await query('DELETE FROM users WHERE id = $1', [userId]);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Google OAuth 2.0 Authorization Code flow (enabled when GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET are set)
authRouter.get('/google/start', (req, res, next) => {
  try {
    if (!env.googleClientId || !env.googleClientSecret) {
      throw new AppError('Google Sign-In is not configured on this server.', 501, 'GOOGLE_NOT_CONFIGURED');
    }
    const state = generateOpaqueToken(24);
    res.cookie('vitaltrack_oauth_state', state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.isProduction,
      maxAge: 10 * 60 * 1000,
      path: '/',
    });

    const tz = typeof req.query.tz === 'string' ? req.query.tz : 'UTC';
    res.cookie('vitaltrack_oauth_tz', tz, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.isProduction,
      maxAge: 10 * 60 * 1000,
      path: '/',
    });

    const redirectUri = `${env.appUrl.replace(/\/$/, '')}/api/auth/google/callback`;
    const params = new URLSearchParams({
      client_id: env.googleClientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      access_type: 'online',
      prompt: 'select_account',
    });

    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  } catch (err) {
    next(err);
  }
});

authRouter.get('/google/callback', async (req, res) => {
  try {
    if (!env.googleClientId || !env.googleClientSecret) {
      return res.redirect('/login?error=google_not_configured');
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const cookieState = req.cookies?.vitaltrack_oauth_state;
    const tz = req.cookies?.vitaltrack_oauth_tz || 'UTC';

    res.clearCookie('vitaltrack_oauth_state', { path: '/' });
    res.clearCookie('vitaltrack_oauth_tz', { path: '/' });

    if (!code || !state || state !== cookieState) {
      return res.redirect('/login?error=google_state_mismatch');
    }

    const redirectUri = `${env.appUrl.replace(/\/$/, '')}/api/auth/google/callback`;
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.googleClientId,
        client_secret: env.googleClientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenResp.ok) {
      return res.redirect('/login?error=google_token_failed');
    }

    const tokenJson = (await tokenResp.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return res.redirect('/login?error=google_token_missing');
    }

    const profileResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!profileResp.ok) {
      return res.redirect('/login?error=google_profile_failed');
    }

    const profile = (await profileResp.json()) as {
      sub?: string;
      email?: string;
      name?: string;
    };
    if (!profile.sub || !profile.email) {
      return res.redirect('/login?error=google_email_missing');
    }

    const { sessionToken } = await upsertGoogleUser({
      googleId: profile.sub,
      email: profile.email,
      fullName: profile.name || profile.email.split('@')[0],
      timezone: tz,
      userAgent: req.get('user-agent'),
    });

    setSessionCookie(res, sessionToken);
    return res.redirect('/');
  } catch (err) {
    console.error('[google-oauth] Error:', err);
    return res.redirect('/login?error=google_auth_error');
  }
});
