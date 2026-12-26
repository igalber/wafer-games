import type { DatabaseSync } from 'node:sqlite';
import { BADGES } from '../../src/badges';
import { WEB, type WebNode } from '../../src/balance';
import { RELEASE } from '../../src/world';

/* A made-up crowd of players, with the events that their games would have sent, and some that no game sends. */

const DAY = 86_400_000;
const nodes = (n: WebNode): string[] => [n.id, ...n.next.flatMap(nodes)];

/** The same numbers in every run. */
function dice(seed: number) {
  const roll = () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648; };
  const upTo = (n: number) => Math.floor(roll() * n);
  return { roll, upTo, pick: <T>(list: readonly T[]) => list[upTo(list.length)] };
}
export type Event = [at: number, player: string, name: string, mode: string, data: string];

/** `players` who came first in one of the last `days`, a third of them before the fresh start. */
export function crowd(players: number, days: number, now: number, seed = 1) {
  const { roll, upTo, pick } = dice(seed), badges = BADGES.map((b) => b.id), upgrades = nodes(WEB);
  const events: Event[] = [], rows: (string | number)[][] = [], restart = now - (days * DAY * 2) / 3;
  for (let i = 0; i < players; i++) {
    const id = `${(i * 7919 % 100_000_007).toString(16).padStart(8, '0')}-0000-4000-8000-${i.toString(16).padStart(12, '0')}`;
    const touch = upTo(2), fps = touch ? 20 + upTo(40) : 50 + upTo(11), stays = roll() ** 3;
    let at = now - Math.floor(roll() * days * DAY) - 1000, owned = roll() < 0.1 ? 20 : 0, best = 0, last = at, release = 0;
    const first = at;
    const send = (name: string, mode: string, data: Record<string, unknown> = {}, wait = 1000) => {
      at += wait + upTo(5000);
      if (at >= now) return;
      last = at;
      const fresh = at > restart ? { release: RELEASE } : {};
      release = Math.max(release, at > restart ? RELEASE : 0);
      events.push([at, id, name, mode, JSON.stringify({ ...fresh, ...data })]);
    };
    do {
      send('visit', '', { load: i % 11 ? (upTo(80) / 10) * (i % 5 ? 1 : 9) : undefined }, 0);
      if (roll() < 0.05) send('error', pick(['', 'defense']), { message: `Error: ${pick(['no WebGL', 'lost "context"', `odd ${upTo(200)}`])}`, stack: 'at x\nat y' });
      for (let games = upTo(4); games > 0; games--) {
        const mode = pick(['defense', 'defense', 'defense', 'olympics', 'practice']);
        send('play', mode);
        if (mode === 'defense') for (let runs = upTo(4); runs > 0; runs--) {
          const wave = 1 + upTo(4 + owned / 4), seconds = wave * 25 + upTo(60);
          best = Math.max(best, wave * 300 + upTo(200));
          send('run', mode, { wave, score: wave * 300, kills: wave * 6, seconds, upgrades: owned }, seconds * 1000);
          owned = Math.min(upgrades.length, owned + upTo(4));
          if (wave > 8) send('night', mode, { seconds: 40 + upTo(800), kills: upTo(900), ram: upTo(3000), upgrades: owned }, 60_000);
        }
        if (mode === 'olympics' && roll() < 0.7) send('lot', mode, { best: roll() * 60, total: roll() * 300, injured: upTo(3) }, 90_000);
        const some = (key: string, n: number) => (roll() < 0.4 ? { [key]: 1 + upTo(n) } : {});
        send('time', mode, { seconds: 1 + upTo(900), fps, ...(mode === 'practice' ? { thrown: 20, ...some('closed', 20) } : { silicon: 5 + upTo(90), ...some('injured', 3) }),
          ...(mode === 'defense' ? { ...some('explosive', 9), ...some('taiko', 9), ...some('sic', 4), ...some('ricochet', 4), ...some('bonked', 90), ...some('laser', 9), ...some('xray', 9), ...some('emo', 2), ...some('lock', 2) } : {}) }, 30_000);
        if (roll() < 0.05) send('share', mode, { way: pick(['whatsapp', 'link', 'picture']) });
      }
      at += Math.floor((1 + roll() * 6) * DAY * (1 - stays / 2));
    } while (roll() < stays && at < now);
    if (at > now - DAY && last === first) continue;
    // Some are not in the table of players, as they have been erased.
    if (i % 97) rows.push([id, first, last, pick(['IL', 'DE', 'US', '']), touch, JSON.stringify(badges.filter(() => roll() < 0.3)), JSON.stringify(upgrades.slice(0, owned)), best, roll() * 60, upTo(30), release]);
  }
  // Forged ones.
  const [liar] = events[0];
  for (const [name, data] of [['time', { release: 1e9, seconds: 1e9, fps: 1e9, silicon: 1e9, laser: -5 }], ['run', { release: RELEASE, wave: 2.5, seconds: 7.25, kills: 0.1 }], ['run', { release: RELEASE }], ['run', { release: RELEASE, wave: -1e9, seconds: 0, upgrades: 1e9 }],
    ['night', { release: RELEASE }], ['night', { release: RELEASE, seconds: 1e9, kills: -4 }], ['night', { seconds: 99 }], ['lot', { best: 199.99 }], ['lot', { best: 5000 }], ['lot', { best: -3 }], ['share', {}], ['share', { way: 'pigeon' }], ['error', {}], ['visit', {}], ['time', {}], ['play', {}]] as const) {
    for (const mode of ['', 'defense', 'practice']) events.push([liar + events.length, 'f0000000-0000-4000-8000-000000000000', name, mode, JSON.stringify(data)]);
  }
  events.sort((a, b) => a[0] - b[0]);
  return { events, players: rows };
}

export function settle(sqlite: DatabaseSync, { events, players }: ReturnType<typeof crowd>) {
  const event = sqlite.prepare('INSERT INTO events (at, player, name, mode, data) VALUES (?, ?, ?, ?, ?)');
  const player = sqlite.prepare('INSERT INTO players (id, first, last, country, touch, badges, upgrades, score, metres, streak, release) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  sqlite.exec('BEGIN');
  for (const e of events) event.run(...e);
  for (const p of players) player.run(...p);
  sqlite.exec('COMMIT');
}
