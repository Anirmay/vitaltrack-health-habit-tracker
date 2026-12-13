-- VitalTrack v2.0.3: Per-column full Daily Reminder overrides on tracking_columns
ALTER TABLE tracking_columns
  ADD COLUMN IF NOT EXISTS vibration_enabled BOOLEAN,
  ADD COLUMN IF NOT EXISTS ringing_duration_sec INTEGER,
  ADD COLUMN IF NOT EXISTS snooze_minutes INTEGER,
  ADD COLUMN IF NOT EXISTS wallpaper_type TEXT,
  ADD COLUMN IF NOT EXISTS wallpaper_value TEXT,
  ADD COLUMN IF NOT EXISTS wallpaper_brightness INTEGER,
  ADD COLUMN IF NOT EXISTS wallpaper_blur INTEGER,
  ADD COLUMN IF NOT EXISTS wallpaper_overlay INTEGER;
