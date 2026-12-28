import { LASER, NIGHT, NODES, RICOCHET, SHRINK_FROM } from './balance';
import { ICONS } from './icons';

/** What the achievements ask for. The texts below use the same numbers. */
export const AT = {
  bonks: 1000,
  /** GB. */
  ram: 1024,
  sic: 4,
  blast: 4,
  xray: 5,
  litho: 12,
  killAll: 15,
  yieldWave: 5,
  /** Or a wave cleared by weapons and one wafer would do. */
  yieldTosses: 5,
  edgeMetres: 1.5,
  legacyWave: 5,
  /** Seconds of a Night Shift. */
  night: 300,
  longNight: 600,
  metres: 35,
  injured: 3,
  /** Seconds. */
  queueTime: 60,
  /** Throws in Practice without a miss. */
  flawless: 20,
  unknown: 5,
  /** Misses in a row before the hit. */
  retries: 3,
  misses: 10,
  /** Zombies still in the queue in front of the last one. */
  backlog: 6,
  /** Bonks within the window, in seconds. */
  sprint: 10,
  sprintSeconds: 20,
  /** Reached without buying anything from the storeroom. */
  debtWave: 15,
  /** Seconds from the start of a Practice session. */
  doneSeconds: 60,
  /** Pauses in one run. */
  pauses: 10,
  /** Seconds. */
  ignored: 120,
  /** After a shrink: the wave to clear with no more upgrades than these. */
  dfmWave: 10,
  dfmUpgrades: 35,
};

/** Listed only for players who know of the technology nodes, but for those that have been earned. */
export const NODE_GROUP = 'Zombie attack: nodes';

export type Badge = {
  /** Saved, so keep it stable. */
  id: string;
  group: 'Zombie attack: progress' | typeof NODE_GROUP | 'Zombie attack: skill' | 'Zombie attack: kinds' | 'Olympics' | 'Practice' | 'Hidden';
  title: string;
  /** How to get it. Not shown for a hidden one until then. */
  how: string;
  icon: string;
  /** Can no longer be earned: only those who have it see it. */
  past?: true;
  /** Shown as a hidden line until it is earned. */
  secret?: true;
};
/** The question mark of a hidden line. */
const SECRET_ICON = 'M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 18v.01';
const circle = (r: number) => `M${12 - r} 12a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0-${2 * r} 0`;

/** Also next to the nickname on the World board: a flag in the wind. */
export const EARLY = 'M6 21.5V2.5M6 4c3-1.5 5 1.5 8 .5 2-.7 3.5-.8 5-.3v9c-1.5-.5-3-.4-5 .3-3 1-5-2-8-.5';
/** A cog with eight teeth, and a star in it. */
export const COG = 'M10.42 4.26L10.64 1.69L13.36 1.69L13.58 4.26A7.9 7.9 0 0 1 16.36 5.41L18.33 3.75L20.25 5.67L18.59 7.64A7.9 7.9 0 0 1 19.74 10.42L22.31 10.64L22.31 13.36L19.74 13.58A7.9 7.9 0 0 1 18.59 16.36L20.25 18.33L18.33 20.25L16.36 18.59A7.9 7.9 0 0 1 13.58 19.74L13.36 22.31L10.64 22.31L10.42 19.74A7.9 7.9 0 0 1 7.64 18.59L5.67 20.25L3.75 18.33L5.41 16.36A7.9 7.9 0 0 1 4.26 13.58L1.69 13.36L1.69 10.64L4.26 10.42A7.9 7.9 0 0 1 5.41 7.64L3.75 5.67L5.67 3.75L7.64 5.41A7.9 7.9 0 0 1 10.42 4.26ZM12.00 7.40L13.23 10.30L16.37 10.58L14.00 12.65L14.70 15.72L12.00 14.10L9.30 15.72L10.00 12.65L7.63 10.58L10.77 10.30Z';

