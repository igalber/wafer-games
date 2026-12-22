# Wafer Games

A Three.js browser game (Vite + TypeScript, no framework). The player is the ZTT robot in an EFEM (the wafer-handling front end of a chip-making tool).

## Game brief (from the owner)

1. The robot is fed FOUPs (wafer carriers). The player clicks the FOUP to load it, then clicks to open it.
2. The player clicks a wafer and it is loaded onto the robot gripper.
3. The player swipes from the bottom upwards to toss the wafer and break it as far away as possible.
4. The wafers must have beautiful patterns.

It must work with both touch and mouse.

## Commands

- `npm run dev`: dev server (`.claude/launch.json` runs it on port 5173 as `wafer-games`)
- `npm run build`: type-check, then bundle to `dist/`. Run it before calling a change done.
- There are no automated tests or linter.

## Code map

- `src/main.ts`: scene setup, state machine, input, camera, HUD, render loop
- `src/flight.ts`: toss physics; all throw tuning constants are here and at the swipe-to-power mapping in `main.ts`
- `src/wafer.ts`: die artwork (canvas), diffraction shader, `Debris` (shattering)
- `src/robot.ts`: robot model; pose is `{ z, theta, r }`
- `src/foup.ts`: FOUP, overhead hoist, load port
- `src/fab.ts`: corridor, zones, distance marks, best marker
- `src/tween.ts`, `src/audio.ts`: awaitable tweens; synthesized sound (no audio files)

States: `busy → load → closed → open → busy → held → flying → landed → open`, and a new lot starts once all 8 wafers are used.

## Status (2026-12-22)

First playable version. Checked in a desktop browser: load, open, pick, swipe, flight, shatter, score, back to picking.
Not yet checked: finishing all 8 wafers and swapping to a new FOUP, ceiling and tool hits, sound, real touch devices, portrait layout, frame rate on phones.
Pushing to `main` deploys to https://igalber.github.io/wafer-games/ through `.github/workflows/deploy.yml`.

## Conventions and gotchas

- A hidden browser pane runs at about 1 fps, so sequences look stuck there. Wait for the hint text instead of fixed delays.

- 5 world units = 1 metre (a 300 mm wafer is 1.5 units wide). The robot stands at the origin and throws toward -Z.
- `pose.z` is the height of the blade surface. The FOUP opens toward +X, reached at `theta = π/2`.
- Animate with `await robot.move(...)` or `tween(...)`, which run on the render loop, not `setTimeout`. Set state to `busy` during sequences so input is ignored.
- Everything is procedural: no image, model or audio assets.
- All wafers share one geometry; each has its own texture and material. Shards reuse the wafer's material, so dispose of it only through `Debris.dispose()` or `Foup.dispose()`.
- The wafer shader patches Three.js shader chunks in `onBeforeCompile`; check it after upgrading `three`.
- Space or Enter performs the next step, which is handy for testing (throws are randomized).
- The best score is in `localStorage` under `wafer-games.best`.
