import * as THREE from 'three';
import { groundAt, MAX_YAW } from './aim';
import { sfx } from './audio';
import { LASER } from './balance';
import { ICONS } from './icons';
import { $, markKey } from './dom';
import { camera, canvas, castFrom } from './stage';
import type { Weapons } from './weapons';
import { bearing, type Zombie, type Zombies } from './zombies';

/* The weapons in the hands of the player: their buttons and keys, aiming and firing. What they do is in weapons.ts. */

const ui = {
  flash: $('flash'),
  laser: $('laser') as HTMLButtonElement, xray: $('xray') as HTMLButtonElement, litho: $('litho') as HTMLButtonElement, cryo: $('cryo') as HTMLButtonElement, killall: $('killall') as HTMLButtonElement,
  emo: $('emo') as HTMLButtonElement, lock: $('lock') as HTMLButtonElement,
};
/** The first five have the keys 1 to 5. */
export const WEAPONS = ['laser', 'xray', 'litho', 'cryo', 'killall', 'emo', 'lock'] as const;
const KEYED = 5;

type Setup = {
  weapons: Weapons;
  zombies: Zombies;
  /** Whether a wave is under way. Only then can they be used. */
  live: () => boolean;
  /** The pointer aims a weapon from now on, and does nothing else. */
  onAim: () => void;
  /** A weapon is about to fire, if it is ready. */
  begin: (weapon: (typeof WEAPONS)[number]) => void;
  /** It has fired. */
  used: (weapon: (typeof WEAPONS)[number]) => void;
  banner: (text: string) => void;
  /** Shakes the camera. */
  jolt: (strength: number) => void;
};

