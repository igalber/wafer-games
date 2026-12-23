# Wafer Games

A Three.js browser game (Vite + TypeScript, no framework). The player is the ZTT robot in an EFEM (the wafer-handling front end of a chip-making tool).

## Game brief (from the owner)

Three modes, chosen from the menu:

- **Olympics**: only tossing wafers, for distance. Hitting a person in a bunny suit costs a penalty, and the body stays injured on the floor.
  Its records reward both skill and game progress: upgrades such as toss speed are meant to make throws go farther.
- **Zombie attack**: the rules below. A run is a series of progressively harder waves; upgrades are bought in a tree before each run and are permanent. There is no shop during a run.
  Upgrades of the robot and its load ports are game-wide: once bought, they count in all three modes. Weapons, special wafers and the RAM yield belong to Zombie attack only; Olympics and Practice must never have them.
- **Practice**: only dummy wafers (carbon fiber calibration wafers), thrown at moving targets: WinForms error messages ("Database Error", "Alignment Failed", "Host Error", "unhandled exception", "unknown error").

1. The robot is fed FOUPs, each with a single type of wafer. The player chooses which type to bring next; special types are scarce. The player clicks a FOUP to load it, clicks to open it, clicks a wafer to put it on the gripper, and swipes up to toss it.
   With the second arm, each click still loads one wafer, from the clicked FOUP. The top arm's wafer is always tossed first; the lower one is a reserve.
2. Zombies in bunny suits walk toward the robot. A single one reaching it is game over. They spawn progressively more. The progress of the wave is always shown ("5/10 bonked").
3. Each zombie hit is positive score, and earns improvement points for the tree. The points have a semiconductor theme: RAM, in GB.
   The tree is a web that starts as a single node. Unlocking a node reveals the next three; unreachable nodes stay hidden, so that the player is curious about what comes next.
   Each node is a new feature or an improvement of one. What it holds:
   - load ports: more ports (up to 4), faster hoist, automatic loading
   - robot: arm speed, toss speed, second arm, aim correction, more RAM per run
   - special wafers: explosive (and a bigger blast), ricochet, silicon carbide (pierces), cryo (slows)
   - weapons: laser (short burst, long reload), X-ray (very short burst, longer reload, wide hit zone), lithography scanner (hits several zombies one by one)
4. Every 10th wave is a boss fight. The zombies are cartoonish and differ by fab hazard: toxic (chemicals), radiated, frozen, plasma, shocked.
5. The wafers must have beautiful patterns.
6. OHT carriers run back and forth overhead for atmosphere, and rotating beacons throw red light around the fab in Zombie attack. Low-detail tool corridors on both sides make the fab look huge.

It must work with both touch and mouse.

## Commands

- `npm run dev`: dev server (`.claude/launch.json` runs it on port 5173 as `wafer-games`)
- `npm run build`: type-check, then bundle to `dist/`. Run it before calling a change done.
- There are no automated tests or linter.

## Code map

- `src/main.ts`: shell: menu, pause, choosing the mode, passing input and time to it, render loop
- `src/stage.ts`: renderer, scene, camera, the `Mode` interface, picking and swipe helpers
- `src/cell.ts`: `Cell`, used by every mode: the robot with its load ports, `pick` and `toss`; its `reset()` applies the game-wide upgrades
- `src/defense.ts`: Zombie attack: waves, zombies going down, HUD
- `src/olympics.ts`: Olympics: throw sequence, following camera, scoring; `src/crew.ts`: the people in it
- `src/practice.ts`: Practice: endless; `src/dialogs.ts`: its targets (`MESSAGES`, `LANES`, `DRIFTS`)
- `src/aim.ts`: camera position, tapping ports and wafers, swipe heading and aim line, shared by Zombie attack and Practice
- `src/suit.ts`: bunny suit geometry; `crew.ts` uses all of it, `zombies.ts` only the body and limbs
- `src/balance.ts`: wave plan, zombie kinds, rewards, the upgrade web (`WEB`, nodes adding levels to `TRACKS`) and what each level does; `ZOMBIES_ONLY` lists the tracks that do not count in the other modes
- `src/lots.ts`: what the FOUPs bring: stock of special FOUPs, the order for the next free port and its buttons
- `src/progress.ts`: saved RAM and unlocked nodes; `src/tree.ts`: the web screen (layout, icons, pan and zoom)
- `src/flight.ts`: toss physics; each mode has its own launch pitch (`LOFTED`, `FLAT`); the swipe-to-power mapping is in `stage.ts`
- `src/wafer.ts`: die artwork (canvas), diffraction shader, `Debris` (shattering)
- `src/robot.ts`: robot with one or two arms; pose is `{ z, theta, r0, r1 }`
- `src/station.ts`: a load port that supplies itself with FOUPs; `src/foup.ts`: FOUP, hoist and port models
- `src/zombies.ts`: `Zombies` (the horde) and `Zombie`, bosses included; one `InstancedMesh` per body part plus an outline, and per piece of hazard `GEAR`
- `src/alarm.ts`: red beacons; `src/splat.ts`: goo; `setMood` in `stage.ts` dims the lights for Zombie attack
- `src/weapons.ts`: laser, X-ray, litho scanner, explosions
- `src/fab.ts`: the corridor that is played in, zones, distance marks
- `src/bays.ts`: `Bays`, the tool corridors to the left and right: scenery only, low detail, instanced; shown in every mode and updated by `main.ts`
- `src/oht.ts`: background overhead carriers (`Traffic`), instanced
- `src/share.ts`: share buttons, in the menu and on the game-over panel; they share the `og:url` address
- `src/tween.ts`, `src/audio.ts`: awaitable tweens; synthesized sound (no audio files)

