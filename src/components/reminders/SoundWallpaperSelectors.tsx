import React, { useEffect, useRef, useState } from 'react';
import {
  Volume2,
  Play,
  Square,
  FolderOpen,
  Image as ImageIcon,
  Sliders,
  Sparkles,
  Check,
  Trash2,
} from 'lucide-react';
import type { NotificationLevel, SoundOption } from '../../types';
import { isNativeCapacitor } from '../../utils/api';
import { SoundPicker, Wallpaper } from '../../utils/nativePlugins';

export const BUILTIN_NORMAL_SOUNDS: SoundOption[] = [
  { id: 'system_default', title: 'Default Notification Sound', uri: 'system_default', source: 'builtin' },
  { id: 'vital_chime', title: 'VitalTrack Chime', uri: 'builtin:vital_chime', source: 'builtin' },
  { id: 'vital_pulse', title: 'VitalTrack Pulse', uri: 'builtin:vital_pulse', source: 'builtin' },
  { id: 'silent', title: 'Silent', uri: 'silent', source: 'builtin' },
];

export const BUILTIN_HARD_SOUNDS: SoundOption[] = [
  { id: 'system_default', title: 'Default Alarm Sound', uri: 'system_default', source: 'builtin' },
  { id: 'vital_alarm', title: 'VitalTrack Alarm', uri: 'builtin:vital_alarm', source: 'builtin' },
];

export const WALLPAPER_GRADIENTS: {
  id: string;
  label: string;
  css: string;
}[] = [
  {
    id: 'aurora',
    label: 'Aurora Glow',
    css: 'linear-gradient(135deg, #064e3b 0%, #1e1b4b 55%, #09090f 100%)',
  },
  {
    id: 'emerald',
    label: 'Emerald Night',
    css: 'linear-gradient(135deg, #022c22 0%, #065f46 50%, #0f172a 100%)',
  },
  {
    id: 'ocean',
    label: 'Deep Ocean',
    css: 'linear-gradient(135deg, #0c192c 0%, #1e3a8a 55%, #0f172a 100%)',
  },
  {
    id: 'sunset',
    label: 'Violet Sunset',
    css: 'linear-gradient(135deg, #4c1d95 0%, #9d174d 55%, #0f172a 100%)',
  },
  {
    id: 'minimal_dark',
    label: 'Minimal Dark',
    css: 'linear-gradient(135deg, #05070e 0%, #111827 100%)',
  },
  {
    id: 'minimal_light',
    label: 'Slate Steel',
    css: 'linear-gradient(135deg, #334155 0%, #1e293b 100%)',
  },
];

export const SOLID_COLORS = ['#09090F', '#0F172A', '#064E3B', '#311042', '#1E293B'];

interface SoundSelectorProps {
  label?: string;
  level: NotificationLevel;
  valueUri: string | null;
  valueName: string | null;
  allowInheritDefault?: boolean;
  volume?: number;
  vibrationEnabled?: boolean;
  vibrationPattern?: string;
  playInSilent?: boolean;
  onChange: (uri: string | null, name: string | null) => void;
}

