# RGB Fighters combat implementation report

The shared 60 Hz match runs locally for offline modes and in Node for online matches. The roster has 14 fighters, 20 normals per fighter, 42 directional specials and 92 distinct strings. The command tables below describe this revision. The in-game list always reads the live move definitions.

## Controls

| Action | P1 keyboard | Local P2 | Xbox | PlayStation |
|---|---|---|---|---|
| Left / right | A / D | ← / → | D-pad or left stick | D-pad or left stick |
| Jump / crouch | W / S | ↑ / ↓ | Up / down | Up / down |
| Block | P | 6 | RT | R2 |
| 1 · High punch | O | 7 | Y | Triangle |
| 2 · Low punch | I | 8 | X | Square |
| 3 · High kick | L | 9 | A | Cross |
| 4 · Low kick | K | 0 | B | Circle |
| Forward throw | [ | ] | RB | R1 |
| Combo breaker | Enter | 5 | LT | L2 |
| Move List | Escape or Move List | Same | Menu | Options |

The first connected standard gamepad controls the local player, including when assigned to the right side online. Local P2 remains keyboard-only. Stock layouts update automatically. Custom layouts keep their assigned buttons. Old punch, kick, first special and second special bindings migrate to 1–4. Existing duplicate bindings can leave an action unbound. Check Settings after migrating. Menu is reserved. In a match, Move List sits beside Settings and shows current attack bindings and relative directions. Pin up to five moves per match with the pin button or A on Xbox. Fatal Errors cannot be pinned. Left/right switches tabs, up/down scrolls and Page Up/Down or the right bumper switches local players.

F means toward the opponent, B means away, D means down and J means airborne. A two-direction command like FB1 means forward, back, then 1. F3 means forward and 3 together. Release down between taps for DD. Use D1 for a high uppercut, D2 for the body poke, D4 for the ankle poke and B4 for sweep. Down + jump drops through a platform. Attack button names do not determine the required guard.

## Specials and starting strings

| Fighter | Special moves | Strings |
|---|---|---|
| Red | Fireball `BF2` · Blazing dash `BF4` · Flame halo `DB1` | `1,1,2` · `F3,3` · `F2,F1` · `2,1,4` · `2,1,1` · `B1,2,3` · `B2,4` · `3,1,2` · `3,3,3` · `1,2,3,4` |
| Blue | Ice ball `BF2` · Glacial orb `DF2` · Snowflake `DB1` | `1,2,3` · `F1,1,4` · `B2,2` · `4,3` · `F3,1` · `2,2` |
| Green | Poison drain `BF2` · Regenerate `DD2` · Toxic arc `DB1` | `2,4,1` · `F1,3` · `B1,4` · `4,2,3` · `F2,2` · `1,4,1` |
| Black | Void seal `BF2` · Charged void `DB1` · Time bend `DD4` | `1,2,4` · `1,2,2` · `B2,3` · `F2,1,2` · `3,4` · `B1,1` · `2,3,4` |
| White | Low light `BF4` · Light drop `DB1` · Triple ray `BF2` | `1,1,3` · `F1,2` · `B1,3` · `2,4,4` · `2,4,2` · `F3,2` · `4,1` |
| Purple | Amplify `BF2` · Overdrive `DD3` · Psychic roll `BF4` | `1,3` · `2,1,2` · `4,4` · `F1,4` · `B1,3,4` · `F2,3` |
| Yellow | Lightning tether `BF2` · Reflect `DB2` · Rising current `DF4` | `1,1,4` · `F1,2,3` · `B1,1,2` · `F3,4` · `2,3` · `3,1` |
| Orange | Scatter shot `BF2` · Blast jump `DD2` · Harpoon / pull `FB1` | `2,2,3` · `F2,4` · `B2,1` · `3,2` · `1,4,3` · `F1,4,2` |
| Gray | Gale `BF2` · Orbit hammer `DF2` · Stone peak `DB4` | `2,4,3` · `F2,1` · `B2,1,4` · `3,3` · `F1,1,2` · `1,2` |
| Brown | Earth shift `BF3` · Stone skin `DD2` · Mimic `BF2` | `1,2,1` · `B1,4,3` · `F3,3,2` · `4,2` · `F2,3,3` · `2,4` |
| Pink | Eight points `BF2` · Counter `DB2` · Mark / return `DD4` | `1,4,2` · `2,1,3` · `F1,1,3` · `B1,2` · `4,1,4` · `4,1,2` · `F2,4,1` |
| Transparent | Burrow `DF1` · Ground pound `DD2` · Weaken `BF2` | `B2,1,2` · `F1,4,4` · `1,3,2` · `F3,1,4` · `2,3,3` · `B1,2,4` |
| Monochrome | Tracking missile `BF2` · Null wave `DB4` · Long throw `DF2` | `F2,2,3` · `3,1,4` · `B2,4,3` · `1,1,1` · `2,1` · `4,2,1` |
| Rainbow | Prism turret `BF2` · Call ally `DD2` · Prism grenade `DB1` | `1,3,3` · `F3,4,2` · `B1,1,3` · `4,1,3` · `2,2,4` · `2,2,2` · `F1,3,4` |

