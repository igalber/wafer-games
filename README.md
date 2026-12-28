# Wafer Games

You are the Z-theta-T robot in an EFEM. Load a FOUP, open it, pick a patterned wafer and toss it down the fab.

- **Zombie attack:** zombies in bunny suits come in ever harder waves, and one reaching the robot ends the run. They differ by fab hazard (toxic, radiated, frozen, plasma, shocked), and every 10th wave is a boss fight, every 5th from wave 20 on. Every zombie and every wave
  earns RAM, which you spend before the next run on a permanent upgrade web that reveals itself as you unlock it: load ports, robot, special wafers, weapons and safety barriers.
  FOUPs of special wafers and supplies for the weapons are bought in advance in the storeroom, up to a quota. They are yours for good; each works once per run.
  **Night Shift** is a second kind of run, open to whoever has beaten the boss of wave 10: one endless wave that only gets worse, with surges, short lulls and a boss every two minutes. What counts is the time survived. It has its own high scores and its own list on the World board.
- **Olympics:** your score is how far away the wafer shatters. Hit one of the people working in the fab and the throw scores nothing,
  the lot loses 20 m, and they stay hurt on the floor.
- **Practice:** throw carbon fiber dummy wafers at drifting error messages. They speed up with every hit in a row. There is no way to lose.

Upgrades of the robot and its load ports count in every mode. Weapons, special wafers and safety barriers are for Zombie attack only.

There are 40 **achievements**, seven of them hidden, and two that only players of the first release could earn. The menu lists them.

**High scores** in the menu lists the ten best results of each mode and of the Night Shift, and in a second tab every finished zombie run. They are kept in the browser, and go along with the sync link: the ten best runs and up to fifteen of the newest.

When a run or a lot ends, **Share your result** makes a picture with your score, your high score and the game's address. On a phone, the WhatsApp button sends the picture itself through the share menu; on a computer it copies the picture, to be pasted into the chat.

Play it at https://wafer-games.pages.dev/

**Install the game** in the menu puts it on the home screen or the desktop as an app (a PWA), which also plays offline. The button shows where the browser can install: Chrome and Edge on Android and computers. On iPhones it explains how.
Offline there are no counters, sync or reports.

    npm install
    npm run dev      # local development
    npm run build    # type-check and bundle to dist/
    npm test         # unit and browser tests, on Windows with a graphics card; once before: npx playwright install chromium
    npm run test:fast  # the most important ones, without a graphics card

**Open TFS** in the menu reports a bug or an idea: `functions/api/report.ts`, a Cloudflare Pages function, opens a GitHub issue labelled `player-report`.
It needs the secret `GITHUB_TOKEN` in the Pages project: a fine-grained token for this repository only, with read and write access to Issues and nothing else.
`npm run dev` does not run the function, so sending fails there.

**Play statistics:** `/stats` on the site shows who played what, in charts and with a summary of what stands out: where runs end and how hard each wave is, what players do after losing, how they progress from run to run, who uses which weapon, who stays and when they play, and also players, time per mode, the wave runs end in, how long runs and progress take, weapons used, wafers tossed by type, zombies bonked, workers hit, achievements, upgrades, frame rates, loading times, countries and errors.
`functions/api/diagnostics.ts` stores them in a Cloudflare D1 database. To set it up, once:

1. In Cloudflare, create a D1 database, for example `wafer-games`. It needs no tables; they create themselves.
2. In the Pages project, under Settings > Bindings (Production), add a D1 binding named `DB` to it.
3. Under Variables and Secrets, add the secret `STATS_KEY`: a long random password, which `/stats` asks for.
4. Deploy again, as bindings only count from the next deployment.