export function makeTrigger({ weapons, zombies, live, onAim, begin, used, banner, jolt }: Setup) {
  const v3 = new THREE.Vector3();
  /** The weapon being aimed, and where on screen it points: at the nearest zombie until the pointer has been moved. */
  let aim: { weapon: 'laser' | 'xray'; at: { x: number; y: number } | null; held: boolean } | null = null;

  function flash(color: string) {
    ui.flash.style.background = color;
    ui.flash.animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: 450, easing: 'ease-out' });
  }
  /** The laser and the X-ray are aimed first; asking for the same one again puts it away. The others need no aim. */
  function fire(which: (typeof WEAPONS)[number]) {
    if (!live()) return;
    if (which === 'litho') {
      begin(which);
      if (weapons.fireLitho()) {
        used(which);
        sfx.litho(weapons.litho.burst);
      }
    } else if (which === 'cryo') {
      begin(which);
      if (weapons.fireCryo()) {
        used(which);
        sfx.freeze();
        flash('#bfeaff');
      }
    } else if (which === 'emo') {
      begin(which);
      if (weapons.fireEmo()) {
        used(which);
        sfx.emo();
        flash('#ff5a4a');
        jolt(0.4);
      }
    } else if (which === 'lock') {
      begin(which);
      if (weapons.fireLock()) {
        used(which);
        sfx.lock();
        banner('Target lock!');
      }
    } else if (which === 'killall') {
      begin(which);
      if (weapons.fireKillAll()) {
        used(which);
        sfx.killall();
        flash('#3f74d8');
        jolt(0.8);
      }
    } else {
      const again = aim?.weapon === which;
      endAim();
      if (again || !weapons[which].ready) return;
      onAim();
      canvas.style.cursor = 'crosshair';
      aim = { weapon: which, at: null, held: false };
    }
  }
  function endAim() {
    if (!aim) return;
    aim = null;
    canvas.style.cursor = 'default';
    weapons.hideAim();
  }
  /** Pixels between a point on screen and a zombie, from its feet to its head. */
  function gapTo(z: Zombie, x: number, y: number) {
    const px = (h: number) => {
      v3.copy(z.position).setY(h).project(camera);
      return { x: (v3.x + 1) * 0.5 * innerWidth, y: (1 - v3.y) * 0.5 * innerHeight };
    };
    const feet = px(0), head = px(5);
    return Math.hypot(feet.x - x, y - THREE.MathUtils.clamp(y, head.y, feet.y));
  }
  /** What the weapon being aimed would hit right now. The laser takes the zombie closest to the pointer. */
  function laserTargets() {
    const at = aim?.at;
    const near = zombies.walking.filter((z) => z.exposed && z.distance < LASER.range)
      .map((z) => ({ z, gap: at ? gapTo(z, at.x, at.y) : z.distance })).sort((a, b) => a.gap - b.gap)[0];
    return near ? weapons.laserTargets(near.z) : [];
  }
  function xrayYaw() {
    const from = weapons.xray.root.position;
    let p: THREE.Vector3 | null | undefined;
    if (aim?.at) {
      p = groundAt(aim.at.x, aim.at.y);
      if (!p) { // Above the horizon: far off in that direction.
        const { origin, direction } = castFrom(aim.at.x, aim.at.y).ray;
        p = origin.clone().addScaledVector(direction, 200);
      }
    } else p = [...zombies.walking].sort((a, b) => a.distance - b.distance)[0]?.position;
    return p ? THREE.MathUtils.clamp(bearing(from, p), -MAX_YAW, MAX_YAW) : 0;
  }
  /** Keeps the aim marks on what they mark. */
  function takeAim() {
    if (!aim) return;
    if (!live()) endAim();
    else if (aim.weapon === 'laser') weapons.showLaser(laserTargets());
    else weapons.showXray(xrayYaw());
  }
  function shoot() {
    if (!aim || !live()) return;
    if (aim.weapon === 'laser') {
      const targets = laserTargets();
      if (targets.length) begin('laser');
      if (!weapons.fireLaser(targets)) { // Nobody there yet: keep aiming.
        aim.held = false;
        return;
      }
      used('laser');
      sfx.laser(weapons.laser.burst);
    } else {
      begin('xray');
      if (weapons.fireXray(xrayYaw())) {
        used('xray');
        sfx.xray();
        flash('#9fefff');
      }
    }
    endAim();
  }

  /** The number on each weapon. */
  const counts = {} as Record<(typeof WEAPONS)[number], HTMLElement>;
  for (const [n, which] of WEAPONS.entries()) {
    if (n < KEYED) markKey(ui[which], String(n + 1));
    ui[which].append(counts[which] = document.createElement('em'));
    if (which !== 'killall') ui[which].querySelector('i')!.insertAdjacentHTML('afterend', `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[which]}"/></svg>`);
    ui[which].addEventListener('click', () => {
      fire(which);
      ui[which].blur();
    });
  }

  return {
    fire, shoot, endAim,
    get aiming() { return aim?.weapon ?? null; },
    /** Forgets the aim, for a new run. */
    clear() { aim = null; },
    update: takeAim,
    /* The pointer. They return whether it aims a weapon, so that nothing else follows it. */
    down(e: PointerEvent) {
      if (!aim) return false;
      aim.at = { x: e.clientX, y: e.clientY };
      aim.held = true;
      return true;
    },
    move(e: PointerEvent) {
      if (!aim) return false;
      if (aim.held || e.pointerType === 'mouse') aim.at = { x: e.clientX, y: e.clientY };
      return true;
    },
    up(e: PointerEvent) {
      if (!aim?.held) return false;
      aim.at = { x: e.clientX, y: e.clientY };
      shoot();
      return true;
    },
    key(code: string) {
      const n = code.startsWith('Digit') ? Number(code.slice(5)) : 0, button = n > 0 && n <= KEYED && ui[WEAPONS[n - 1]];
      if (button && !button.hidden) button.click();
    },
    draw(shown: boolean) {
      for (const which of WEAPONS) {
        const t = weapons[which], b = ui[which];
        b.hidden = !t.level || !shown;
        b.disabled = !t.ready;
        b.setAttribute('aria-pressed', String(aim?.weapon === which));
        const running = (which === 'emo' || which === 'lock') && t.burst > 0;
        b.classList.toggle('running', running);
        b.style.setProperty('--charge', String(running ? t.burst / t.span : t.charge));
        // Seconds it still lasts, waves until it is ready again, or how often it can still be used.
        const text = running ? `${Math.ceil(t.burst)} s` : t.rest ? `${t.rest} w` : which === 'killall' || t.shots === Infinity ? '' : String(t.shots);
        if (counts[which].textContent !== text) {
          counts[which].textContent = text;
          b.title = t.rest && !running ? `Ready in ${t.rest} ${t.rest === 1 ? 'wave' : 'waves'}` : Number.isFinite(t.shots) ? `${t.shots} left in this run` : '';
        }
      }
    },
  };
}
