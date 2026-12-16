# Build status vs. the plan

Checked against [GAME_DESIGN.md](GAME_DESIGN.md) v1.2 (the agreed plan plus the play-test changes) on 16 Dec 2026 (v0.5).
✅ done as planned · 🔶 done differently · ❌ not built yet · 📱 needs a test on the phone

## Play-test requests (14 Dec)
| Request | Status |
|---|---|
| See only a short way without a light, much farther with the Fire Stick | ✅ the dark beyond your light is solid black: no light 3.5–4 m, torch 9 m, Fire Stick **14 m**, Night Goggles 18 m (§9.4) |
| Torch and Night Goggles as spawn items | ✅ both are guaranteed on every floor (torch 6+ steps from the start, goggles 8+) and also in the random table |
| Walls too yellow: make them mountain-stone grey | ✅ new grey granite texture (uneven blocks, cracks, lichen) and warm-white instead of orange light |
| Monsters bigger than the player | ✅ Crawler ×1.32, Stalker ×1.42, Bone Knight ×1.75, Warden ×2.5 (the hero is ×1), with longer reach |
| Dungeon traps | ✅ spike plates, dart walls, falling rocks, fire vents (Floor 2+); re-set at every Shift, hurt monsters too, spotted traps on the minimap (§4.5) |
| Runs on any Android phone or tablet, scales automatically | ✅ one UI scale from the screen size, safe areas, bigger menus on tablets, upright play on tablets (§20.9). Checked at 7 sizes from 568×320 to 1280×800 and 800×1280 |
| All single-player features | ✅ for Phases 1–5 except the rows marked ❌ below |

## Play-test requests, round 2 (14 Dec, v0.3)
| Request | Status |
|---|---|
| More monsters: spider, witch, mummy, rage monster, archer, evil rabbits | ✅ Cave Spider (hides on the ceiling, drops on you, spits webs, fears fire), Bone Witch (stamina curse, teleports, calls crawlers, frail), Mummy (grabs and slows, heals in the dark, burns well), Rage Brute (berserk charge, then out of breath and takes ×1.5 damage), Skeleton Archer (aims a red line, shoots, backs away; weak up close), Evil Rabbit (packs of 3–4, very fast, flee when alone) |
| Monsters up to 2.5× bigger at random, each with powers and drawbacks | ✅ 62% normal, 26% Big (×1.2–1.65), 12% Giant (×1.75–2.5, capped by the ceiling): more health and damage and reach, slower, ignore knockback. Each kind's power and weakness is in its data and in How to play |
| Smarter monsters | ✅ call others when they spot you, flank (spread around you instead of queueing), flee uphill when hurt, ranged kiting, ceiling ambush, berserk, regeneration, summons |
| A different labyrinth per level | ✅ six worlds with their own walls, light, fog, floating motes, monsters and extra items: Stone Catacombs, Skull Ossuary, Thorn Hedge (vines), Energy Fields, Frozen Crypt, Magma Forge |
| Jumpscares and horror sound | ✅ spiders dropping from the ceiling (stinger, flash, shake, vibration), a phantom that appears in your light and vanishes, fake footsteps behind you, knocking in the walls, whispers, distant screams, chains, a drone that rises with danger |
| Level up the character | ✅ XP from kills (more for big and elite monsters), runes, chests, shifts and floors; each level adds health, stamina and damage; a perk point per level for 10 perks chosen in the Rest Chamber (v0.4: replaced by 8 skills, see round 3) |
| "Fire stick" stops glowing after the walls move | ✅ it was the hand torch burning out (3 min, the same moment as the first shift). Torch now burns 6 min, spare torches light themselves, wall torches can be taken, and wall torches relight after each shift |
| Could not change from the fire stick / torch in hand by default | ✅ the torch has its own slot (tap to raise or lower it); tap your weapon to put it in the backpack, tap a backpack weapon to hold it |
| More premium look, new icon | ✅ drawn icons for every item and button (no emoji), new app icon (carved labyrinth with a torch, gold rim) and splash screen shown while the app starts |
| Rage monster / archer models | 🔶 built from the free KayKit characters (barbarian, skeleton rogue with crossbow); spider and rabbit are drawn in code |