**Sync:** a player who presses **Create sync link** in the options gets a secret link. Every device that opens it shares the progress, options and nickname (English letters, without slurs and curses).
`functions/api/save.ts` keeps the saves in the same database, so the binding `DB` is all it needs. They are encrypted on the device with the key in the link, which is never sent to the server:
without the link nobody can read a save, and a lost link cannot be recovered. A save that is not used for a year is erased. A day takes 15,000 requests and 200 new links, within Cloudflare's free plan; deleting a save always works.
Before a link takes over, the game keeps a backup of the progress in that browser, and the options have a button to go back to it.

**World board:** a tab of the high scores that shows the best score, longest Night Shift and longest throw of players to everyone, by week (from Monday, UTC) and of all time, with their name and flag.
Entering a nickname joins it, which the options say next to it; a switch below it opts out and erases the results. The button **World board** in the menu leads to it. Under each result, whoever has not joined is invited, and can enter a nickname and join right there.
It is in the same database, and needs one more secret in Cloudflare Pages: `TICKET_KEY`, a long random text (`openssl rand -hex 32`), which nobody ever has to type. Without it the board takes no results.
The server checks names, and refuses results that the game cannot give. When a run begins, it gives the game a signed ticket with the time, and refuses a result without one, or one that came faster than the zombies walk in.
Players who have not joined get tickets too: the server checks their best results and signs a receipt (`functions/api/receipt.ts`), which the browser keeps, and joining sends. Nothing is stored before that.
Results from before these receipts are included once, and marked for the owner; `TICKETS_SINCE` in `src/world.ts` must not be before the release with them.
So changing the saved scores in a browser gets nobody on the board. Still, it cannot prove that a result was played: the game runs on the player's device.
At `/stats`, below the statistics, you can hide a player, or take a single result off the board and put it back. A box shows only those with results from before the tickets. Results that look forged come first there, with the reason: too many points, unusually fast, or farther than scripted players ever got. That is a hint, no proof, and nothing is refused for it. A day takes 700 results. When a player links two devices that are both on the board, their results are put together, 30 times a day at most. What is stored, and for how long, is in `privacy.html`; keep that page true.

Set the binding and the secrets for Production only, not for Preview. Cloudflare keeps every deployment online under its own address, with the functions and secrets it was made with,
so after a security fix or a new secret, delete the older deployments in the Pages project.

Players are a random id per browser, so one person on two devices counts twice. No IP address, name or typed text is stored.
Only the public address counts; browsers that send Global Privacy Control, those with the key saved, and those where the player has turned **Play statistics** off in the options, do not.
Events are kept for 13 months. A day takes 8,000 of them and 1,500 new players. The page shows how full the statistics are; once they are, new events are refused until older ones are deleted.

**Controls:** tap a FOUP to load it, tap again to open it, tap a wafer, then swipe up to toss. A faster swipe flies farther.

- Zombie attack and Practice: the wafer goes where the swipe points. In Zombie attack weapons have buttons. After the laser or X-ray button, tap (or drag and let go) where it should fire.
- Olympics: a longer swipe flies higher.
- Escape pauses, and goes on. In Zombie attack Q, W, E, R and T order the next FOUP, and 1 to 5 are the weapons: laser, X-ray, litho scanner, chill and Kill All. EMO and target lock have only their buttons. There are no other keys.
- **Options** in the menu: nickname and flag, syncing devices, volume (Mute, on the menu, is kept for each device), hiding the tips, the camera for a phone held upright (on touch devices only), a cheat code, turning off the play statistics, starting over, deleting all data, and the build number.