Hold the last attack button of Black's DB1 to build damage indefinitely. Walk at 40% speed or jump while charging and release to fire the number shown. Hold Yellow's BF2 to delay the yellow shot, or hold DB2 to keep Reflect active. Green's DD2 restores one HP after one second and one every 30 frames thereafter until released or full. Hold Transparent's DF1 to extend the burrow. Orange fires four pellets per shot for 5 damage each before status modifiers. Scatter shot starts in 14 frames and Blast jump in 11. After Orange connects with FB1, repeat FB1 to pull and stun for 120 frames. The pull bypasses the cooldown and leaves the original shot timer running. Pink places a marker and repeats DD4 after it arms to return and burst. Brown takes a copied form with five points of temporary protection. Rainbow can summon one independent 15-HP ally even as the final team ladder boss. Summons do not count toward a team's survival. Monochrome and Rainbow retain 120 and 150 HP and enhanced normal damage. The mirrored palette, gradients and translucency remain distinct.

### Balance choices

D2 is the quickest strike at 6 frames, +10 on hit and -5 on block. Normal attacks and string follow-ups gained 10 units of reach. Forward throws catch grounded stun, freeze, standing block and crouch block. Duck without blocking to evade a throw. They deal 9 damage on landing, or 13 for Monochrome and 17 for Rainbow. On a confirmed hit or block, ordinary links and special cancels can start on the next simulation tick. Deliberate gaps still apply. Red's unblockable dash travels for up to 25 frames. Purple's low roll and Brown's phase can reach the opposite wall. Traveling attacks enter recovery on contact or at the wall. Gray can move during Orbit hammer. Monochrome charges a 190-unit throw and deals damage on landing.

Red, Black, White, Pink and Rainbow have a 50/50 choice on the third hit. Hammer drop hits overhead and Leg reap hits low. Both start in 12 frames. Block standing for Hammer drop or crouching for Leg reap.

Each fighter except Red has one popup string. Red retains grounded strings and can launch from a dash, wheel kick or uppercut. To practice a juggle on flat ground, try Blue's 1,2,3 and tap 1 as the opponent comes down. An early follow-up can be buffered during flight. Opponents pass through platforms above the launch level while juggled. The camera zooms out to keep both the highest fighter and the ground visible while the HUD stays at a fixed size.

Only Rainbow, Transparent and Monochrome can select their matching bosses online and in the signed-in offline slot. These accounts have all ten achievements. Angel, Server Owner, Sebas, Austin7 and Jinxy can select all 11 regular colors, including Brown and Pink. These checks use exact usernames. A guest or dummy uses the regular roster with the signed-in account's unlocks. Each friend chooses their own unlocked fighter.

Local and online team ladders pit both teammates against Transparent and Monochrome in battle 9. Battle 10 starts against Rainbow alone on Hard difficulty. His AI favors Call Ally at range. Clearing all ten battles on any difficulty earns Team Ladder for the signed-in local player or both online friends. The ladder boss does not award Rainbow Slayer.