export function SoundSelector({
  label = 'Notification Sound',
  level,
  valueUri,
  valueName,
  allowInheritDefault = false,
  volume = 85,
  vibrationEnabled = true,
  vibrationPattern = 'default',
  playInSilent = false,
  onChange,
}: SoundSelectorProps) {
  const [systemSounds, setSystemSounds] = useState<SoundOption[]>([]);
  const [playing, setPlaying] = useState(false);
  const prevLevelRef = useRef<NotificationLevel>(level);

  useEffect(() => {
    if (!isNativeCapacitor()) return;
    SoundPicker.listSounds({ level })
      .then((res) => {
        const list = level === 'hard' ? res.systemAlarm || res.system : res.systemNotification || res.system;
        setSystemSounds(list || []);
      })
      .catch(() => {});
  }, [level]);

  // Automatically reset level-incompatible sounds when user switches between Normal <-> Hard
  useEffect(() => {
    if (prevLevelRef.current === level) return;
    prevLevelRef.current = level;

    if (isNativeCapacitor()) {
      SoundPicker.stopPreview().catch(() => {});
    }
    setPlaying(false);

    if (!valueUri || valueUri === '__inherit__') return;
    const isCustomFile = valueUri.startsWith('file://') || valueUri.startsWith('sounds/') || valueUri.startsWith('local://');
    if (isCustomFile || valueUri === 'system_default') return;

    const validBuiltins = level === 'hard' ? BUILTIN_HARD_SOUNDS : BUILTIN_NORMAL_SOUNDS;
    const matchesBuiltin = validBuiltins.some((s) => s.uri === valueUri);
    if (!matchesBuiltin) {
      if (allowInheritDefault) {
        onChange(null, null);
      } else {
        onChange(
          level === 'hard' ? 'builtin:vital_alarm' : 'system_default',
          level === 'hard' ? 'VitalTrack Alarm' : 'Default Notification Sound',
        );
      }
    }
  }, [level, valueUri, allowInheritDefault, onChange]);

  const builtInForLevel = level === 'hard' ? BUILTIN_HARD_SOUNDS : BUILTIN_NORMAL_SOUNDS;

  const allOptions: SoundOption[] = [
    ...(allowInheritDefault
      ? [
          {
            id: '__inherit__',
            title: `Use Global ${level === 'hard' ? 'Hard Alarm' : 'Normal Notification'} Sound`,
            uri: '__inherit__',
            source: 'default',
          },
        ]
      : []),
    ...builtInForLevel,
    ...systemSounds,
  ];

  const isCustomUri =
    valueUri &&
    valueUri !== '__inherit__' &&
    !allOptions.some((o) => o.uri === valueUri);

  const selectedSelectVal =
    valueUri == null && allowInheritDefault
      ? '__inherit__'
      : isCustomUri
        ? '__custom__'
        : valueUri || 'system_default';

  const handleSelectChange = (val: string) => {
    if (val === '__inherit__') {
      onChange(null, null);
      return;
    }
    const found = allOptions.find((o) => o.uri === val);
    if (found) {
      onChange(found.uri, found.title);
    }
  };

  const handlePickCustomAudio = async () => {
    if (!isNativeCapacitor()) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'audio/*';
      input.onchange = () => {
        const f = input.files?.[0];
        if (f) onChange(`local://${f.name}`, f.name);
      };
      input.click();
      return;
    }
    try {
      const res = await SoundPicker.pickCustomAudio();
      if (!res.cancelled && res.uri) {
        onChange(res.uri, res.name || 'Custom Audio');
      }
    } catch {
      // cancelled
    }
  };

  const handlePreview = async () => {
    if (playing) {
      if (isNativeCapacitor()) {
        await SoundPicker.stopPreview().catch(() => {});
      }
      setPlaying(false);
      return;
    }

    const previewUri =
      valueUri || (level === 'hard' ? 'builtin:vital_alarm' : 'system_default');
    setPlaying(true);
    if (isNativeCapacitor()) {
      try {
        await SoundPicker.previewSound({
          uri: previewUri,
          level,
          volume,
          vibrationEnabled,
          vibrationPattern,
          playInSilent,
        });
      } catch {
        // ignore
      }
      setTimeout(() => setPlaying(false), 3800);
    } else {
      try {
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = level === 'hard' ? 880 : 587;
        gain.gain.value = (volume / 100) * 0.15;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        setTimeout(() => {
          osc.stop();
          ctx.close().catch(() => {});
          setPlaying(false);
        }, 500);
      } catch {
        setPlaying(false);
      }
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
          {label}
        </label>
        <span className="text-[10px] font-medium text-slate-400">
          {level === 'hard' ? 'Alarm sounds only' : 'Notification sounds only'}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Volume2 className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            value={selectedSelectVal}
            onChange={(e) => handleSelectChange(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500"
          >
            {allOptions.map((opt) => (
              <option key={opt.id + opt.uri} value={opt.uri}>
                {opt.title}
              </option>
            ))}
            {isCustomUri && (
              <option value="__custom__">Custom: {valueName || 'Audio File'}</option>
            )}
          </select>
        </div>

        <button
          type="button"
          onClick={handlePickCustomAudio}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          title="Choose audio file from phone"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span>Audio File</span>
        </button>

        <button
          type="button"
          onClick={handlePreview}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
            playing
              ? 'bg-rose-500 text-white'
              : 'bg-violet-600 hover:bg-violet-500 text-white'
          }`}
        >
          {playing ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{playing ? 'Stop' : 'Preview'}</span>
        </button>
      </div>
    </div>
  );
}

export function WallpaperPreviewCard({
  wallpaperType,
  wallpaperValue,
  brightness = 100,
  blur = 0,
  overlay = 35,
  title = 'Take Evening Protein',
  timeLabel = '08:30 PM',
}: {
  wallpaperType: 'gradient' | 'solid' | 'image';
  wallpaperValue: string;
  brightness?: number;
  blur?: number;
  overlay?: number;
  title?: string;
  timeLabel?: string;
}) {
  const [imageDataUrl, setImageDataUrl] = useState<string>('');

  useEffect(() => {
    if (wallpaperType !== 'image' || !wallpaperValue) {
      setImageDataUrl('');
      return;
    }
    if (wallpaperValue.startsWith('data:')) {
      setImageDataUrl(wallpaperValue);
      return;
    }
    if (isNativeCapacitor()) {
      Wallpaper.getImageDataUrl({ uri: wallpaperValue })
        .then((r) => setImageDataUrl(r.dataUrl || ''))
        .catch(() => setImageDataUrl(''));
    }
  }, [wallpaperType, wallpaperValue]);

  const gradientCss =
    WALLPAPER_GRADIENTS.find((g) => g.id === wallpaperValue)?.css ||
    WALLPAPER_GRADIENTS[0].css;

  const bgStyle: React.CSSProperties =
    wallpaperType === 'image' && imageDataUrl
      ? { backgroundImage: `url(${imageDataUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
      : wallpaperType === 'solid'
        ? { backgroundColor: wallpaperValue || '#09090F' }
        : { backgroundImage: gradientCss };

  return (
    <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700/80 h-56 flex items-center justify-center p-4 shadow-inner">
      <div
        className="absolute inset-0 transition-all"
        style={{
          ...bgStyle,
          filter: `brightness(${brightness}%) blur(${Math.round(blur * 0.4)}px)`,
          transform: blur > 0 ? 'scale(1.06)' : undefined,
        }}
      />
      <div
        className="absolute inset-0 bg-black transition-opacity"
        style={{ opacity: Math.max(0, Math.min(0.9, overlay / 100)) }}
      />
      <div className="relative z-10 w-full max-w-[260px] rounded-2xl bg-[#11131d]/80 backdrop-blur-md border border-white/15 p-4 text-center text-white shadow-2xl">
        <div className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-emerald-200 mb-2">
          <Sparkles className="h-2.5 w-2.5" />
          HARD REMINDER
        </div>
        <div className="text-2xl font-bold tracking-tight">{timeLabel}</div>
        <div className="text-sm font-semibold mt-1 truncate">{title}</div>
        <div className="grid grid-cols-2 gap-2 mt-3">
          <div className="rounded-lg bg-rose-500/20 border border-rose-400/30 py-1.5 text-[11px] font-semibold text-rose-200">
            ✕ Dismiss
          </div>
          <div className="rounded-lg bg-emerald-500 py-1.5 text-[11px] font-bold text-slate-950">
            ✓ Complete
          </div>
        </div>
      </div>
    </div>
  );
}

export interface WallpaperConfigValue {
  wallpaperType: 'gradient' | 'solid' | 'image';
  wallpaperValue: string;
  wallpaperBrightness: number;
  wallpaperBlur: number;
  wallpaperOverlay: number;
}

export function WallpaperAppearanceEditor({
  prefs,
  allowUseGlobal = false,
  usingGlobal = false,
  previewTitle,
  previewTime,
  onUseGlobalChange,
  onChange,
  onReset,
}: {
  prefs: WallpaperConfigValue;
  allowUseGlobal?: boolean;
  usingGlobal?: boolean;
  previewTitle?: string;
  previewTime?: string;
  onUseGlobalChange?: (useGlobal: boolean) => void;
  onChange: (patch: Partial<WallpaperConfigValue>) => void;
  onReset: () => void;
}) {
  const handlePickGallery = async () => {
    if (!isNativeCapacitor()) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/jpg,image/webp,image/*';
      input.onchange = () => {
        const f = input.files?.[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            onUseGlobalChange?.(false);
            onChange({ wallpaperType: 'image', wallpaperValue: reader.result });
          }
        };
        reader.readAsDataURL(f);
      };
      input.click();
      return;
    }

    try {
      const res = await Wallpaper.pickWallpaperImage();
      if (!res.cancelled && res.uri) {
        onUseGlobalChange?.(false);
        onChange({ wallpaperType: 'image', wallpaperValue: res.uri });
      }
    } catch {
      // cancelled
    }
  };

  return (
    <div className="space-y-4">
      {allowUseGlobal && onUseGlobalChange && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onUseGlobalChange(true)}
            className={`rounded-xl border py-2 px-3 text-xs font-semibold transition-all ${
              usingGlobal
                ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-200'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            Use Global Default
          </button>
          <button
            type="button"
            onClick={() => onUseGlobalChange(false)}
            className={`rounded-xl border py-2 px-3 text-xs font-semibold transition-all ${
              !usingGlobal
                ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-200'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            Custom Reminder Wallpaper
          </button>
        </div>
      )}

      {(!allowUseGlobal || !usingGlobal) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <WallpaperPreviewCard
            wallpaperType={prefs.wallpaperType}
            wallpaperValue={prefs.wallpaperValue}
            brightness={prefs.wallpaperBrightness}
            blur={prefs.wallpaperBlur}
            overlay={prefs.wallpaperOverlay}
            title={previewTitle}
            timeLabel={previewTime}
          />

          <div className="space-y-3">
            <div>
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                Built-in Gradients & Themes
              </div>
              <div className="grid grid-cols-3 gap-2">
                {WALLPAPER_GRADIENTS.map((g) => {
                  const active =
                    prefs.wallpaperType === 'gradient' && prefs.wallpaperValue === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => onChange({ wallpaperType: 'gradient', wallpaperValue: g.id })}
                      className={`relative h-12 rounded-xl border text-[10px] font-semibold text-white flex items-end p-1.5 overflow-hidden transition-all ${
                        active
                          ? 'border-violet-400 ring-2 ring-violet-500/50'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                      style={{ backgroundImage: g.css }}
                    >
                      <span className="truncate drop-shadow">{g.label}</span>
                      {active && (
                        <Check className="h-3.5 w-3.5 absolute top-1 right-1 text-white drop-shadow" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                Solid Colors & Gallery Image
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {SOLID_COLORS.map((hex) => {
                  const active = prefs.wallpaperType === 'solid' && prefs.wallpaperValue === hex;
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onChange({ wallpaperType: 'solid', wallpaperValue: hex })}
                      className={`h-8 w-8 rounded-full border-2 transition-transform ${
                        active
                          ? 'border-violet-400 scale-110'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Solid color ${hex}`}
                    />
                  );
                })}
                <button
                  type="button"
                  onClick={handlePickGallery}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 px-3 py-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>{prefs.wallpaperType === 'image' ? 'Change Photo' : 'Choose from Gallery'}</span>
                </button>
              </div>
              {prefs.wallpaperType === 'image' && (
                <button
                  type="button"
                  onClick={() => onChange({ wallpaperType: 'gradient', wallpaperValue: 'aurora' })}
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-rose-500 hover:underline"
                >
                  <Trash2 className="h-3 w-3" />
                  Remove Gallery Image
                </button>
              )}
            </div>

            <div className="space-y-2.5 pt-1">
              <div>
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1">
                  <span className="inline-flex items-center gap-1">
                    <Sliders className="h-3 w-3" /> Brightness
                  </span>
                  <span>{prefs.wallpaperBrightness}%</span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={130}
                  value={prefs.wallpaperBrightness}
                  onChange={(e) => onChange({ wallpaperBrightness: Number(e.target.value) })}
                  className="w-full accent-violet-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1">
                  <span>Blur</span>
                  <span>{prefs.wallpaperBlur}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  value={prefs.wallpaperBlur}
                  onChange={(e) => onChange({ wallpaperBlur: Number(e.target.value) })}
                  className="w-full accent-violet-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 mb-1">
                  <span>Dark Overlay Scrim</span>
                  <span>{prefs.wallpaperOverlay}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={85}
                  value={prefs.wallpaperOverlay}
                  onChange={(e) => onChange({ wallpaperOverlay: Number(e.target.value) })}
                  className="w-full accent-violet-600"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={onReset}
              className="text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 underline"
            >
              {allowUseGlobal ? 'Reset Custom Wallpaper' : 'Reset to Default Wallpaper'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
