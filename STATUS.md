# Build status vs. the plan

Checked against [GAME_DESIGN.md](GAME_DESIGN.md) (the agreed plan) on 13 Dec 2026.
✅ done as planned · 🔶 done differently · ❌ not built yet · 📱 needs a test on the phone

## Phase 0: Setup & spikes
| Item | Status |
|---|---|
| Monorepo (`shared` rules + `client` game), TypeScript, Vite, Vitest | ✅ |
| CI workflow (type-check, tests, build) and APK workflow (`dev-latest` release) | ✅ written, ❌ never run: the GitHub repository does not exist yet |
| Code on GitHub | ❌ waiting for an empty `labyrinth-dungeon` repository |
| Web test link | 🔶 a private Claude artifact link instead of GitHub Pages (Pages needs a public repo or a paid plan) |
| Performance spike: 29×29 maze at 30+ fps on the M21 | 📱 the "Stress test" maze size in Settings exists, no phone result yet |
| Voice spike: microphone + WebRTC inside the app, between 2 phones | 📱 the one-phone Voice test exists in Settings; the 2-phone test needs the co-op server (Phase 7) |

## Phase 1: Walk the maze
| Item | Status |
|---|---|
| Maze generation, chunked instanced walls, procedural stone | ✅ |
| Torch light, fixed light pool, light mask (no light through walls) | ✅ |
| Joystick + look controls, keyboard, grid collision | ✅ |
| FPP ⇄ TPP with shoulder swap | ✅ |
| Quality presets, auto-detect, FPS overlay | 🔶 auto-detect guesses from the GPU name, then lowers resolution and quality if frames are slow; there is no 3-second benchmark |

## Phase 2: The Shift
| Item | Status |
|---|---|
| 5:00 timer (3:00 the first time), rumble at 60 s, bell at 30 s, countdown at 10 s | ✅ |
| Re-layout keeping locked walls; sinking and rising walls; crush pillars | ✅ |
| Damage off a sigil: 60% of max health; monsters crushed by type | ✅ |
| Sparse sigils (about 1 per 65 cells) with a guarantee: one within 16–18 steps | ✅ |
| 10,000-seed tests | ✅ `npm run test:long`. The first run found that about 1 Shift in 1,000 left the walls unchanged; fixed (route repair, §5.3) and covered by a test |
| Cracked sigils on Floor 3+ (20% go dark at T − 10 s) | ❌ |

## Phase 3: Items & combat
| Item | Status |
|---|---|
| 1 weapon hand + 3 backpack slots; pick up, drop (hold), swap weapons | ✅ |
| Spawns and loot: torch fuel, bat, sword, fire stick, grenade, medkit, herbs | ✅ |
| Melee with reach, arc and aim assist; **heavy attack: hold 0.6 s** (×1.8 damage, ×2 stamina) | ✅ |
| **Throw button**: hold to aim with an arc and blast ring, release to throw, 10° aim assist | ✅ |
| Grenade: 80→20 damage over 3.5 m, breaks the nearest interior wall within 1 m | ✅ |
| Fire Stick: 5 m light in the hand, burn on hit, **throw once** for a 5 s fire pool | ✅ |
| Torch burns 180 s, dims in the last minute, then only embers | ✅ |
| Durability shown as 5 pips | ✅ |
| Weight slows stamina regeneration (bat −10%, sword −20%) | ✅ |
| Heals over time: Medkit 60 over 2 s, Herbs 20 over 5 s | ✅ |
| 30% of untouched items move at each Shift; new items appear | ✅ |
| Chalk, Compass, Map Scroll, Flare, Satchel, Flint, Phoenix Feather, Lore Stones | ❌ |
| Body slot and armor bar (Leather Vest), off-hand shield | ❌ |
| Item tiers | ❌ |

## Phase 4: Monsters
| Item | Status |
|---|---|
| Perception (110° sight cone, hearing measured along paths), flow-field chase | ✅ |
| Spawning out of sight, Bone Knights rising from the walls at each Shift | ✅ |
| Crushed by the Shift, hit feedback (stagger, knockback, hit-stop, particles) | ✅ |
| Elite vault guard with guaranteed loot | ✅ |
| Monsters converge on players waiting on sigils during the warning | ✅ |
| Far monsters think once a second; far, unseen ones are recycled after 30 s | ✅ |
| Roster | 🔶 skeletons (Crawler, Stalker, Bone Knight) instead of the plan's Crawler, Cave Spider, Shade and Stone Golem. The free 3D pack has skeletons; the others need new models |
| Flee and Return states | ❌ |

## Phase 5: Floor loop (solo) — the MVP
| Item | Status |
|---|---|
| 3 Rune Stones in vaults → altar → stairway after the next Shift → next floor | ✅ |
| Placing the 3rd rune cuts the timer to 40 s; a missed exit reopens elsewhere | ✅ |
| **Second Wind**: once per floor, downed 10 s, get up with a Medkit or Herbs | ✅ |
| Retry a floor with a new layout and your inventory from when you entered | ✅ |
| Full heal between floors | ✅ |
| Pause: ⚙ button, the Android Back button, or leaving the app; **Leave** ends the run | ✅ |
| Tutorial help | 🔶 the first Shift comes at 3:00 and an arrow points to the nearest sigil during the first warning; no other tips |
| Rest Chamber, Swap Shrine | ❌ |
| Main menu, How to Play page | 🔶 a title screen with short instructions |
| Saves and Continue (closing the app loses the run) | ❌ |
| Difficulty levels | ❌ Normal only |
| The Warden (boss, stun-only) | ❌ |
| Crouch | ❌ |

**MVP verdict:** the core loop of Phases 1–5 is playable. The MVP is **not complete** until the ❌ rows of Phase 5 are built.

## Phases 6–14
Not started, as planned: Worlds 2–6, co-op server, voice and chat, Nightmare mode, polish, Play Store release.

## Architecture differences
- §19.2: the game rules and numbers live in `shared`, but the game loop (monsters, items, combat) still runs in the client. It moves to `shared` before co-op (Phase 7) so the server can run it.
- §19.3: the game updates once per frame with time steps capped, not on a fixed 30 Hz tick. Throws already use fixed steps.
- No ESLint or Prettier yet.

## Waiting on you
1. Create an **empty** repository named `labyrinth-dungeon` on GitHub. Then the code is uploaded and GitHub builds the APK.
2. After installing, send: the FPS number and preset at the top left, whether a sigil is reachable in time, and how hard the skeletons feel.