During Checkmate, tap Duck five times within two seconds to grant Second Chance (Mercy). Each opposing fighter returns with 1 HP. Each player can grant Mercy once per match. On every difficulty, a CPU team has a single 5% chance to grant Mercy at an eligible Checkmate.

## Red frame reference

Each row describes one hit. Startup counts the input tick as frame 1 and gives the first active frame. Active includes that frame. Recovery starts after the final active frame. Hit and block are signed advantages on first contact, including time spent down for knockdowns. Positive values mean Red acts sooner. Damage is before scaling. Cancel means the move can cancel into an available special on hit or block.

| String | Hit | Input | Type | Damage | Startup | Active | Recovery | Hit | Block | Cancel |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---|
| 1,1,2 | High punch | 1 | High | 3 | 7 | 2 | 10 | +5 | -2 | Yes |
| 1,1,2 | Double jab | 1 | Mid | 3 | 7 | 2 | 11 | +6 | -2 | Yes |
| 1,1,2 | Blast fist | 2 | Mid | 9 | 11 | 4 | 20 | +21 KD | -11 | No |
| F3,3 | Front kick | F3 | Mid | 6 | 14 | 4 | 16 | +5 | -6 | Yes |
| F3,3 | Cartwheel | 3 | Overhead | 10 | 18 | 5 | 22 | +18 KD | -13 | No |
| F2,F1 | Driving fist | F2 | Mid | 6 | 13 | 3 | 16 | +5 | -5 | Yes |
| F2,F1 | Palm thrust | F1 | Mid | 6 | 10 | 3 | 15 | +5 | -3 | No |
| 2,1,4 | Low punch | 2 | Low | 5 | 11 | 3 | 14 | +4 | -4 | Yes |
| 2,1,4 | Rib strike | 1 | Mid | 4 | 9 | 3 | 13 | +4 | -3 | Yes |
| 2,1,4 | Leg reap | 4 | Low | 7 | 12 | 4 | 19 | +22 KD | -10 | No |
| 2,1,1 | Low punch | 2 | Low | 5 | 11 | 3 | 14 | +4 | -4 | Yes |
| 2,1,1 | Rib strike | 1 | Mid | 4 | 9 | 3 | 13 | +4 | -3 | Yes |
| 2,1,1 | Hammer drop | 1 | Overhead | 7 | 12 | 4 | 19 | +22 KD | -10 | No |
| B1,2,3 | Backfist | B1 | High | 5 | 9 | 3 | 13 | +4 | +1 | Yes |
| B1,2,3 | Hook | 2 | High | 5 | 8 | 3 | 12 | +5 | +1 | Yes |
| B1,2,3 | Heel drop | 3 | Overhead | 9 | 20 | 4 | 21 | +20 KD | -12 | No |
| B2,4 | Hammer fist | B2 | Overhead | 7 | 21 | 3 | 19 | +4 | -10 | Yes |
| B2,4 | Heel sting | 4 | Low | 4 | 10 | 3 | 15 | +1 | -6 | Yes |
| 3,1,2 | High kick | 3 | High | 7 | 13 | 4 | 17 | +6 | -5 | No |
| 3,1,2 | Rib strike | 1 | Mid | 4 | 9 | 3 | 13 | +4 | -3 | Yes |
| 3,1,2 | Palm thrust | 2 | Mid | 6 | 10 | 3 | 15 | +5 | -3 | No |
| 3,3,3 | High kick | 3 | High | 7 | 13 | 4 | 17 | +6 | -5 | No |
| 3,3,3 | Turning kick | 3 | High | 5 | 10 | 3 | 14 | +6 | -4 | No |
| 3,3,3 | Thrust kick | 3 | Mid | 8 | 11 | 4 | 18 | +6 | -8 | No |
| 1,2,3,4 | High punch | 1 | High | 3 | 7 | 2 | 10 | +5 | -2 | Yes |
| 1,2,3,4 | Rib strike | 2 | Mid | 4 | 9 | 3 | 13 | +4 | -3 | Yes |
| 1,2,3,4 | Turning kick | 3 | High | 5 | 10 | 3 | 14 | +6 | -4 | No |
| 1,2,3,4 | Axe drop | 4 | Overhead | 9 | 16 | 4 | 21 | +20 KD | -12 | No |

