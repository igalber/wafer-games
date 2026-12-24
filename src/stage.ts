import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Bays, FAB_WIDTH } from './bays';
import { makeFab } from './fab';
import { Tools } from './tools';

/** One of the games. Only one is active at a time; it owns everything under its root. */
/** Writes on a button which key does the same; it shows on computers. */
export function markKey(button: HTMLElement, key: string) {
  const mark = document.createElement('kbd');
  mark.textContent = key;
  mark.ariaHidden = 'true';
  button.append(mark);
  button.setAttribute('aria-keyshortcuts', key);
}

export interface Mode {
  readonly root: THREE.Group;
  /** Element with the mode's own HUD. */
  readonly hud: HTMLElement;
  /** Begins from scratch. */
  start(): void;
  /** Abandons the game and clears up. */
  stop(): void;
  update(dt: number): void;
  resize(portrait: boolean): void;
  down(e: PointerEvent): void;
  move(e: PointerEvent): void;
  up(e: PointerEvent): void;
  /** A key was pressed, given by its place on the keyboard (`KeyboardEvent.code`). */
  key?(code: string): void;
  /** The pointer was lost, or the game is being paused. */
  cancel(): void;
  /** Whether no run is under way, although the mode has been started: upgrades from another device can be taken over. */
  between?(): boolean;
  /** Shows them. Only called then. */
  renew?(): void;
}

export const $ = (id: string) => document.getElementById(id)!;
/** HUD elements that the modes share. */
export const shared = { hint: $('hint'), swipe: $('swipe') };

/* ---------- Scene ---------- */
export const canvas = $('scene') as HTMLCanvasElement;
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x22303b);
scene.fog = new THREE.Fog(0x22303b, 50, 260);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const sky = new THREE.HemisphereLight(0xeaf4ff, 0x50606c, 1.1);
scene.add(sky);
const sun = new THREE.DirectionalLight(0xffffff, 1.7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 26, bottom: -22, far: 60 });
scene.add(sun, sun.target);

export const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
/** Upright, like a phone in the hand. `style.css` uses the same limit. */
export const isPortrait = () => innerWidth / innerHeight < 0.8;
/** The tools of all corridors, and the corridors to the left and right, seen in every mode. */
export const tools = new Tools();
export const bays = new Bays(tools);
scene.add(makeFab(FAB_WIDTH, tools), bays.root, tools.root);
tools.build();

/** Zombie attack is played with the lights down, so that the warning beacons show. */
export function setMood(danger: boolean) {
  sky.intensity = danger ? 0.62 : 1.1;
  sun.intensity = danger ? 0.95 : 1.7;
  scene.environmentIntensity = danger ? 0.3 : 0.55;
  const haze = danger ? 0x1d1519 : 0x22303b;
  (scene.background as THREE.Color).set(haze);
  scene.fog!.color.set(haze);
}

/** Centres the area that receives shadows. */
export function aimSun(x: number, z: number) {
  sun.position.set(x + 6, 24, z + 12);
  sun.target.position.set(x, 0, z);
}

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
/** Points the shared ray at a screen position. */
export function castFrom(x: number, y: number) {
  ndc.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
  ray.setFromCamera(ndc, camera);
  return ray;
}

/** Floating text over a point in the scene, removed when it has faded. `at` is overwritten. */
export function popUp(host: HTMLElement, at: THREE.Vector3, text: string, shout = '') {
  at.project(camera);
  const pop = document.createElement('i');
  if (shout) {
    const b = document.createElement('b');
    b.textContent = shout;
    pop.append(b);
  }
  pop.append(text);
  pop.style.left = `${(at.x + 1) * 50}%`;
  pop.style.top = `${(1 - at.y) * 50}%`;
  pop.addEventListener('animationend', () => pop.remove());
  host.append(pop);
  return pop;
}

export type Sample = { x: number; y: number; t: number };
export const sampleOf = (e: PointerEvent): Sample => ({ x: e.clientX, y: e.clientY, t: e.timeStamp });
/** Speed over the last moments of a swipe, in screen heights per second; dx and dy cover the whole swipe in pixels. */
export function readSwipe(path: Sample[], end: Sample) {
  const recent = path.find((p) => end.t - p.t < 160);
  const a = recent && end.t - recent.t > 20 ? recent : path[0];
  return {
    dx: end.x - path[0].x,
    dy: end.y - path[0].y,
    speed: Math.hypot(end.x - a.x, end.y - a.y) / innerHeight / Math.max(0.016, (end.t - a.t) / 1000),
  };
}
export const powerOf = (speed: number) => THREE.MathUtils.clamp((speed - 0.3) / 3, 0, 1);
export const TAP_PX = 14;

export function readNumber(key: string) {
  try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
}
export function saveNumber(key: string, value: number) {
  try { localStorage.setItem(key, String(value)); } catch { /* storage may be blocked */ }
}
