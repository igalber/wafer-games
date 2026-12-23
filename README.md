# Wafer Games

You are the Z-theta-T robot in an EFEM, and the fab is overrun by zombies in bunny suits.
Load a FOUP, open it, pick a patterned wafer and toss it at them. One zombie reaching the robot ends the game.
Every zombie you drop earns score and money, more the farther away it was. Spend the money between waves on load ports
(up to 4), a second arm, a laser, an X-ray flash and explosive golden wafers.

Play it at https://igalber.github.io/wafer-games/

    npm install
    npm run dev      # local development
    npm run build    # type-check and bundle to dist/

**Controls:** tap a FOUP to load it, tap again to open it, tap a wafer (or anywhere on the FOUP for the top one), then swipe toward a zombie.
The wafer goes where the swipe points, and a faster swipe flies farther. Laser and X-ray have buttons; drag while the laser burns to steer it.
Keyboard: Space or Enter performs the next step, 1 fires the laser, 2 the X-ray.

| File | What it holds |
| --- | --- |
| `src/main.ts` | Scene, waves, shop, robot actions, input, camera, loop |
| `src/balance.ts` | Wave, price, reward and weapon tuning |
| `src/flight.ts` | Toss physics and tuning constants |
| `src/wafer.ts` | Die artwork, diffraction shader, shattering |
| `src/robot.ts` | Robot model and arm kinematics |
| `src/foup.ts` | FOUP, load port and overhead hoist |
| `src/fab.ts` | Corridor, tools and distance markings |
| `src/zombies.ts` | Zombies: walking, falling, instanced drawing |
| `src/station.ts` | A load port with its hoist and FOUP supply |
| `src/weapons.ts` | Laser, X-ray, golden wafer explosion |
| `src/oht.ts` | Overhead carriers running along the ceiling |
