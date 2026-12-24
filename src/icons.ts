import type { TrackId } from './balance';

/** 24 x 24 line drawings of the upgrades. Some achievements use them too. */
export const ICONS: Record<TrackId, string> = {
  port: 'M4 20h16M7 20V8h10v12M7 11h10M7 14h10M7 17h10M10 8V5h4v3',
  hoist: 'M3 4h18M9 4v5M15 4v5M7 9h10v6H7zM12 17v4M9 19l3 3 3-3',
  auto: 'M20 12a8 8 0 1 1-2.5-5.8M18 2v5h-5M9 12l2 2 4-4',
  servo: 'M5 20h6M8 20v-6M8 14l5-7M13 7l6 3M8 14m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M13 7m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  toss: 'M9 12a6 3 0 1 0 12 0a6 3 0 1 0-12 0M2 8h6M1 12h5M2 16h6',
  arm: 'M12 21v-7M12 14L6 9M12 14l6-5M6 9V3M18 9V3M4 3h4M16 3h4M8 21h8',
  align: 'M12 12m-6 0a6 6 0 1 0 12 0a6 6 0 1 0-12 0M12 2v6M12 16v6M2 12h6M16 12h6',
  yield: 'M4 7h16v9H4zM7 16v3M11 16v3M15 16v3M8 10v3M12 10v3M16 10v3',
  explosive: 'M12 2l2 6 5-3-2 5 5 2-5 2 2 5-5-3-2 6-2-6-5 3 2-5-5-2 5-2-2-5 5 3z',
  blast: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
  ricochet: 'M3 5l6 13 5-10 6 9M20 11v6h-6',
  sic: 'M12 2l8 7-8 13L4 9zM4 9h16M9 9l3 13 3-13',
  taiko: 'M3 21C1 12 6 5 18 5M14 1l4 4-4 4M13 17a4 2.5 0 1 0 8 0a4 2.5 0 1 0-8 0M15.5 17a1.5 0.8 0 1 0 3 0a1.5 0.8 0 1 0-3 0',
  mask: 'M2 20h20M2 5l8 14 8-9M18 15v-5h-5',
  taikomask: 'M2 20h20M2 5c5 1 8 6 8 14c1-6 4-9 9-10M16 5l4 4-5 3',
  cryo: 'M12 2v20M3.5 7l17 10M20.5 7l-17 10M9 3l3 3 3-3M9 21l3-3 3 3',
  laser: 'M2 9h7v6H2zM9 12h13M18 8l4 4-4 4',
  xray: 'M3 10h5v4H3zM8 10L21 3M8 14l13 7M12 12h9',
  curtain: 'M4 3v18M20 3v18M4 6h16M4 10h16M4 14h16M4 18h16',
  bar: 'M4 21V8M20 21V8M2 9h20v5H2zM8 9l-3 5M14 9l-3 5M20 9l-3 5',
  mat: 'M6 8h12l4 11H2zM12 2l-2 4h4l-2 4',
  killall: 'M5 11a7 7 0 1 1 14 0v4h-3v4H8v-4H5zM9 10v2M15 10v2M11 19v-3M13 19v-3',
  ionizer: 'M2 4h20v4H2zM6 11v3M12 11v3M18 11v3M9 16v3M15 16v3M7.5 17.5h3M13.5 17.5h3',
  litho: 'M7 2h10v4H7zM9 6L5 19M15 6l4 13M3 19h18v3H3zM12 9v7',
};
