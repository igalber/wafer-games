/* What the player sets in the options. Saved apart from the progress, so that a reset keeps it. */

const KEY = 'wafer-games.options';
/** Cameras for an upright screen; what they are is in aim.ts. */
export const CAMERAS = ['auto', 'overview', 'tactical', 'shoulder', 'dynamic'] as const;
export type CameraId = (typeof CAMERAS)[number];

export const settings = {
  /** 0 to 1. */
  volume: 1,
  hideTips: false,
  camera: 'auto' as CameraId,
};
type Settings = typeof settings;

/** Changes one of them and saves it; whoever uses it has to be told. */
export function change<K extends keyof Settings>(key: K, value: Settings[K]) {
  settings[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage may be blocked */ }
}

try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  if (typeof saved.volume === 'number') settings.volume = Math.min(1, Math.max(0, saved.volume));
  settings.hideTips = saved.hideTips === true;
  if (CAMERAS.includes(saved.camera)) settings.camera = saved.camera;
} catch { /* blocked or damaged storage: the defaults */ }