Zombie attack phases: `tree → ready → wave → cleared → wave …`, then `over → tree`. The tree is only there; the other modes pick up what was bought when they start. The first wave starts when the first wafer is picked.
Each station has its own state, `empty → busy → load → closed → open`, independent of the robot, so FOUPs can be prepared while it works.
An `empty` port keeps asking its `supply` for a lot. In Zombie attack that is `lots.take()`, which waits for the player's order once a special wafer is unlocked, and is plain silicon before that.

## Status (2026-12-23)

All three modes, menu and pause. Checked in headless Chromium at 1280x720 and 390x844: load, open, pick, mouse and touch swipes, kills, tree, all upgrades, game over, restart, switching modes, pause and resume.
Scripted players who buy the cheapest upgrade first go from about wave 4 in the first run to wave 15-20 with the full tree, which took about 14 runs in the latest check. They have beaten the bosses of waves 10 and 20, and many runs end in those waves.
A first run lasts 1 to 3 minutes, the longest ones about 17.
Olympics and Practice were checked with no upgrades, with the second arm, and with all of them.
In Practice, scripted throws hit, miss and count correctly; how hard it is for people is not known.
Not yet checked: sound, real touch devices, frame rate on phones, balance with real people.
Pushing to `main` deploys to https://igalber.github.io/wafer-games/ through `.github/workflows/deploy.yml`.

## Conventions and gotchas

- A hidden browser pane runs at about 1 fps, so sequences look stuck there. Wait for the hint text instead of fixed delays.

- 5 world units = 1 metre (a 300 mm wafer is 1.5 units wide). The robot stands at the origin and throws toward -Z.
- `pose.z` is the height of the blade surface. The FOUP opens toward +X, reached at `theta = π/2`.
- Animate with `await robot.move(...)` or `tween(...)`, which run on the render loop, not `setTimeout`. `reset()` calls `cancelTweens()`, which abandons every waiting sequence, so sequences must only wait on tweens.
- Stations are rotated groups that share one local frame, with the FOUP on the -X side.
- A mode owns everything under its `root`. `stop()` must leave nothing running or on screen; modes may share the tween list because only one is active.
- In Zombie attack the camera sits just under the hoist rails (y 8.2); higher, and the rails cover the ports.
- People and zombies are 4.95 units tall; in Zombie attack throws are kept low so they never pass over a head.
- Everything in the game is procedural: no image, model or audio assets. The one image, `public/preview.jpg`, is a staged screenshot for the link preview (`og:` tags in `index.html`, which hold the absolute site address).
- Wafer geometry, textures and materials are painted once and shared by all lots; never dispose of them. Shards own only their geometry.
- Olympics counts a lot as 8 throws, whichever ports the wafers come from. There the aligner steers past people (`SWERVE`) instead of toward a target.
- Dummy wafers do not break: they land as a `Debris` of one piece.
- The wafer shader patches Three.js shader chunks in `onBeforeCompile`; check it after upgrading `three`.
- Every node of `WEB` has three nodes after it or none. Its place on screen is computed, so nodes can be moved around in the code freely.
- Space or Enter performs the next step (tosses aim themselves), 1 fires the laser, 2 the X-ray, 3 the litho scanner.
- In dev builds `window.game` (Zombie attack), `window.olympics` and `window.practice` expose the state and `update(dt)`, so a script can play faster than real time. Await a few microtasks between updates so the async sequences advance.
- `localStorage`: `wafer-games.progress` (RAM and unlocked node ids; keep the ids in `WEB` stable), `wafer-games.best-score` (Zombie attack), `wafer-games.best` (Olympics, metres) and `wafer-games.best-streak` (Practice).
