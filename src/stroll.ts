import * as THREE from 'three';
import { $ } from './dom';
import { camera } from './stage';
import { Zombie, type Zombies } from './zombies';

/* Zombies that wander about behind the menu, and what goes on in their heads. Only scenery, on screens with room beside the menu. */

/** Room for a zombie and its bubble on both sides of the menu, on a computer. */
const ROOMY = matchMedia('(min-width: 1100px) and (min-height: 500px) and (hover: hover)');
const CROWD = 4, SPEED = 2.6;
/** They keep to the open aisle in front of the tools: nearer than BACK, where they also cross behind the menu, and clear of the load ports. */
const BACK = -6.3, FRONT = -0.5, CLEAR = 7.2;
/** Seconds a thought lasts, and pixels between a bubble and the edges of its strip. */
const THINK = 4, EDGE = 12;

const THOUGHTS = [
  'Need eat wafer', 'Must find EMO', 'RAM yam yam', 'Who took my FOUP?', 'Yield so low. So hungry.', 'Host offline. Me too.',
  'Not my tool. Not my alarm.', 'One more lot. Then sleep.', 'Edge dies taste best', 'Forgot badge. Again.', 'Where gowning room?',
  'Just one particle. Nobody see.', 'PM was due yesterday', 'Mmm... photoresist', 'Recipe not found', '300 mm. Family size!',
  'Is it Friday yet?', 'Works on my tool', 'Reboot fix everything', 'Robot has snacks',
];

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
type Point = { x: number; z: number };
type Stroller = { zombie: Zombie; side: number; path: Point[]; /** Seconds left of standing here. */ rest: number; yaw: number; bubble?: { el: HTMLElement; left: number } };
const probe = new THREE.Vector3();

export class Strollers {
  private all: Stroller[] = [];
  private host = $('thoughts');
  /** Thoughts nobody has had for a while. */
  private deck: string[] = [];

  constructor(private zombies: Zombies) {}

  clear() {
    this.all = [];
    this.zombies.strolling = [];
    this.host.replaceChildren();
  }

  update(dt: number) {
    if (!ROOMY.matches) {
      if (this.all.length) this.clear();
      return;
    }
    if (!this.all.length) for (let i = 0; i < CROWD; i++) this.enter(i % 2 ? 1 : -1);
    for (const s of this.all) {
      const { zombie, path } = s;
      const goal = path[0];
      zombie.stroll(dt, goal ?? null, s.yaw);
      if (goal) {
        if (Math.hypot(goal.x - zombie.position.x, goal.z - zombie.position.z) > 0.1) continue;
        path.shift();
        if (!path.length) this.arrive(s);
      } else if ((s.rest -= dt) < 0) this.leave(s);
      if (s.bubble) this.think(s, dt);
    }
  }

  private enter(side: number) {
    const zombie = new Zombie(SPEED, 'walker');
    const s: Stroller = { zombie, side, path: [], rest: rnd(0.5, 5), yaw: 0 };
    const { x, z } = this.spot(s);
    zombie.position.set(x, 0, z);
    this.face(s);
    this.all.push(s);
    this.zombies.strolling.push(zombie);
  }
  private face(s: Stroller) {
    const p = s.zombie.position;
    s.yaw = Math.atan2(camera.position.x - p.x, camera.position.z - p.z) + rnd(-0.5, 0.5);
  }
  private arrive(s: Stroller) {
    this.face(s);
    s.rest = rnd(1.5, 4);
    // One thought at a time on each side, so that the bubbles do not cover each other.
    if (Math.random() < 0.3 || this.all.some((o) => o.bubble && o.side === s.side)) return;
    s.rest = THINK + 1;
    if (!this.deck.length) this.deck = [...THOUGHTS].sort(() => Math.random() - 0.5);
    const el = document.createElement('p');
    el.textContent = this.deck.pop()!;
    this.host.append(el);
    s.bubble = { el, left: THINK };
  }
  private leave(s: Stroller) {
    const from = s.zombie.position;
    const others = this.all.filter((o) => o !== s && o.side === s.side).length;
    if (others && Math.random() < 0.35) {
      // Around the robot, behind the menu.
      s.path.push({ x: s.side * Math.min(CLEAR, Math.abs(from.x)), z: BACK }, { x: -s.side * CLEAR, z: BACK });
      s.side = -s.side;
    }
    s.path.push(this.spot(s));
  }

  /** The strip of the screen beside the menu, in pixels. */
  private strip(side: number) {
    const half = $('menu').offsetWidth / 2, mid = innerWidth / 2;
    return side < 0 ? [0, mid - half] : [mid + half, innerWidth];
  }
  /** A place to stand that shows beside the menu, away from the others there. */
  private spot(s: Stroller): Point {
    const [left, right] = this.strip(s.side), room = right - left;
    let best: Point = { x: s.side * CLEAR, z: BACK }, widest = -1;
    camera.updateMatrixWorld();
    for (let i = 0; i < 8; i++) {
      const z = rnd(BACK, FRONT), px = left + room * rnd(0.25, 0.75);
      // Half a screen in world units at this depth: the camera looks straight down the corridor.
      const x = ((px / innerWidth) * 2 - 1) / probe.set(1, 1, z).project(camera).x;
      const at = { x: s.side * Math.max(CLEAR, Math.abs(x)), z };
      const gap = Math.min(...this.all.filter((o) => o !== s).map((o) => {
        const to = o.path[o.path.length - 1] ?? o.zombie.position;
        return Math.hypot(to.x - at.x, to.z - at.z);
      }));
      if (gap > widest) { widest = gap; best = at; }
    }
    return best;
  }

  /** Keeps the bubble over its head, and beside the menu. */
  private think(s: Stroller, dt: number) {
    const { el } = s.bubble!;
    if ((s.bubble!.left -= dt) < 0) {
      el.remove();
      s.bubble = undefined;
      return;
    }
    el.classList.toggle('gone', s.bubble!.left < 0.3);
    probe.copy(s.zombie.position).setY(5.7).project(camera);
    const x = (probe.x + 1) * 0.5 * innerWidth, y = (1 - probe.y) * 0.5 * innerHeight, wide = el.offsetWidth;
    const [left, right] = this.strip(s.side);
    const at = THREE.MathUtils.clamp(x - wide / 2, left + EDGE, right - EDGE - wide);
    el.style.left = `${at}px`;
    el.style.top = `${y - 44}px`;
    el.style.setProperty('--tail', `${THREE.MathUtils.clamp(x - at, 24, wide - 24)}px`);
  }
}