## Play-test requests, round 3 (16 Dec, v0.4)
| Request | Status |
|---|---|
| Better graphics, using proper game libraries | ✅ `postprocessing` (bloom, colour grade per world, vignette, film grain, red hurt tint and low-health colour drain in one pass) and an animated fire shader for every flame; glowing eyes; brighter fire picked up by bloom (§20.2) |
| Smoother UI and animations | ✅ GSAP for menus (spring in, buttons stagger), banners, damage numbers, toasts and level-up; health/stamina bars animate with transforms only, with a trailing chunk when you lose health |
| Better FPS, for everyone and not just one phone | ✅ four tiers (Low, Medium, High, **Ultra**), auto-detect with GPU lists for budget phones, flagships and PCs, auto step down *and up*, smoothed frame time, partial buffer updates, FPS counter now off by default (Settings) · 📱 not yet measured on a real phone GPU |
| Character development: raise stamina, strength, invincibility, night vision… | ✅ 8 skills × 5 ranks: Vitality, Stamina, Strength, Agility, Night Sight, Invincibility, Stealth, Survival. Spend points from the level badge at any time (§17.1) |
| Better game logic | ✅ Dash (from Agility rank 1), Stone Skin (from Invincibility rank 1), backstabs on unaware monsters, 3-hit combos, ? / ! awareness markers over monsters |
| Unity / Unreal / Meshy | 🔶 not used: Unity and Unreal mean rewriting the game in another engine and need their editor on a computer; Meshy needs a Meshy account. The three.js libraries above get most of the look with no rewrite |

## Play-test requests, round 6 (16 Dec, v0.7)
| Request | Status |
|---|---|
| Give items to a teammate | ✅ hold a backpack slot (or the weapon slot) within 3 m of a teammate; a blue hint names who gets it. No room: it lands at their feet. A Medkit or Herbs given to a downed teammate is used at once and gets them up |
| Both players work on their own inside the game | ✅ already possible (each player moves, fights and loots freely); now easier: teammates are dots on every map, the map is shared (fills in where anyone walks), and quick messages drop a marker on the map plus a 20 s beacon in the world |
| A masterpiece Rune Altar with a placing animation | ✅ new altar: two-step dais with bronze inlay, a carved glyph circle, three obelisks with bronze sockets, a carved pedestal with a crystal heart. Each rune flies from the placer's hand in an arc into its obelisk; light runs down the obelisk, along a floor channel and round a third of the circle. The third rune wakes it: beams join the obelisks to the heart, the crystal rises and blazes, a shockwave rolls out and a column of light climbs. Emissive only (no extra lights), so it costs the same on every phone |

## Play-test requests, round 5 (16 Dec, v0.6)
| Request | Status |
|---|---|
| Night vision by default = goggles spawn near you | ✅ the built-in night vision is gone; a pair of Night Goggles lies 1–2 cells from the start of every floor (one per player in co-op) |
| Rare items from kills | ✅ every kill can drop a rare item (phoenix feather, satchel, vest, shield, sword, goggles): 6% normal, 14% big, 30% giant, 50% elite, more with Survival. A violet "RARE" label shows it |
| Skill points from kills, spend them by tapping the hero | ✅ kills fill a ring around the new hero portrait (top left); every 10 kill shards = 1 skill point (big monsters give more). Tap the portrait to open the skill screen and spend them on any skill |
| Multiplayer | ✅ co-op for 2–4 players: lobby with room code, host-run world, same labyrinth on every phone, synced monsters, items, chests, runes, Shift and stairway, revive, team descent, team wipe and retry, team chat with quick messages, voice chat |
| Fix bugs | ✅ found and fixed while testing: a downed co-op player was reported as dead (no revive); the menu showed version 0.1.0 |

