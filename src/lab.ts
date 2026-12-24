import * as THREE from 'three';
import { RAIL_Y } from './foup';
import { $, camera, isPortrait } from './stage';
import { seeThrough } from './toon';
import './lab.css';

/*
 * TEMPORARY, for choosing the camera of Zombie attack on phones: open the game with `?cameras` (all upgrades, from wave 12) or
 * `?cameras=starter` (none, from wave 1) and switch while playing. Never merge it: once a camera is chosen, build that into
 * `aim.ts` and delete this file, `lab.css`, and every use of `lab`.
 */

const wanted = new URLSearchParams(location.search).get('cameras');
type Pose = { y: number; z: number; /** Pixels from the top to the far end. */ far: number; /** Focal length in screen widths. */ focal: number };
const A: Pose = { y: 13, z: 13, far: 96, focal: 1.29 };
const OPTIONS: Record<string, { name: string; pose?: Pose; held?: Pose }> = {
  now: { name: 'Pushed version' },
  A: { name: 'Overview', pose: A },
  B: { name: 'Tactical', pose: { y: 19, z: 19, far: 96, focal: 1.51 } },
  C: { name: 'Shoulder', pose: { y: 7.4, z: 11.5, far: 150, focal: 1.29 } },
  D: { name: 'Dynamic', pose: A, held: { y: 6.6, z: 3.2, far: 110, focal: 1.29 } },
};
let chosen = 'A';
let held = false;
const wantEye = new THREE.Vector3(), wantLook = new THREE.Vector3();

function aimAt(p: Pose) {
  const focal = p.focal * innerWidth;
  const top = p.far + Math.max(16, parseFloat(getComputedStyle($('hud')).paddingTop)) - 16;
  const pitch = Math.atan((p.y - 5) / (p.z + 105)) + Math.atan((innerHeight / 2 - top) / focal);
  wantEye.set(0, p.y, p.z);
  wantLook.set(0, p.y - Math.sin(pitch) * 10, p.z - Math.cos(pitch) * 10);
}

export const lab = {
  on: wanted !== null,
  full: wanted !== null && wanted !== 'starter',
  /** Sets the camera of the chosen option; false when the game's own is to be used. */
  frame(eye: THREE.Vector3, look: THREE.Vector3) {
    const { pose } = OPTIONS[chosen];
    const mine = this.on && isPortrait() && !!pose;
    document.body.classList.toggle('lab', mine);
    if (this.on) {
      camera.fov = mine ? THREE.MathUtils.radToDeg(2 * Math.atan(innerHeight / 2 / (pose!.focal * innerWidth))) : isPortrait() ? 68 : 50;
      camera.updateProjectionMatrix();
    }
    if (!mine) return false;
    held = false;
    aimAt(pose!);
    eye.copy(wantEye);
    look.copy(wantLook);
    seeThrough(eye.y > RAIL_Y);
    return true;
  },
  /** Dynamic: dives in once the arms are full or no FOUP is open, and stays there until the last wafer is gone. */
  follow(eye: THREE.Vector3, look: THREE.Vector3, dt: number, loaded: boolean, ready: boolean) {
    const o = OPTIONS[chosen];
    if (!this.on || !isPortrait() || !o.held) return;
    held = loaded && (held || ready);
    aimAt(held ? o.held : o.pose!);
    const k = 1 - Math.exp(-9 * dt);
    eye.lerp(wantEye, k);
    look.lerp(wantLook, k);
  },
  /** Adds the buttons. */
  mount(changed: () => void) {
    if (!this.on) return;
    const bar = document.createElement('div');
    bar.id = 'cameras';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Camera');
    const show = () => { for (const b of bar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.id === chosen)); };
    for (const [id, { name }] of Object.entries(OPTIONS)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.id = id;
      b.textContent = id === 'now' ? 'Now' : id;
      b.setAttribute('aria-label', name);
      b.addEventListener('click', () => {
        chosen = id;
        show();
        changed();
        b.blur();
      });
      bar.append(b);
    }
    show();
    $('hud-defense').prepend(bar);
  },
};
