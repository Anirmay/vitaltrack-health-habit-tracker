import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

export function isSmtpConfigured(): boolean {
  return Boolean(
    env.resendApiKey || (env.smtpHost && env.smtpUser && env.smtpPass),
  );
}

export async function sendPasswordResetEmail(
  toEmail: string,
  fullName: string,
  resetUrl: string,
): Promise<{ sent: boolean; mode: 'resend' | 'smtp' | 'unconfigured' }> {
  const subject = 'Reset your VitalTrack password';
  const text = `Hi ${fullName},\n\nUse the link below to reset your VitalTrack password (valid for 1 hour):\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`;
  const html = `
    <div style="font-family: Inter, Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #0d111a; color: #f1f5f9; border-radius: 12px;">
      <h2 style="margin-top: 0; color: #a78bfa;">Reset your VitalTrack password</h2>
      <p>Hi ${fullName},</p>
      <p>Click the button below to choose a new password. This link expires in 1 hour.</p>
      <p style="margin: 24px 0;">
        <a href="${resetUrl}" style="display: inline-block; padding: 12px 20px; background: #7c3aed; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">
          Reset Password
        </a>
      </p>
      <p style="font-size: 13px; color: #94a3b8;">Or copy this link: ${resetUrl}</p>
      <p style="font-size: 12px; color: #64748b;">If you did not request a password reset, you can safely ignore this email.</p>
    </div>
  `;

  if (env.resendApiKey) {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.smtpFrom,
        to: [toEmail],
        subject,
        text,
        html,
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Resend email failed (${resp.status}): ${errText}`);
    }
    return { sent: true, mode: 'resend' };
  }

  if (env.smtpHost && env.smtpUser && env.smtpPass) {
    const transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    });

    await transporter.sendMail({
      from: env.smtpFrom,
      to: toEmail,
      subject,
      text,
      html,
    });

    return { sent: true, mode: 'smtp' };
  }

  console.warn(`[email] No email provider configured. Password reset link for ${toEmail}: ${resetUrl}`);
  return { sent: false, mode: 'unconfigured' };
}