- **1,1,2** ends with a punch and a backward roll. On an uninterrupted sequence against a full-health normal opponent the hits deal 3, 2 and 6 for 11 total.
- **F3,3** finishes with an overhead cartwheel and grounded knockdown. The two hits deal 14 total before any character modifiers.
- **F2,F1** finishes with a standing palm push. The two hits deal 11 total.
- **2,1,4** ends low and **2,1,1** ends overhead. **B1,2,3** delays the heel drop with five extra frames before startup and permits defense. **B2,4** mixes overhead and low and allows a final special cancel.

All ten stay grounded against a grounded opponent. The universal uppercut, dash and flame halo still launch. Strings use shared opening normals and editable follow-up definitions. Change a route in the character table to change its sequence. A new follow-up can use an existing pose or a new pose in the joint solver.

## Simulation and presentation

- **Recognition.** Direction changes use the fighter's facing at sample time. The two most recent directional edges must span at most 24 simulation frames through the attack, with the last edge at most 9 frames old. Pressing an attack consumes motion history. A complete special takes priority over queued hits, then a valid string continuation takes priority over a normal. Up to four attacks queue. Normal, special and string buffers allow ages of 9, 16 and 36 frames respectively. A jump has a short buffer and requires a new press. Holding breaker cannot spend another shield. Input still registers during impact freezes.
- **Contact.** An active limb uses a chain of capsules through its joints against separate head, torso and lower-body circles. Projectiles have independent trajectories and collision volumes. Area attacks use move-specific shapes. Gameplay and drawing share the joint positions. Both sides' contacts are collected before interruptions, allowing trades. Strong hits pause action for four ticks, lighter hits for two and blocks for one. The audio uses existing assets. Sparks and small screen movements signal impact.
- **Guard and recovery.** Crouching without guard avoids High. Either guard stops Mid. Crouching guard stops Low, standing guard stops Overhead. Unblockables have a visual warning or a visible moving hazard. Blockstun permits a guard-height change, but movement and attacks wait. Attacks dealing three or less cause no chip. Blocked attacks dealing four or more chip 25% of base damage, rounded down. Chip leaves at least one HP. Misses pay full recovery. Corner pushback transfers excess movement to the attacker to open space.
- **Frame data.** For ordinary hits, advantage equals stun minus remaining active and recovery frames. Flat-floor launch values include calculated flight and recovery from knockdown. Freeze values use the status lock. The listing assumes first contact without a cancel. Projectile active time describes the cast. Travel time increases advantage. Late contacts, platform landings, collisions, charging, status effects and subsequent hits can change practical advantage and damage. Multi-projectile values are per projectile. Self buffs and unavailable guard outcomes show a dash.
- **Combos.** A defender who can act ends the chain. Continuous hits lose 12 percentage points of base damage per extra hit, down to 10%. The engine rounds damage down per hit with a one-point minimum for damaging hits. Hitstun shortens after hit three. Juggle gravity starts at 1.39 and increases by 0.045 per extra airborne contact. Fall speed is capped at nine units per tick. A close attacker can buffer follow-ups up to 46 frames early. The 12th airborne contact or 16th overall forces a landing. A downed character is protected for 44 frames, followed by a short protected wake-up. Two or more hits display a counter, which lingers for 68 simulation frames after the chain and fades over the last 22. In team play allies can contribute to the same continuous chain.
- **Breakers.** Each fighter starts with three for the match, carried across all rounds. A new button press during a juggle or a continuous grounded combo of at least two hits cancels both combatants' actions, clears their projectiles and current counters, pushes them apart as gravity continues and gives equal 18-frame recovery plus brief protection. Idle, normal block, single grounded hits and knockdown cannot spend a breaker.
- **Rounds.** Countdown lasts four seconds. Regulation lasts 120 seconds. Ties replay the round. A second round win locks the score, clears hazards and starts 420 Checkmate ticks with a dizzy opponent. Ordinary hits stagger the dizzy opponent. If time runs out without a finisher, a 96-frame victory sequence plays. A hold already in progress has up to three extra seconds to complete.
- **Fatal Error.** Stand within 64 units on the same floor and hold Block continuously for three seconds. The meter shows progress. The five-second animation runs against a black backdrop, followed by the winner and a color-matched title. Regular fighters flex and bosses bow. Practice includes a repeatable Fatal Error Practice drill with no Checkmate timeout. Use End Fatal Error Practice or Refresh to resume normal training.
- **AI.** Easy, Medium and Hard use observations delayed by 19, 12 or 7 ticks, plus variable decision intervals. The AI considers attack reach, guard habits, projectiles, available punish time, platform height, juggle and wake states. It feeds commands through the same input interpreter. Difficulty changes error, combo, defense and escape rates. The AI shares the same startup, cooldowns and resources.
- **Practice.** Move List includes idle, crouch, standing block, low block and automatic guard, plus joint and projectile collision overlays and a live frame and stun readout. Refresh resets the sparring session and restores shields. Practice has no round clock. Held jump requires release before another jump, which also helps prevent repeated unintended jumps.

