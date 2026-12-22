# Wafer Games

You are the Z-theta-T robot in an EFEM. Load a FOUP, open it, pick a patterned wafer and toss it down the fab.
Your score is how far away it shatters.
People in bunny suits work along the corridor. Hit one and the throw scores nothing, the lot loses 20 m, and they stay hurt on the floor.

Play it at https://igalber.github.io/wafer-games/

    npm install
    npm run dev      # local development
    npm run build    # type-check and bundle to dist/

**Controls:** tap the FOUP to load it, tap again to open it, tap a wafer, then swipe up to toss.
Swipe speed sets power, length sets height, and direction sets aim. Space or Enter also performs the next step.

| File | What it holds |
| --- | --- |
| `src/main.ts` | Scene, game states, input, camera |
| `src/flight.ts` | Toss physics and tuning constants |
| `src/wafer.ts` | Die artwork, diffraction shader, shattering |
| `src/robot.ts` | Robot model and arm kinematics |
| `src/foup.ts` | FOUP, load port and overhead hoist |
| `src/fab.ts` | Corridor, tools and distance markings |
| `src/crew.ts` | People in bunny suits: walking, working, getting hurt |
| `src/oht.ts` | Overhead carriers running along the ceiling |