### Co-op: how it works and its limits
- **Host-authoritative peer-to-peer (PeerJS / WebRTC)** instead of the planned Colyseus server: no server to rent or run. The host phone simulates monsters, items and the Shift timer and sends a snapshot 12 times a second; guests send their position, hits, pick-up requests and noise. The labyrinth and every Shift layout come from the floor seed, so they never go over the network.
- **Tested** with two browsers through a local broker: lobby, start, identical maze and sigils, seeing each other, chat, a guest's hit killing the host's monster (XP to the guest), item pick-up (gone for both), runes, the Shift (identical walls after), stairway, team descent, floor 2 on the same seed, downed and revive, and voice (both directions, mute).
- **Not tested:** the real public PeerJS broker (blocked from this cloud session) and phones on mobile data. There is no TURN relay yet, so two phones behind strict carrier NAT may fail to connect; Wi-Fi works best.
- **Different from §12:** no Quick Match, no late joining, no host migration (if the host leaves, the game ends for everyone), no Spirit form (a fallen player spectates), no co-op puzzles, monsters ×1.5 per extra player (count only, not HP).

## Play-test requests, round 4 (16 Dec, v0.5)
| Request | Status |
|---|---|
| Better graphics | ✅ baked contact shading from the maze grid (floors and ceilings darken toward walls, walls toward the floor and into corners) on every quality level at no extra render cost; damp, shinier floors and walls (catacombs, frost); softer light falloff so a flame lights the corridor ahead instead of a hot spot; brighter floor and magma rock |
| Night vision by default | ✅ every hero has it: NIGHT button (or N), sees 13 m in green, 60 s charge that refills at half speed while off. Goggles still see farther (18 m) |
| Able to run | ✅ RUN button (labelled; tap to keep running) and the joystick starts running sooner when pushed past the ring |
| Jump | ✅ JUMP button (or Space; attack moved to F on keyboard): 0.7 m, 8 stamina, clears spike plates, dart plates and fire vents |
| Fire stick lights 6 blocks around you | ✅ 24 m radius light and sight on every quality level, warmer colour, gentler falloff |
| Switch to Unity / Unreal | 🔶 not done yet: see "Engine choice" below |

### Engine choice (Unity / Unreal)
- **Unreal:** too heavy for budget phones like the M21 (Mali-G72 MP3); worse for "runs on most devices", not better.
- **Unity (URP):** would run faster and look better on Android than a WebView game, but it is a full rewrite in C#. It cannot be built or tested in this cloud session (no Unity editor, Unity's servers are not reachable, and a Unity account licence is needed). It could be built by GitHub Actions (GameCI) once the GitHub repository works and a Unity licence is added as a secret, or on the user's PC.

## Phase 0: Setup & spikes
| Item | Status |
|---|---|
| Monorepo (`shared` rules + `client` game), TypeScript, Vite, Vitest | ✅ |
| CI workflow (type-check, tests, build) and APK workflow (`dev-latest` release) | ✅ written, ❌ never run: the GitHub repository does not exist yet |
| Code on GitHub | ❌ waiting for an empty `labyrinth-dungeon` repository |
| Web test link | 🔶 a private Claude artifact link instead of GitHub Pages |
| Performance spike: 29×29 maze at 30+ fps on the M21 | 📱 the "Stress test" maze size in Settings exists, no phone result yet |
| Voice spike | 📱 the one-phone Voice test is in Settings; the 2-phone test needs the co-op server (Phase 7) |

## Phase 1: Walk the maze
| Item | Status |
|---|---|
| Maze generation, chunked instanced walls, procedural stone | ✅ grey mountain stone |
| Torch light, fixed light pool, light mask (no light through walls) | ✅ |
| Joystick + look controls, keyboard, grid collision | ✅ joystick size scales with the screen |
| FPP ⇄ TPP with shoulder swap | ✅ |
| Quality presets, auto-detect, FPS overlay | 🔶 auto-detect guesses from the GPU name, then lowers resolution and quality if frames are slow; no 3-second benchmark |

## Phase 2: The Shift
| Item | Status |
|---|---|
| 5:00 timer (3:00 the first time), rumble at 60 s, bell at 30 s, countdown at 10 s | ✅ (timer scaled by difficulty) |
| Re-layout keeping locked walls; sinking and rising walls; crush pillars | ✅ |
| Damage off a sigil by difficulty: 30% / 60% / downed / death | ✅ |
| Sparse sigils with a guarantee: one within 16–18 steps | ✅ |
| 10,000-seed tests | ✅ `npm run test:long` |
| Cracked sigils on Floor 3+ (20% flicker, then go dark at T − 10 s) | ✅ |