## Online operation

The server builds each match after selection and map voting. Socket identity determines the controlled slot. The server takes only recognized boolean controls through a bounded queue, drives fixed simulation steps from a monotonic clock and broadcasts complete render snapshots. Intermediate snapshots may be dropped under congestion. Phase transitions, sound events and periodic refreshes use reliable delivery. Clients reject old ticks, draw the latest state and never submit damage, health, scores or outcomes. The old state-write and client victory endpoints and socket listeners are gone. Match settings send neutral input online while the server continues playing.

A clinched score survives a disconnect during Checkmate. The result guard is set before database work. For ranked human 1v1, both records and the match insert share a transaction. The existing 20-point sweep and 10-point split decision now update each user's rating, with a floor of zero. Previously the server recorded the change without applying it to users. Private games remain unranked. Bot and co-op paths retain their existing record policy. Existing matchmaking, login, achievements, leaderboards and forfeit routes are reused. Restarting the backend still interrupts in-memory matches.

## Repository changes

| Files | Purpose |
|---|---|
| server/combat/moves.js | Normal, follow-up and special definitions, roster routes, frame calculations and finisher definitions |
| server/combat/access.js | Shared username restrictions and roster access |
| server/combat/input.js | Relative directions, button edges, queues and cancel priority |
| server/combat/pose.js | Animated joints, hurt circles and limb contact |
| server/combat/arena.js | Five platform layouts, movement, floor collision, separation and knockdowns |
| server/combat/hits.js | Guard, trades, scaling, combo tracking and breakers |
| server/combat/specials.js | Projectile, status, transformation, summon and area effects |
| server/combat/match.js | Shared state machine, fixed clock, match phases and snapshots |
| server/combat/ai.js | Delayed observations and input plans |
| server/arena.js, server/index.js | Authoritative match driver, participant checks, result and disconnect handling |
| server/db.js | Ranked result batch, development SQLite fallback and emulator fixes |
| server/routes/achievements.js, server/middleware/auth.js | Server-side unlock checks and unused catch parameter cleanup |
| src/App.jsx, src/gameLogic.js, src/useArena.js | Existing menu integration, local and online input routing, match lifecycle and canvas |
| src/bindings.js, src/MoveList.jsx | Binding migration, device labels, frame tables and training controls |
| src/fatal.js, src/assets/RGBsounds/fatal_error.wav | Character-specific finisher scenes and original sound effect |
| src/render.js, src/projectiles.js | Stick fighters, existing projectile art, effects, HUD and practice overlays |
| server/testClient.mjs, server/testClientEnd.mjs | Existing manual clients can use an isolated test URL and vote for a map |
| tests/combat.test.mjs, tests/advanced.test.mjs, tests/online.test.mjs, tests/browser.mjs | Simulation, interaction, two-client integration and optional browser tests |
| package.json, eslint.config.js | Test command and Node globals for server and scripts |
| COMBAT_REPORT.md | This implementation and deployment reference |