| File | What it holds |
| --- | --- |
| `src/boot.ts` | Loading screen, then starts the game |
| `src/main.ts` | Menu, pause, choosing the mode, loop |
| `src/stage.ts` | Renderer, scene, camera, what a mode is |
| `src/storage.ts`, `src/dom.ts` | Everything that is kept in the browser, also with several tabs open; small helpers for the page |
| `src/cell.ts` | The robot with its load ports and upgrades, used by every mode |
| `src/lots.ts` | What the FOUPs bring, and the buttons that order them |
| `src/defense.ts`, `src/toss.ts`, `src/trigger.ts` | Zombie attack; its wafers from the toss to the floor; aiming and firing its weapons |
| `src/olympics.ts` | Olympics |
| `src/practice.ts`, `src/dialogs.ts` | Practice and its error messages |
| `src/stroll.ts` | Zombies that wander behind the first menu |
| `src/aim.ts` | Camera, tapping and swipe aim shared by Zombie attack and Practice |
| `src/crew.ts` | The people in Olympics |
| `src/suit.ts` | Bunny suit model |
| `src/toon.ts`, `src/figure.ts` | The cartoon style of everything; what zombies and people add to it |
| `src/balance.ts` | Waves, rewards, the upgrade tree and weapon numbers |
| `src/progress.ts`, `src/tree.ts`, `src/storeroom.ts` | Saved progress, the upgrade screen and the storeroom |
| `src/fresh.ts` | The fresh start that came with the storeroom, once on each device |
| `src/cheats.ts` | What the cheat codes do |
| `src/options.ts`, `src/settings.ts` | The options and where they are saved |
| `src/names.ts` | The rules for nicknames |
| `src/sync.ts`, `src/save.ts`, `functions/api/save.ts` | Syncing devices with a secret link; what is in a save, and its encryption; the server side |
| `src/badges.ts`, `src/achievements.ts` | The list of achievements; earning and showing them |
| `src/icons.ts`, `src/formula.ts` | Line drawings; formulas and units in titles |
| `src/scores.ts` | Saved high scores and finished runs, and the dialog that lists them |
| `src/board.ts`, `src/world.ts`, `src/countries.ts` | The World board; its rules for both sides; the flags |
| `functions/api/board.ts`, `functions/api/ticket.ts`, `functions/api/receipt.ts`, `functions/api/moderate.ts` | The server side of the board; its signed tickets, and receipts for those who are not on it; hiding players and single results, with hints at forged results |
| `src/flight.ts` | Toss physics and tuning constants |
| `src/wafer.ts` | Die artwork, diffraction shader, shattering |
| `src/robot.ts` | Robot model and arm kinematics |
| `src/foup.ts` | FOUP, load port and overhead hoist |
| `src/fab.ts` | Corridor, tools and distance markings |
| `src/tools.ts`, `src/bays.ts` | The tools; the corridors to the left and right |
| `src/zombies.ts` | Zombies: walking, falling, instanced drawing |
| `src/hatch.ts` | The tiles that open for zombies in the floor and the ceiling |
| `src/alarm.ts`, `src/splat.ts` | Red warning beacons; goo |
| `src/station.ts` | A load port with its hoist and FOUP supply |
| `src/weapons.ts` | Laser, X-ray, litho scanner, chill, Kill All, explosions |
| `src/guards.ts` | Light curtain, protective bar, safety mat and ionizer |
| `src/share.ts`, `src/card.ts` | Share buttons; the picture of a result |
| `src/report.ts`, `functions/api/report.ts` | The Open TFS dialog; the server side that opens the issue |
| `src/diagnostics.ts`, `functions/api/diagnostics.ts` | Sends the play statistics; stores them |
| `functions/upkeep.ts`, `functions/sums.ts` | How much of the statistics is kept, and erasing; summing them up |
| `src/totals.ts`, `functions/api/totals.ts` | The counters of all players on the menu; the server side that sums them up |
| `functions/shared.ts` | The public address, the tables and the daily limits |
| `src/install.ts`, `src/worker.js`, `public/manifest.webmanifest` | Installing the game as an app; the service worker that keeps it for playing offline; its name and icons |
| `public/_headers` | Security headers |
| `stats.html`, `src/stats.ts`, `src/insights.ts`, `src/charts.ts` | The page that shows them; what it works out from the numbers; its charts |
| `src/oht.ts` | Overhead carriers running along the ceiling |
| `src/tween.ts`, `src/audio.ts` | Animations that can be waited for; synthesized sound |