## Phase 3: Items & combat
| Item | Status |
|---|---|
| 1 weapon hand + 3 backpack slots (5 with a Satchel); pick up, drop (hold), swap | ✅ |
| Bat, sword, fire stick, grenade, medkit, herbs, torch | ✅ |
| Heavy attack (hold 0.6 s), Throw button with arc | ✅ |
| Fire Stick light | 🔶 **14 m** instead of 5 m (play-test request) |
| Chalk, Compass, Map Scroll, Flare, Satchel, Flint, Phoenix Feather, Lore Stones | ✅ |
| Night Goggles (new): 18 m green vision for 90 s, the torch is put away | ✅ |
| Leather Vest (armor bar), Wooden Shield (blocks 70% from the front, no torch while raised) | ✅ |
| Item tiers with coloured glints (Common 60 / Uncommon 30 / Rare 10, 7 on Hard) | ✅ |
| Stone chests in dead ends (2 s to open, noisy, 2 Uncommon+ items) | ✅ (the plan's Cache Nooks) |
| Lantern, Candle, Glow Stick, Holy Oil, Bone Charm, Water Flask, Shield Generator | ❌ |
| Lighting dark wall sconces with fire | ❌ all sconces start lit |

## Phase 4: Monsters
| Item | Status |
|---|---|
| Perception, flow-field chase, spawning out of sight, Bone Knights rising at each Shift | ✅ |
| Monsters bigger than the player | ✅ |
| Flee (Grave Stalkers fear fire) and Return (guards go back to their post) | ✅ |
| Traps hurt monsters too | ✅ |
| Roster | 🔶 skeletons (Crawler, Stalker, Bone Knight) instead of Crawler, Cave Spider, Shade and Stone Golem: the free 3D pack has skeletons |
| Sound-direction arcs on the screen | ❌ only the red hit-direction arc |

## Phase 5: Floor loop (solo) — the MVP
| Item | Status |
|---|---|
| Runes → altar → stairway after the next Shift → next floor | ✅ |
| Second Wind, retries with the inventory you entered with | ✅ |
| **Main menu**: Continue, New run, How to play, Records, Settings | ✅ |
| **Difficulty**: Easy, Normal, Hard (3 retries), Hardcore (one life) | ✅ |
| **Starting kits** unlocked by depth: Wanderer, Brawler, Medic, Scout, Demolisher, Pyro | 🔶 the Medic gets Medkit + Herbs and the Scout gets Night Goggles (candles and glow sticks are not in the game) |
| **Saves and Continue** (saved at the start of each floor) | ✅ |
| **Rest Chamber** between floors (heal by difficulty) and **Swap Shrine** (2 items → 1 of a higher tier, once per rest) | ✅ |
| Records and Lore Stones list | ✅ |
| Victory after Floor 6, then **Endless** | ✅ |
| **The Warden**: Floors 3–5 from the 2nd Shift, hunts by sound, roars and charges, stunned for 15 s at 0 HP; killable guard of the Floor 6 exit | ✅ |
| Warden moves through walls during a Shift, puts out sconces | ❌ |
| **Crouch** (⬇ button): quiet, harder to see, slow | ✅ |
| Tutorial tips (one-time hints for traps, chests, runes, goggles, the Warden…) | ✅ |
| Pause: ⚙, Android Back, leaving the app | ✅ |

**MVP verdict:** the solo game of Phases 1–5 is complete apart from the ❌ rows above, which are extras rather than the core loop.

## Phases 6–14
Not started, as planned: Worlds 2–6, co-op server, voice and chat, Nightmare mode, polish, Play Store release.

## Architecture differences
- §19.2: the game rules and numbers live in `shared`, but the game loop (monsters, items, combat) still runs in the client. It moves to `shared` before co-op (Phase 7) so the server can run it.
- §19.3: the game updates once per frame with capped time steps, not on a fixed 30 Hz tick. Throws use fixed steps.
- No ESLint or Prettier yet.

## Waiting on you
1. Create an **empty** repository named `labyrinth-dungeon` on GitHub. Then the code is uploaded and GitHub builds the APK.
2. After installing, send: the FPS number and preset at the top left, whether a sigil is reachable in time, how hard the skeletons and traps feel.