The ignored private server/usernameRules.js was missing from this workspace. Its earlier version was restored locally from repository history so the original authentication and moderation imports could run. It remains ignored. Keep the deployed private file. The production build regenerated the ignored dist/ directory.

## Verification and limits

- **77 automated tests passed** with `npm test`. The production build succeeded. Lint completed with zero errors and nine React hook dependency warnings in App.jsx.
- The simulation suite checked the 280 normal/character combinations for startup, active frames, recovery and damage, all 42 special inputs in both orientations, all 92 string sequences and all ten Red outcomes. Separate tests exercised special effects, transformations, summons, held inputs and recasts. These are controlled scenarios, not an exhaustive matchup matrix.
- Interaction tests covered first-contact advantage on representative attacks, stance logic, whiff punishment, true versus interruptible links, jab → dash → uppercut, counter expiry, juggle and hit limits, corner pressure, chip, held buttons, cooldowns, freeze expiry, all three breakers and round persistence, cross-ups, wake-up, trades, score locking, both Checkmate exits, practice and every platform. Simulated 24, 30, 60, 75 and 144 Hz render intervals yielded the same tick count. Seeded CPU matches made contact and completed on five stages at each difficulty. An input test verified a 12-hit uppercut juggle for 25 damage. Additional checks covered early and late air catches beneath platforms and all 14 finishers in both player slots.
- Two authenticated Socket.IO clients completed two ranked matches against an isolated local server with SQLite. At 0 and 85 ms of injected input delay, 1,812 and 1,889 common snapshots respectively were identical. The test also checked a breaker, failed client state and score submissions, one result per participant, consecutive rating changes and a subsequent disconnect forfeit. Four additional pairs of authenticated accounts verified all eight username rules during character selection.
- `node tests/browser.mjs` passed against the production build in headless Edge. It entered Practice, Single Player, local 1v1, co-op and Ladder, inspected the tables, changed tabs, refreshed practice and navigated with a simulated PlayStation pad. Screenshots of the arena, move list, held charge, Checkmate, the win screen and a gallery of all 14 Fatal Error sequences were reviewed. Set BROWSER_PATH for a different Chromium executable.
- **Remaining validation.** No physical pad, full human ladder playthrough, live DigitalOcean match, PostgreSQL deployment, packet-loss or jitter simulation, browser-to-browser online match, high concurrency load test or GPU frame-time benchmark was performed. The network tests delayed incoming player commands on loopback. Snapshot rendering has no prediction or rollback, so high round-trip time remains perceptible. The server keeps active matches in one Node process. Database transactions cover ranked human results, and the in-memory completion guard does not provide crash recovery. The balance pass and procedural animations still need human playtesting, particularly platform routes and unusual team or boss interactions.

## Existing Ubuntu, Nginx and PM2 deployment

No schema migration or new npm package is required. The development-only SQLite fallback can use Node’s built-in SQLite when the native driver is absent. Production still uses the existing driver. Keep the current server environment, database location, JWT secret and private moderation module. Use the same account that owns the running PM2 process. These commands assume the repository's documented paths, the existing PM2 process and a previously configured Nginx site. Publish the changes to the server's Git branch first and deploy during a break in matches. Both ends must be updated together.

~~~bash
set -e
cd ~/RGB-Fighters
git pull --ff-only
test -s server/usernameRules.js
pm2 describe rgb-server >/dev/null
npm install
npm run build
sudo nginx -t
pm2 restart rgb-server --update-env
curl --fail --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:3001/api/health
sudo mkdir -p /var/www/rgbfighters
sudo cp -a dist/assets /var/www/rgbfighters/
sudo cp -a dist/. /var/www/rgbfighters/
pm2 save
sudo systemctl reload nginx
curl -fsS https://rgbfighters.com/api/health
pm2 status
~~~

The health response should include version combat-60hz-v1. Substitute the live hostname if different. These commands copy the new hashed assets before the entry page and leave previous assets in place for already-open tabs. Ask players to reload before joining. If the private-file check fails, restore the deployment's own copy before restarting. No remote deployment was performed.
