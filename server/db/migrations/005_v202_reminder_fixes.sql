-- Additive, non-destructive migration for VitalTrack v2.0.2 reminder fixes & enhancements

ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS normal_play_in_silent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS hard_play_in_silent BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE tracking_columns
  ADD COLUMN IF NOT EXISTS play_in_silent BOOLEAN;

ALTER TABLE independent_reminders
  ADD COLUMN IF NOT EXISTS repeat_dates JSONB,
  ADD COLUMN IF NOT EXISTS play_in_silent BOOLEAN,
  ADD COLUMN IF NOT EXISTS wallpaper_brightness INTEGER,
  ADD COLUMN IF NOT EXISTS wallpaper_blur INTEGER,
  ADD COLUMN IF NOT EXISTS wallpaper_overlay INTEGER;

