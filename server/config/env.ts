import dotenv from 'dotenv';

dotenv.config();

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 4000),
  appUrl: process.env.APP_URL || 'https://vitaltrack-app.onrender.com',
  databaseUrl: process.env.DATABASE_URL || '',
  sessionSecret: process.env.SESSION_SECRET || 'dev-insecure-session-secret-change-me',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  smtpFrom: process.env.SMTP_FROM || 'VitalTrack <noreply@vitaltrack.app>',
  resendApiKey: process.env.RESEND_API_KEY || '',
  githubRepo: process.env.GITHUB_REPO || 'Anirmay/vitaltrack-health-habit-tracker',
  androidApkUrl:
    process.env.ANDROID_APK_URL ||
    'https://github.com/Anirmay/vitaltrack-health-habit-tracker/releases/latest/download/VitalTrack-release.apk',
};
