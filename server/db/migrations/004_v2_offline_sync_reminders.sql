-- Additive, non-destructive migration for VitalTrack v2.0 offline-first sync & reminders

ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS default_notification_level TEXT NOT NULL DEFAULT 'normal' CHECK (default_notification_level IN ('normal', 'hard')),
  ADD COLUMN IF NOT EXISTS default_snooze_minutes INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS normal_sound_uri TEXT,
  ADD COLUMN IF NOT EXISTS normal_sound_name TEXT DEFAULT 'System Default',
  ADD COLUMN IF NOT EXISTS hard_sound_uri TEXT,
  ADD COLUMN IF NOT EXISTS hard_sound_name TEXT DEFAULT 'VitalTrack Alarm',
  ADD COLUMN IF NOT EXISTS reminder_volume INTEGER NOT NULL DEFAULT 85,
  ADD COLUMN IF NOT EXISTS vibration_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS vibration_pattern TEXT NOT NULL DEFAULT 'default',
  ADD COLUMN IF NOT EXISTS repeat_sound BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS ringing_duration_sec INTEGER NOT NULL DEFAULT 45,
  ADD COLUMN IF NOT EXISTS wallpaper_type TEXT NOT NULL DEFAULT 'gradient',
  ADD COLUMN IF NOT EXISTS wallpaper_value TEXT NOT NULL DEFAULT 'aurora',
  ADD COLUMN IF NOT EXISTS wallpaper_brightness INTEGER NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS wallpaper_blur INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wallpaper_overlay INTEGER NOT NULL DEFAULT 35,
  ADD COLUMN IF NOT EXISTS sync_frequency TEXT NOT NULL DEFAULT 'daily',
  ADD COLUMN IF NOT EXISTS sync_time TEXT NOT NULL DEFAULT '23:00',
  ADD COLUMN IF NOT EXISTS sync_weekday INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sync_network TEXT NOT NULL DEFAULT 'any',
  ADD COLUMN IF NOT EXISTS sync_charging_only BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS sync_when_online BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sync_include_reminders BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sync_include_wallpapers BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS sync_include_prefs BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS last_sync_at TIMESTAMPTZ;

ALTER TABLE tracking_columns
  ADD COLUMN IF NOT EXISTS notification_level TEXT NOT NULL DEFAULT 'normal' CHECK (notification_level IN ('normal', 'hard')),
  ADD COLUMN IF NOT EXISTS sound_uri TEXT,
  ADD COLUMN IF NOT EXISTS sound_name TEXT,
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE daily_records
  ADD COLUMN IF NOT EXISTS dismissed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS independent_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  start_date DATE NOT NULL,
  reminder_time TEXT NOT NULL CHECK (reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  notification_level TEXT NOT NULL DEFAULT 'normal' CHECK (notification_level IN ('normal', 'hard')),
  repeat_type TEXT NOT NULL DEFAULT 'daily',
  repeat_weekdays JSONB,
  repeat_interval_days INTEGER,
  repeat_until_date DATE,
  sound_uri TEXT,
  sound_name TEXT,
  vibration_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  wallpaper_type TEXT,
  wallpaper_value TEXT,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_independent_reminders_user ON independent_reminders(user_id, is_deleted);

CREATE TABLE IF NOT EXISTS reminder_occurrences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('reminder', 'task')),
  source_id UUID NOT NULL,
  category TEXT,
  scheduled_date DATE NOT NULL,
  scheduled_time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'completed', 'dismissed', 'missed', 'snoozed')),
  snooze_until TIMESTAMPTZ,
  action_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, source_type, source_id, scheduled_date)
);
CREATE INDEX IF NOT EXISTS idx_reminder_occurrences_user_date ON reminder_occurrences(user_id, scheduled_date);