export const BADGES = [
  { id: 'first', group: 'Zombie attack: progress', title: 'First Silicon', how: 'Bonk your first zombie', icon: `${circle(9)}M12 3v18M3 12h18M5 7.5h14M5 16.5h14` },
  { id: 'dual-arm', group: 'Zombie attack: progress', title: 'Dual Damascene', how: 'Unlock the second arm', icon: ICONS.arm },
  { id: 'sil3', group: 'Zombie attack: progress', title: 'Safety Integrity Level 3', how: 'Own the light curtain, the protective bar and the safety mat', icon: 'M12 2l8 3v6c0 5-3.5 9-8 11c-4.5-2-8-6-8-11V5zM8.5 12l2.5 2.5 4.5-5' },
  { id: 'ram', group: 'Zombie attack: progress', title: 'High-Bandwidth Memory', how: 'Earn 1 TB of RAM in total', icon: ICONS.yield },
  { id: 'bonks', group: 'Zombie attack: progress', title: 'High-Volume Manufacturing', how: `Bonk ${AT.bonks} zombies in total`, icon: 'M3 21V10l6 4v-4l6 4V4h5v17z' },
  { id: 'owner', group: 'Zombie attack: progress', title: 'Transfer of Ownership', how: `Beat the Tool Owner in wave ${NIGHT.opens}. It opens the Night Shift`, icon: 'M9 12a5 5 0 1 0 0-.01M14 12h8M19 12v4M22 12v3' },
  { id: 'manager', group: 'Zombie attack: progress', title: 'Management Excursion', how: 'Beat the Shift Manager in wave 20', icon: 'M3 17h18M5 17v-3a7 7 0 0 1 14 0v3M10 7.5V13M14 7.5V13' },
  { id: 'auditor', group: 'Zombie attack: progress', title: 'Audit Finding: Closed', how: 'Beat The Auditor in wave 40', icon: 'M6 4h12v17H6zM9 2h6v4H9zM9 13l2.5 2.5L16 10.5' },
  { id: 'early', group: 'Zombie attack: progress', title: 'Early Adopter', how: 'Owned 30% of the upgrades of the first release', icon: EARLY, past: true },
  { id: 'cog', group: 'Zombie attack: progress', title: 'Cog of the Month Award', how: 'Owned 80% of the upgrades of the first release', icon: COG, past: true },
  { id: 'overtime', group: 'Zombie attack: progress', title: 'Overtime Approved', how: `Hold out for ${AT.night / 60} minutes in the Night Shift`, icon: `${circle(9)}M12 6v6l4 3` },
  { id: 'graveyard', group: 'Zombie attack: progress', title: 'Graveyard Shift', how: `Hold out for ${AT.longNight / 60} minutes in the Night Shift`, icon: 'M20 14.500A8.500 8.500 0 1 1 9.500 4A7 7 0 0 0 20 14.500z' },
  { id: 'full-tree', group: 'Zombie attack: progress', title: 'Fully Depreciated', how: 'Unlock every upgrade', icon: 'M3 4v17h18M7 8l5 5 3-3 5 6M20 12v4h-4' },

  { id: 'breakthrough', group: NODE_GROUP, title: 'Tech Breakthrough', how: `Clear wave ${SHRINK_FROM} without owning every upgrade`, icon: 'M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.5 3.5M15.5 15.5L19 19M19 5l-3.5 3.5M8.5 15.5L5 19' },
  { id: 'n14', group: NODE_GROUP, title: 'Die Shrink', how: `Move to ${NODES[1].name}`, icon: 'M9 9h6v6H9zM3 3l5 5M8 4v4H4M21 3l-5 5M16 4v4h4M3 21l5-5M4 16h4v4M21 21l-5-5M20 16h-4v4' },
  { id: 'pq', group: NODE_GROUP, title: 'Process Qualified', how: `Clear wave ${SHRINK_FROM} after a shrink`, icon: 'M6 9a6 6 0 1 0 12 0a6 6 0 1 0-12 0M9.5 9l2 2 3.5-3.5M8.5 14L7 22l5-3 5 3-1.5-8' },
  { id: 'dfm', group: NODE_GROUP, title: 'Design for Manufacturability', how: `After a shrink, clear wave ${AT.dfmWave} with ${AT.dfmUpgrades} upgrades or fewer`, icon: 'M3 21V5l16 16zM7 17v-4l4 4zM15 3l6 6M18 6l-6 6' },
  { id: 'respin', group: NODE_GROUP, title: 'Full Respin', how: `Go back to ${NODES[0].name}`, icon: 'M4 12a8 8 0 1 0 2.4-5.7M4 3v4h4' },

  { id: 'headshot', group: 'Zombie attack: skill', title: 'Decapsulation', how: 'Drop a zombie with a headshot: a long, fast swipe', icon: 'M4 13h16v6H4zM5 9.5L19 4M8 19v3M12 19v3M16 19v3M10 16h4' },
  { id: 'sic', group: 'Zombie attack: skill', title: 'Wide Bandgap, Wider Gaps', how: `Slice ${AT.sic} zombies with one silicon carbide wafer`, icon: ICONS.sic },
  { id: 'altic', group: 'Zombie attack: skill', title: 'Multi-Patterning', how: `Hit ${RICOCHET.bounces + 1} zombies with one AlTiC wafer`, icon: ICONS.ricochet },
  { id: 'blast', group: 'Zombie attack: skill', title: 'Rapid Thermal Process', how: `Drop ${AT.blast} zombies with one GaN wafer`, icon: ICONS.explosive },
  { id: 'plasma', group: 'Zombie attack: skill', title: 'Plasma Etch, Laser Finish', how: `Drop ${LASER.targets} plasma zombies with one laser shot`, icon: ICONS.laser },
  { id: 'xray', group: 'Zombie attack: skill', title: 'Non-Destructive Testing', how: `Drop ${AT.xray} zombies with one X-ray flash`, icon: ICONS.xray },
  { id: 'litho', group: 'Zombie attack: skill', title: 'Full-Field Exposure', how: `Drop ${AT.litho} zombies in one litho scan`, icon: ICONS.litho },
  { id: 'kill-all', group: 'Zombie attack: skill', title: 'Wafer-Level Reset', how: `Drop ${AT.killAll} zombies with one Kill All`, icon: ICONS.killall },
  { id: 'yield', group: 'Zombie attack: skill', title: '100% Yield', how: `Clear wave ${AT.yieldWave} or later without a miss, tossing at least ${AT.yieldTosses} wafers`, icon: 'M6 19L18 5M4.5 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M14.5 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0' },
  { id: 'edge', group: 'Zombie attack: skill', title: 'Edge Exclusion', how: `Drop a zombie within ${AT.edgeMetres} m of the robot, with a wafer`, icon: `${circle(9)}${circle(5.5)}` },
  { id: 'interlock', group: 'Zombie attack: skill', title: 'Triple Interlock', how: 'Trip all three safety devices in one wave, and still clear it', icon: ICONS.curtain },
  { id: 'legacy', group: 'Zombie attack: skill', title: 'Legacy Node', how: `Reach wave ${AT.legacyWave} with no more than the first upgrade`, icon: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4' },
  { id: 'bl', group: 'Zombie attack: skill', title: 'Backlog Ranking', how: `Bonk the last zombie in the queue with ${AT.backlog} or more in front of it`, icon: 'M4 6h16M4 12h16M4 18h10M18 15l2 3h-4z' },
  { id: 'wafers-only', group: 'Zombie attack: skill', title: 'No Tool of Record', how: 'Beat a boss with wafers only: no weapon fired, and no safety device touching it', icon: ICONS.toss },

  { id: 'die-shot', group: 'Olympics', title: 'Die Shot', how: `Throw past ${AT.metres} m`, icon: 'M2 9h20v7H2zM6 9v3M10 9v4M14 9v3M18 9v4' },
  { id: 'zero-defects', group: 'Olympics', title: 'Zero Defects', how: 'Finish a lot with nobody injured', icon: 'M9 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M5 21v-2a7 7 0 0 1 14 0v2' },
  { id: 'z-max', group: 'Olympics', title: 'Target Above Z Max', how: 'Hit the ceiling with a wafer', icon: 'M3 9h18M12 21V3M8 7l4-4 4 4M7 21h10' },

  { id: 'all-errors', group: 'Practice', title: 'All Alarms Acknowledged', how: 'Close every kind of error message in one session', icon: 'M5 17h14M7 17v-6a5 5 0 0 1 10 0v6M10 20h4M9 12l2 2 4-4' },
  { id: 'flawless', group: 'Practice', title: 'Six Sigma, Sample of 20', how: `Keep 100% accuracy for the first ${AT.flawless} throws of a session`, icon: ICONS.align },
  { id: 'retry', group: 'Practice', title: 'Abort, Retry, Yeet', how: `Close an error right after ${AT.retries} misses in a row`, icon: ICONS.auto },
  { id: 'unknown', group: 'Practice', title: 'Root Cause: Unknown', how: `Close ${AT.unknown} "error not exists" messages in one session`, icon: 'M12 3l10 18H2zM12 10v5M12 18v.01' },

  { id: 'sv', group: 'Zombie attack: skill', title: 'Sprint Velocity', how: `Bonk ${AT.sprint} zombies within ${AT.sprintSeconds} seconds`, icon: 'M13 2L4 14h7l-1 8 9-12h-7z' },
  { id: 'td', group: 'Zombie attack: progress', title: 'Technical Debt Collector', how: `Reach wave ${AT.debtWave} without buying anything from the storeroom`, icon: 'M4 20h16M7 20V10h3v10M14 20V6h3v14M5 7l5-3 5 3' },
  { id: 'dd', group: 'Practice', title: 'Definition of Done', how: `Close every kind of error within ${AT.doneSeconds} seconds of starting`, icon: 'M5 12l4 4 10-10M3 4h6v6H3z' },
  { id: 'er', group: 'Zombie attack: progress', title: 'Event Report Sent', how: 'Get a result onto the World board', icon: 'M4 4h16v16H4zM8 9h8M8 13h8M8 17h5' },
  { id: 'su', group: 'Hidden', title: 'Stand-up Cancelled', how: `Pause the game ${AT.pauses} times in one run`, icon: 'M7 4v16M17 4v16M7 12h10' },
  { id: 'rh', group: 'Hidden', title: 'Retrospective Held', how: 'Open the privacy page from the menu', icon: 'M4 5h16v11H9l-5 4z' },
  // One line per kind of zombie, each hidden until it has been bonked.
  { id: 'kw', group: 'Zombie attack: kinds', title: 'Unclassified Contamination', how: 'Bonk a plain zombie', icon: SECRET_ICON, secret: true },
  { id: 'kt', group: 'Zombie attack: kinds', title: 'Chemical Hazard, Class Toxic', how: 'Bonk a toxic zombie', icon: SECRET_ICON, secret: true },
  { id: 'kr', group: 'Zombie attack: kinds', title: 'Ionizing Radiation Exposure', how: 'Bonk a radiated zombie', icon: SECRET_ICON, secret: true },
  { id: 'kf', group: 'Zombie attack: kinds', title: 'Cryogenic Excursion', how: 'Bonk a frozen zombie', icon: SECRET_ICON, secret: true },
  { id: 'kp', group: 'Zombie attack: kinds', title: 'Plasma Overetch', how: 'Bonk a plasma zombie', icon: SECRET_ICON, secret: true },
  { id: 'ks', group: 'Zombie attack: kinds', title: 'ESD Event, Unreported', how: 'Bonk a shocked zombie', icon: SECRET_ICON, secret: true },
  { id: 'kx', group: 'Zombie attack: kinds', title: 'Insider Threat', how: 'Bonk a saboteur', icon: SECRET_ICON, secret: true },
  { id: 'ehs', group: 'Hidden', title: 'EHS Would Like a Word', how: `Injure ${AT.injured} people in one lot`, icon: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z' },
  { id: 'scrapped', group: 'Hidden', title: 'Scrapped at Incoming', how: 'Lose in wave 1', icon: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7' },
  { id: 'queue-time', group: 'Hidden', title: 'Queue Time Violation', how: `Hold one wafer for ${AT.queueTime} seconds of a wave`, icon: `${circle(9)}M12 6v6l4 3` },
  { id: 'fly', group: 'Hidden', title: 'Using a Fab to Kill a Fly', how: 'Use Kill All on a single zombie', icon: 'M12 8c2 0 3 2 3 5s-1 6-3 6-3-3-3-6 1-5 3-5zM9 11L4 6v6zM15 11l5-5v6zM10 8L8 4M14 8l2-4' },
  { id: 'negative-yield', group: 'Hidden', title: 'Negative Yield', how: 'Finish an Olympics lot below 0 m', icon: `${circle(9)}M8 12h8` },
  { id: 'no-repro', group: 'Hidden', title: 'Could Not Reproduce', how: `Miss ${AT.misses} throws in a row in Practice`, icon: `${circle(9)}M6 6l12 12` },
  { id: 'wont-fix', group: 'Hidden', title: "Known Issue, Won't Fix", how: `Leave an error message open for ${AT.ignored / 60} minutes`, icon: 'M4 5h16v14H4zM4 9h16M9 12l6 5M15 12l-6 5' },
  { id: 'jit', group: 'Hidden', title: 'Just-in-Time Delivery', how: 'Drop an overhead carrier on a zombie', icon: 'M2 3h20M9 3v3M15 3v3M6 10h12v9H6zM9 10V7h6v3M6 13h12M3 22h18' },
  { id: 'oht', group: 'Hidden', title: 'Overhead Costs', how: 'Drop an overhead carrier on a colleague', icon: 'M2 3h20M7 3v2M17 3v2M6 5h12v7H6zM12 14v3M10 15.5l2 2 2-2M4 21h16M4 21a2 2 0 0 1 4 0' },
] as const satisfies readonly Badge[];
export type BadgeId = (typeof BADGES)[number]['id'];

/** The hidden ones of Zombie attack. */
const HIDDEN_ZOMBIES = ['scrapped', 'queue-time', 'fly', 'jit'];
/** Those of Zombie attack, which the fresh start took back. The two for the players of the first release stay. */
export const TAKEN_BACK: readonly string[] = BADGES.filter((b) => (b.group.startsWith('Zombie attack') && !('past' in b)) || HIDDEN_ZOMBIES.includes(b.id)).map((b) => b.id);
