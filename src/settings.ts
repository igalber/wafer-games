import { acceptCountry } from './countries';
import { acceptName } from './names';
import { keep, look, SAVED } from './storage';

/* What the player sets in the options. Saved apart from the progress, so that a reset keeps it. */

const KEY = SAVED.options.name;
/** Cameras for an upright screen; what they are is in aim.ts. */
export const CAMERAS = ['auto', 'overview', 'tactical', 'shoulder', 'dynamic'] as const;
export type CameraId = (typeof CAMERAS)[number];

export const settings = {
  /** 0 to 1. */
  volume: 1,
  hideTips: false,
  camera: 'auto' as CameraId,
  /** Empty if the player gave none. Typed by a person, maybe by another one: only ever show it as text. The rules are in names.ts. */
  name: '',
  /** The code of the flag, or empty; see countries.ts. */
  country: '',
  /** The key of the player's lines on the World board, empty for those who are not on it. Here, so that synced devices have the same lines. Whoever has it can change them, so it goes only to api/board. */
  board: '',
  /** Whether the player has been told of the fresh start; see fresh.ts. Here, so that it is told on one of the synced devices only. */
  freshTold: false,
  /** Whether the Night Shift has been opened, which only Delete all my data takes back. Here, as the options outlast a reset, on all synced devices. */
  night: false,
};
type Settings = typeof settings;
const DEFAULTS = { ...settings };
const KEYS = Object.keys(settings) as (keyof Settings)[];
/** When each was changed, for the sync; those never changed are missing. */
let times: Partial<Record<keyof Settings, number>> = {};
/** All fields as they were read. A later version may have saved more in another tab, and that stays. */
let rest: Record<string, any> = {};

/** Takes over what is valid, and leaves the rest as it is. */
function take(saved: Record<string, unknown>) {
  const { volume, hideTips, camera, name, country, board, freshTold, night } = saved;
  if (typeof volume === 'number') settings.volume = Math.min(1, Math.max(0, volume));
  if (typeof hideTips === 'boolean') settings.hideTips = hideTips;
  if (typeof freshTold === 'boolean') settings.freshTold = freshTold;
  if (night === true) settings.night = true;
  if (CAMERAS.includes(camera as CameraId)) settings.camera = camera as CameraId;
  if (typeof name === 'string') settings.name = acceptName(name);
  if (typeof country === 'string') settings.country = acceptCountry(country);
  if (typeof board === 'string') settings.board = /^[\w-]{22}$/.test(board) ? board : '';
}
const save = () => keep(KEY, { ...rest, ...settings, times: { ...Object(rest.times), ...times } });
/** Takes over what was changed in another tab; whoever uses it has to be told, see `catchUp` in main.ts. */
export const refreshSettings = () => look(KEY, (saved) => {
  rest = saved;
  Object.assign(settings, DEFAULTS);
  take(saved);
  times = {};
  for (const k of KEYS) if (saved.times?.[k] > 0) times[k] = Number(saved.times[k]);
});

/** Changes one of them and saves it; whoever uses it has to be told. */
export function change<K extends keyof Settings>(key: K, value: Settings[K]) {
  refreshSettings();
  settings[key] = value;
  times[key] = Math.max(Date.now(), (times[key] ?? 0) + 1); // Later than before, whatever the clock says.
  save();
}

/** Whether the player has ever joined or left the World board. */
export const boardChosen = () => !!times.board;

/** All of them, each with the time it was changed, as the sync has them. */
export function settingsNow() {
  refreshSettings();
  return Object.fromEntries(KEYS.map((k) => [k, [settings[k], times[k] ?? 0] as [Settings[typeof k], number]]));
}
export function adoptSettings(from: Record<string, [unknown, number]>) {
  refreshSettings();
  take(Object.fromEntries(Object.entries(from).map(([k, [value]]) => [k, value])));
  times = Object.fromEntries(KEYS.map((k) => [k, from[k]?.[1] ?? 0]));
  if (settings.night) times.night = OPENED;
  save();
}
/** Always the same time, as it never changes back: a short one, since a save has hardly any room left. */
const OPENED = 1;
export function openNight() {
  refreshSettings();
  if (settings.night) return;
  settings.night = true;
  times.night = OPENED;
  save();
}

refreshSettings();
