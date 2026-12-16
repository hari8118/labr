# LABYRINTH DUNGEON — Final Game Design & Implementation Document
**Version 1.5** · 16 Dec 2026 · Replaces PLAN.md v1–v3 · v1.5 adds giving items, a shared co-op map with pings, and the new Rune Altar with its placing animation (§4.3) · v1.4 built co-op as host-run peer-to-peer (§12.0), replaces built-in night vision with goggles near the start, and adds rare kill drops and skill points from kills (§17.1) · v1.3 added built-in night vision (13 m, 60 s charge), jump (clears floor traps), a labelled Run button, a 24 m fire stick light, baked contact shading and softer light falloff · v1.2 added the cinematic graphics pass (bloom, colour grading, animated fire, four quality tiers that step up and down by themselves, §20.2), smooth animated UI, and the skill tree with Dash and Stone Skin (§17.1) · v1.1 added the play-test changes: grey mountain stone, light decides how far you see (§9.4), night goggles and torches as spawns, monsters bigger than the player (§11.2), dungeon traps (§4.5) and screen scaling for every Android phone and tablet (§20.9)
Status: this is the baseline the game will be built from. It becomes final once the open decisions in §29 are answered.

| Part | Contents |
|---|---|
| **A. Game design** (what we build) | §1 Overview · §2 Modes · §3 Core loops · §4 Labyrinth · §5 The Shift · §6 Worlds · §7 Nightmare: The Convergence · §8 Player & camera · §9 Items · §10 Combat · §11 Monsters · §12 Co-op · §13 Communication & safety · §14 Controls, HUD, menus · §15 Audio · §16 Art · §17 Progression & saves |
| **B. Technical design** (how we build it) | §18 Stack · §19 Architecture · §20 Rendering & performance · §21 Networking · §22 Voice · §23 Android · §24 Build, test, deploy |
| **C. Analysis** | §25 Pros & cons · §26 Flaws found and fixed · §27 Risk register |
| **D. Production** | §28 Roadmap & milestones · §29 Decisions needed from you · §30 Release, legal & costs · Appendices |

---

# PART A — GAME DESIGN

## 1. Overview

| Item | Decision |
|---|---|
| Title | **Labyrinth Dungeon** |
| Genre | Co-op survival-horror labyrinth crawler with roguelite runs |
| Platform | **Android phones** (APK / Play Store). Also playable in a browser. iOS possible later from the same code |
| Players | Solo (1), Duo (2), Squad (up to 4), online co-op |
| Camera | **First-person (FPP) or third-person (TPP)**, switchable at any time |
| Orientation | Landscape |
| Session length | One floor ≈ 10–20 min. Story run ≈ 1.5–2.5 h, saved at every checkpoint between floors |
| Age target | Teen / PEGI 12: scary but **no gore** (monsters crumble into dust, ash, bones or sparks) |
| Offline | Solo works fully offline. Co-op needs internet |
| Inspiration | The "moving maze" idea. All names, creatures, story and visuals are original |

**Pitch:** You are trapped in a living labyrinth. In the dark you scavenge torches,
bats, swords and grenades while monsters hunt you. **Every 5 minutes the labyrinth
shifts:** walls grind into new paths, and anyone not standing on a glowing crossroads
sigil is crushed. Find three Rune Stones, open the escape route, and descend through six
very different worlds. Each world is made of different stuff: stone, hedges, skulls,
energy fields, ice and lava. Then survive the Nightmare, where all six worlds are fused
into one giant labyrinth around its beating Heart. Play alone or with up to 3 friends
using voice chat.

**Design pillars.** Every feature must support at least one of these:
1. **The Shift is the main enemy.** The labyrinth itself is the biggest threat and the biggest opportunity.
2. **Light is life and a beacon.** Light reveals monsters, but it also reveals *you*.
3. **Every slot counts.** A small inventory forces choices and sharing.
4. **Better together, fine alone.** Co-op adds depth, but solo is always fully playable.
5. **Smooth everywhere.** It must run on cheap phones. Performance is a feature, not a polish step.

**Lore (light, optional to read):** The Labyrinth is a living prison grown around an
ancient stone Heart. People who fall in are called *Seekers*. One **Lore Stone** per floor
tells the story of earlier Seekers and of the Warden who guards the prison. Escaping the
Heart's chamber is the true ending.

---

## 2. Game modes

| Mode | Description | Unlock |
|---|---|---|
| **Story: The Descent** | Floors 1–6, a different world on each, then **Floor 7 = Nightmare: The Convergence** as the finale | Available from the start |
| **Nightmare: The Convergence** | All six worlds fused into one huge labyrinth with a final boss (§7) | Reach it in Story once |
| **Endless Nightmare** | Endless floors in random worlds and Rifts. The timer shrinks to a 2:30 minimum. Score = floors × difficulty | Beat the Convergence |
| **Daily Labyrinth** | Everyone gets the same seed each day. One scored attempt. Local records at 1.0, global leaderboard later | Beat Floor 3 |

Every mode supports **Solo, Duo and Squad**.

**Difficulty**

| | Easy | Normal | Hard | Hardcore |
|---|---|---|---|---|
| Shift timer | ×1.2 (6:00) | **×1.0 (5:00)** | ×0.9 | ×0.8 |
| Off-sigil shift damage | 30% of max HP | 60% | 100% (downed) | Death |
| Monster damage | ×0.7 | ×1.0 | ×1.3 | ×1.5 |
| Item spawns | ×1.3 | ×1.0 | ×0.85 | ×0.7 |
| Solo retries per run | Unlimited | Unlimited | 3 | 0 (one life) |
| Friendly fire (explosives only) | Off | Off | 50% | 100% |

---

## 3. Core loops

```
SECONDS   explore → spot item or threat → fight / flee / hide → loot → keep moving
MINUTES   explore & loot ─► 4:00 rumble ─► 4:30 bell, sigils glow ─► rush to a sigil ─► SHIFT ─► new layout, re-orient
FLOOR     find 3 Rune Stones ─► Rune Altar ─► exit appears after next shift ─► reach it before the following shift ─► descend
RUN       Floor 1 → 2 → … → 6 → Nightmare: The Convergence → The Heart → escape (true ending)
META      unlock starting kits, cosmetics, records → start a better run
```

---

## 4. The Labyrinth

### 4.1 Dimensions
- **Cell = 4 m × 4 m.** Walls sit on cell edges and are 0.5 m thick. Wall height: stone 4.5 m, hedge 3.5 m, field 4 m.
- Corridors are wide enough for the TPP camera and for two players side by side.
- The outer boundary wall can never be broken or moved.

### 4.2 Generation, step by step
1. **Seeded randomness** (sfc32 PRNG) with separate streams for layout, loot, spawns and cosmetics, so changing one never changes the others.
2. **Place prefab rooms** (§4.3): the Rune Altar near the center, 3 Rune Vaults far apart, Cache Nooks, and from Floor 2 Plate Gates, plus Sconce Halls.
3. **Carve a maze** around them with a recursive backtracker, which gives long, winding corridors.
4. **Braid:** remove dead ends (20% on Floor 1 down to 10% on Floor 6). Deeper floors keep more dead ends, which makes them harder.
5. **Mark safe zones (sparse, chosen):** sigils are *not* every junction (playtest: that made ~40 on Floor 1 and the Shift harmless). The altar is always one; the rest are picked by farthest-point sampling over path distance, about **one sigil per 65 cells** (≈5 on Floor 1, ≈14 on Floor 6), each on a cell with at least 3 openings.
6. **Safe-zone guarantee:** a breadth-first search from all sigils finds any cell more than *D_max* steps from one. The generator first opens unlocked walls on that path to shorten it, and only if that fails adds one more junction sigil near the worst cell. It repeats until no such cell is left.
7. **Validate:** everything is connected, runes, altar and exit candidates are reachable, and the guarantee holds. If not, retry with the next seed.
8. **Populate:** items, wall sconces, monster spawn points and Lore Stone.

### 4.3 Prefab rooms and special cells
| Prefab | Size | Purpose |
|---|---|---|
| Rune Altar Chamber | 3×3 | Place the runes here. Always a sigil. Never shifts |
| Rune Vault | 2×2 dead end | Holds 1 Rune Stone. One vault per floor has an elite guard |
| Cache Nook | 1×1 dead end | Stone chest with 2 Uncommon+ items. Opening takes 2 s and makes noise |
| Sconce Hall | 1×3 | Unlit wall torches. Light them as permanent landmarks (until the next shift) |
| Plate Gate (Floor 2+) | 2×3 | A gate opens while 2 pressure plates are held down |
| Twin Lever Gate (Floor 4+) | 2 linked rooms | Two levers far apart must be pulled within 1 s (co-op). In solo: a timed lever |
| Exit Stairway | 1 sigil cell | Appears after the runes are placed. A beam of light shows it through the fog |
| Lore Stone | 1 item | Collectible story piece |

All prefab rooms are **anchors**: they never change during a shift.

### 4.4 Floor progression
| Floor | World | Grid | Size | Shift timer (Normal) | Max steps to a sigil (D_max) | Mob cap (solo) | Items at start | What's new |
|---|---|---|---|---|---|---|---|---|
| 1 | Stone Catacombs | 17×17 | 68 m | 5:00 (first-ever game: 3:00) | 16 | 6 | 14 | Crawlers, Spiders. From the 2nd shift: Shades, Stone Golem |
| 2 | Hedge Maze | 21×21 | 84 m | 5:00 | 16 | 8 | 18 | Wolves, Vine Stalker, thorns, burnable hedges, pressure plates |
| 3 | Bone Ossuary | 23×23 | 92 m | 4:30 | 17 | 10 | 20 | Skeletons, whisper lures, cracked sigils, **the Warden** |
| 4 | Energy Field Grid | 25×25 | 100 m | 4:30 | 17 | 12 | 22 | Shock walls, drones, Phase Wraith, twin levers |
| 5 | Frozen Crypt | 27×27 | 108 m | 4:00 | 18 | 14 | 24 | Cold meter, slippery ice, Frost Bats, Ice Golem |
| 6 | Magma Forge | 29×29 | 116 m | 4:00 | 18 | 16 | 26 | Lava vents, Ember Imps, Magma Golem, **Warden showdown** |
| 7 | **Nightmare: Convergence** | 63×63 (9 regions) | 252 m | 3:30 per region, staggered | 18 | 24 active | ~90 | Everything, plus The Turn and The Heart (§7) |

---

### 4.5 Dungeon traps (play-test addition)
Traps sit in corridor cells (never on sigils, in rooms or next to each other) and are re-placed at every shift, so the safe path you learned is gone. Count per floor: 3 + 2 × floor, at most 16. Fire grates start on Floor 2.

| Trap | Tell (how to spot it) | Effect | Re-arms |
|---|---|---|---|
| Spike plate | A darker floor plate, a click | Spikes 0.4 s after you step on it: 25 slash damage | After 3 s |
| Dart wall | A darker plate in a straight corridor | Darts across the corridor 0.25 s later: 16 slash damage | After 2.5 s |
| Falling rocks | A cracked ceiling; dust trickles 0.75 s before | 35 blunt damage | Once, until the next shift |
| Fire vent | A floor grate that hisses and sparks first | Breathes fire for 1.6 s on its own cycle: 22 fire damage per second | Every 3.5 s (Floor 2+) |

- Monsters set traps off too, so luring skeletons onto them is a tactic.
- A trap you have seen shows on the minimap as a red ✕. The first one triggers a tip.
- Armor (Leather Vest) reduces trap damage. Crouching does not hide you from traps; walking around the plate does.

## 5. The Shift (signature mechanic)

### 5.1 Timeline (Normal, cycle T = 5:00)
| Time | What happens |
|---|---|
| T − 60 s | Low rumble, dust falls, faint vibration |
| T − 30 s | **Bell tolls.** All safe sigils glow blue (with a shape, for colorblind players). A big countdown appears and the music rises. Cracked sigils (Floor 3+) start flickering |
| T − 10 s | Sigils pulse fast. Cracked sigils go dark. The phone gives a short vibration every second in the last 5 s |
| **T + 0.0 s** | **SHIFT begins.** Old walls start sinking, withering or flickering out (style depends on the world) |
| T + 1.0 s | **Crush pillars** slam up from the floor in every non-sigil cell |
| **T + 1.2 s** | **Damage check:** anyone (players and monsters) not on a lit sigil takes shift damage |
| T + 1.0 → 3.0 s | New walls rise. Pillars retract by 2.5 s. Camera shake and grinding sound |
| T + 3.0 s | New layout is final. Shift-spawn monsters step out of walls. The minimap is wiped. The next cycle starts |

### 5.2 Rules
- **Safe = the center of your character is inside a lit sigil cell** (0.3 m grace at the edges).
- Monsters caught off-sigil take 100% crush damage. Golem types take 50%, and the Warden is immune. **Luring monsters into corridors before a shift is a real tactic.**
- Items lying in corridors survive (walls are on edges, never inside cells).
- These reset at a shift: chalk marks, burned or cut hedges, grenade-breached walls, lit sconces, minimap memory and active pings.
- **Healing on sigils:** +1 HP/s, up to 50% of max HP. Sigils are a breather, not a fortress.

### 5.3 Re-layout algorithm
1. **Fixed set** = all lit sigils + all prefab rooms + altar + exit.
2. Generate a new maze over all other cells (same steps as §4.2, new seed).
3. Make sure every fixed sigil still has at least 3 openings (open extra walls if needed).
4. Run the safe-zone guarantee and connectivity check again. Cells too far from a sigil are fixed by opening single walls; if a whole pocket is far away, the shortest route through changeable walls is opened instead. That always works, because locked walls never change and the floor's first layout already covered every cell. A new seed is tried only if all of this fails (never seen in 10,000-seed tests).
5. In co-op, the server sends the **new layout** to everyone as a tiny bitset (§21.4), and all clients animate the same change.

### 5.4 Fairness and anti-camping
- **Telegraphing:** a 60 s rumble, a 30 s bell, glowing sigils and a countdown. Players are never surprised.
- **Guarantee:** a sigil is always within *D_max* steps (16–18 cells, about 15–20 s of sprinting, 30–40 s of walking). The bell at T − 30 s is the cue to start moving, not to take one step.
- **Runes done = short wait:** placing the third rune cuts the shift timer to 40 s if more is left, so the way down opens soon.
- **Missed exit:** if the exit window closes before you reach the stairs, the next shift opens a new stairway somewhere else. You lose time, not the floor.
- **No point in camping:** runes, caches and most loot are in corridors and dead ends, and the exit window forces movement.
- **Cracked sigils (Floor 3+):** 20% of sigils go dark at T − 10 s, so you can't always stay on the nearest one.
- **Desperate monsters:** during the warning, monsters path toward players standing on sigils.

### 5.5 Edge cases
| Case | Rule |
|---|---|
| Walking during the 3 s shift | Allowed. Collision uses old **and** new walls together. At the end, anyone overlapping a new wall is pushed to the nearest free spot in their cell |
| Projectiles and grenades in flight | Continue. A grenade that explodes mid-shift still damages but can't breach walls |
| Downed player in a corridor | Takes shift damage. In co-op they become a Spirit (§12.3) |
| Co-op player disconnected | Their character is removed safely and comes back at the nearest sigil when they reconnect (60 s window) |
| Exit open when a shift hits | The exit window ends at T + 1.2 s. Anyone already inside the stairway zone descends |

---

## 6. Worlds (one per floor)

Each world is **one data file** (see Appendix A). Adding a world means writing config and art, not new engine code.

### 6.1 World overview
| # | World | Look | Shift style | Roaming monsters | Shift-spawn (out of walls) | Themed items | Sigil |
|---|---|---|---|---|---|---|---|
| 1 | **Stone Catacombs** | Grey mountain-stone blocks with lichen, vaulted ceiling, drips, warm-white torchlight, near-black fog | Stone sinks and rises, grinding | Crawler, Cave Spider, Shade | Stone Golem | Torch, Baseball Bat, Sword, Fire Stick, Chalk | Carved rune circle |
| 2 | **Hedge Maze** | Tall hedges, moonlit night sky, fireflies, blue mist | Hedges **grow and wither** | Night Wolves | Vine Stalker | Machete, Lantern, Herbs, Slingshot | Ring of glowing white flowers |
| 3 | **Bone Ossuary** | Walls of stacked skulls and bones, candles, sickly green fog, low ceiling | Bones collapse and **rebuild themselves** | Skeletons, Shade | Skeleton pack (2–3) | Mace, Holy Oil, Bone Charm, Candle | Ring of candles |
| 4 | **Energy Field Grid** | Translucent glowing force-field walls, dark metal floor, neon blue and purple | Fields **flicker off and on** (fast, glitchy, 1.5 s) | Phase Wraith | Sentinel Drones | Energy Baton, EMP Grenade, Shield Generator, Glow Stick | Glowing hexagon pad |
| 5 | **Frozen Crypt** | Ice walls (fake refraction), snowfall, overcast sky, white-blue **blizzard fog** | Ice **cracks and refreezes** | Frost Bats | Ice Golem | Ice Pick, Warm Cloak, Fire Bomb, Flint | Fire brazier |
| 6 | **Magma Forge** | Obsidian walls with glowing lava cracks, red cavern, embers | Walls **sink into lava** and rise molten | Ember Imps | Magma Golem | Heavy Hammer, Fire-Resistant Armor, Water Flask, Grenade | Cooled stone ring with steam |

**Common items in every world:** Torch, Medkit, Herbs, Grenade, Compass, Map Scroll, Chalk, Leather Vest, Wooden Shield, Flare, Satchel (rare), Phoenix Feather (rare), Rune Stones.

### 6.2 World hazard rules
- **Catacombs (tutorial world):** no hazards. Teaches light, loot and the Shift.
- **Hedge Maze:**
  - *Thorn hedges* (marked by red berries, 8% of walls) deal 5 damage when touched.
  - *Burn:* a Fire Stick or Fire Bomb ignites a hedge segment. It burns for 4 s and leaves an opening until it regrows after 60 s or at the next shift.
  - *Thin hedges* (lighter color) can be cut with a Machete in 2 s.
  - Wolves flee from fire.
- **Bone Ossuary:**
  - *Whisper skulls* play fake footsteps and voices that lure you the wrong way.
  - *Bone piles* rattle (12 m noise) unless you crouch.
  - Skeletons re-form 8 s after "dying" unless finished with Blunt, Fire or Explosive damage.
- **Energy Field Grid:**
  - Touching a field deals 10 damage plus knockback.
  - You can see through fields, but distortion and fog limit vision to about 12 m.
  - An EMP disables a field wall for 20 s. Drones patrol fixed lines and alert others.
- **Frozen Crypt:**
  - *Cold meter* (0–100) rises 1/s away from fire. Holding a lit torch or lantern halves the rate. At 100 you lose 2 HP/s and move 20% slower.
  - Sigil braziers and burning areas warm you, so safe zones are also warm zones.
  - *Ice patches* are slippery (momentum) unless you hold an Ice Pick.
  - Darkness here is replaced by whiteout fog.
- **Magma Forge:**
  - *Lava vents:* floor tiles glow for 3 s, then erupt for 6 s (15 damage per second). They are never on sigils.
  - A Water Flask makes a Magma Golem brittle (2× damage for 6 s).
  - It is brighter here: the danger comes from heat, not darkness.
  - On Floor 6 the exit is sealed by **the Warden showdown** (§11.3).

---

## 7. Nightmare: The Convergence (the finale and a standalone mode)

### 7.1 Concept
After Floor 6, the labyrinth stops pretending. **All six worlds are fused into one huge
63×63-cell labyrinth (252 m across)**, laid out around the sealed **Heart of the Labyrinth**.
It is the largest and hardest mode, built for squads but playable solo.

### 7.2 Map layout: 3×3 regions of 21×21 cells
```
┌─────────────┬─────────────┬─────────────┐
│  CATACOMBS  │ HEDGE MAZE  │  OSSUARY    │
│   anchor ◆  │  anchor ◆   │  anchor ◆   │
├─────────────┼─────────────┼─────────────┤
│ RIFT:       │  ✶ THE ✶    │ RIFT:       │
│ Burning     │  ✶HEART✶    │ Haunted     │
│ Garden      │  (sealed)   │ Grid        │
├─────────────┼─────────────┼─────────────┤
│ MAGMA FORGE │ FROZEN CRYPT│ ENERGY GRID │
│  anchor ◆   │  anchor ◆   │  anchor ◆   │
└─────────────┴─────────────┴─────────────┘
       ↻ the outer ring of 8 regions can rotate ("The Turn")
```
- Each of the 6 **world regions** keeps its own walls, hazards and monsters (80% of its monsters are native, 20% from anywhere).
- **Rift regions** mix two worlds:
  - **Burning Garden** (hedge + magma): hedges catch fire on their own and fire spreads.
  - **Haunted Grid** (energy + ossuary): skull-projecting fields, wraiths and skeletons together.
  - Rifts hold the best caches (Satchels, Phoenix Feathers, rare weapons) and the Warden's lair.
- Regions connect through **gates** (2 per shared border).

### 7.3 Regional shifts and The Turn
- **Regional shifts:** each outer region shifts on its own 3:30 timer, staggered by about 26 s. Some region is almost always shifting, so the minimap shows each region's countdown and route planning becomes the skill.
- **The Turn** (every 7:00 on Normal): the **whole outer ring slides one slot clockwise** over 8 s, like a combination lock. Border gates close during it, and the realigned gates create new routes between worlds. The Turn itself does no crush damage. It disorients, and anyone standing in a gate cell is pushed inside.
- **Anchor Crystals:** each world region has one. **Destroying an anchor freezes that region forever (no more shifts there)**, but the labyrinth gets angrier: the remaining regions shift 15 s sooner.

### 7.4 Objective
1. Destroy all **6 Anchor Crystals**. Each one is guarded by its world's shift-spawn elite plus a local puzzle: plates, levers, burning a hedge, EMP-ing a field, and so on. An anchor takes one explosive or 3 heavy attacks.
2. At the next Turn the Heart's gates open, and the **final boss** begins.
3. Defeat the Heart, then escape: a 30 s run through the collapsing labyrinth toward daylight.

### 7.5 Nightmare modifiers
Sanity is always on. Torches burn 1.5× faster. Elites are twice as common. The Warden roams the whole map. Checkpoints are saved after each anchor. A full run takes about 40–70 minutes.

### 7.6 Final boss: The Heart of the Labyrinth
| Phase | Heart HP | What happens | How to win |
|---|---|---|---|
| 1. Shielded | 100 → 70% | A giant floating stone core is protected by a shield powered by 4 vents. Monster waves from every world | Destroy the 4 vents with explosives, fire or energy. In co-op, twin levers drop the shield faster |
| 2. Exposed | 70 → 35% | The arena (a 7×7 mini-maze) **shifts every 45 s** with a 15 s warning. The core fires stone shards | Survive the shifts on sigils and damage the core with any weapon |
| 3. Fused | 35 → 0% | **The Warden fuses with the Heart.** The arena shifts every 30 s. Every 20 s all lights go out for 5 s and Shades appear | Keep light up, stun with grenades and fire, finish the core |

### 7.7 How it stays smooth (detail in §20.6)
Only the region you are in and its neighbors are loaded and drawn. The server only
simulates regions with players in them. Nightmare uses 256 px textures on Low and Medium.

---

## 8. Player

### 8.1 Stats
| Stat | Value |
|---|---|
| Health | 100 |
| Stamina | 100. Sprint drains 15/s. Regenerates 20/s after 1 s of rest |
| Walk / sprint / crouch speed | 3.5 / 6.0 / 1.8 m/s |
| Size | Radius 0.35 m, eye height 1.65 m |
| Weight effect | Medium item −10%, heavy item −20% stamina regeneration |
| Tired (play-test change) | Below 30% stamina your legs get heavy: speed falls to 60% at 0. At 0, sprint is locked until stamina is back to 35. Swinging costs stamina, and a swing without enough is weak (half damage) |

### 8.2 Noise and visibility (the torch trade-off)
| Action | Noise radius (measured along paths) |
|---|---|
| Crouch | 1 m |
| Walk | 6 m |
| Sprint | 16 m |
| Melee hit / heavy attack | 10 / 12 m |
| Open a cache | 8 m |
| Bone pile (Ossuary) | 12 m |
| Grenade | 40 m |
| Carrying runes | +2 m to everything |

| Your state | Monsters can see you from |
|---|---|
| In darkness | 8 m |
| Holding a lit torch or lantern | 20 m (candle 12 m) |
| Crouching | ×0.7 |

**Light helps you see monsters, but it also lets them see you.**

### 8.3 Health, healing and death
- No passive health regeneration. You heal with items or by standing on sigils (up to 50%).
- **Solo:**
  - **Second Wind** once per floor: at 0 HP you are downed for 10 s and can use a Medkit or Herbs on yourself. Otherwise you die.
  - On death, the floor restarts with a new layout, using your inventory from the last checkpoint. Retries depend on difficulty (§2).
- **Co-op:** downed, revive and Spirit rules (§12.3).

### 8.4 Sanity (Floor 3+, always on in Nightmare)
- The meter rises 1/s with no light within 6 m and falls 2/s in light.
- **50+:** whispers and a distorted screen edge.
- **75+:** fake footsteps and fake monster silhouettes. They are harmless and only on your own screen.
- **90+ in co-op:** a fake teammate silhouette.
- **100:** max HP −20 until you return to light.
- The visual distortion can be turned off for accessibility. The gameplay effect stays.

### 8.5 Camera: FPP ⇄ TPP
| | First-person (FPP) | Third-person (TPP) |
|---|---|---|
| View | Eye height 1.65 m. FOV 75° (adjustable 65–90°) | Over-the-shoulder camera: 0.6 m right, 1.8 m pivot height, 2.6 m back. FOV 70° |
| Body | Hands and held item shown, drawn in a separate pass so they never clip into walls | Full character with animations |
| Comfort | Head-bob (toggle) | — |
| Wall collision | — | A spring arm checked against the maze grid with 0.25 m padding. Under 0.6 m from the character, the character fades with a dither effect (cheap, no transparency sorting) |
| Facing | Look direction | The character always faces the camera direction (simple and reliable for touch) |
| Extras | — | Shoulder swap (long-press the camera button) |

- The switch takes a 0.3 s smooth blend. It is a per-player choice and visual only: the rules are identical in both views.
- In co-op, teammates always appear as full characters with player-colored outfits and name tags.
- **Accepted trade-off:** TPP lets you peek around corners. That is fine in a co-op PvE game, and fog and darkness still limit what you see.

---

## 9. Inventory & items

### 9.1 Slots
```
[ MAIN HAND ]   weapon or tool
[ OFF HAND  ]   light OR shield   ← choose: see in the dark or block attacks
[ BODY      ]   armor
[ BACKPACK  ]   3 slots (5 with a Satchel)
```
- **Stacking:** Grenades and other throwables 3 per slot, Medkits 2, Herbs 3, Water Flask 2.
- **Rune Stones take a backpack slot each.** If the carrier is downed, the runes drop and glow (they can be pinged).
- **Actions:** tap a slot to equip or use. Long-press for **Drop / Give to nearest teammate (within 3 m) / Swap**.
- **Auto-pickup** for lights and consumables when a slot is free (can be turned off).
- **Durability** shows as pips on the slot. Broken items disappear with a crack sound.

### 9.2 Melee and ranged weapons
Heavy attack = hold Attack for 0.6 s: ×1.8 damage, ×2 stamina, extra knockback.

| Weapon | Type | Damage | Hits/s | Reach | Stamina | Durability | Weight | Special | Found in |
|---|---|---|---|---|---|---|---|---|---|
| Fists | Blunt | 5 | 2.0 | 1.4 m | 4 | ∞ | – | Always available | – |
| Baseball Bat | Blunt | 15 | 1.6 | 2.0 m | 8 | 40 | Medium | Knockback 1.5 m | Catacombs, common |
| Sword | Slash | 28 | 1.0 | 2.4 m, 100° arc | 12 | 60 | Heavy | Hits up to 3 targets | Catacombs; rare elsewhere |
| Fire Stick | Fire | 10 + burn 4/s for 3 s | 1.4 | 1.8 m | 6 | 25 | Light | Gives **14 m** light (play-test change, was 5 m). **Throw once:** fire pool 5 s, lights the area, burns hedges | Catacombs, Hedge |
| Machete | Slash | 18 | 1.5 | 2.0 m | 7 | 50 | Light | Cuts thin hedges (2 s) | Hedge |
| Slingshot | Ranged blunt | 8 | 1.2 | 20 m | 3 | 25 pebbles | Light | Quiet (3 m noise). Can hit distant drones and bats | Hedge |
| Mace | Blunt | 24 | 0.9 | 2.0 m | 11 | 70 | Heavy | Skeletons don't re-form | Ossuary |
| Energy Baton | Energy | 16 + stun 1 s | 1.3 | 2.0 m | 7 | 30 charges | Medium | ×3 vs Drones | Energy Grid |
| Ice Pick | Slash | 20 | 1.4 | 1.8 m | 7 | 50 | Light | No slipping while held | Frozen |
| Heavy Hammer | Blunt | 40 | 0.7 | 2.2 m | 18 | 50 | Heavy | Heavy attack **breaks an interior wall** (once per 60 s) | Magma |

### 9.3 Throwables (hold Throw to aim with an arc preview, release to throw)
| Item | Effect |
|---|---|
| **Grenade** | 80 damage at the center, falling to 20 at 3.5 m. 2.5 s fuse. **Breaks an interior wall within 1 m until the next shift.** 40 m noise |
| Fire Bomb | Fire pool, 3 m radius, 6 s: 8 damage/s plus burn. Burns hedges and warms you (Frozen) |
| EMP Grenade | 5 m radius: field walls off for 20 s, drones stunned 8 s, 2× damage vs Phase Wraith |
| Flare | Beam visible to the whole team **through walls** for 15 s. Lights a 10 m radius for 30 s and scares Shades |
| Glow Stick | Cold light, 5 m radius for 120 s. Can be thrown to light a spot |

### 9.4 Lights (off hand)
| Light | Radius | Burn time | Notes |
|---|---|---|---|
| Torch | 9 m | 180 s | Fire: scares Shades and wolves. Can be thrown and keeps burning. Relight with Flint |
| Lantern | 7 m | 400 s | Fire. Steady light. Can't be thrown |
| Candle | 4 m | 240 s | Fire. Monsters see you from 12 m instead of 20 m |
| Glow Stick | 5 m | 120 s | Not fire: doesn't scare wolves, but Shades avoid it |
| Wall sconce | 8 m | Until the next shift | Light it with any fire item |
| **Fire Stick** (weapon hand) | **14 m** | 6 hits | The widest light you can carry, and it still fights |
| **Night Goggles** (backpack) | **18 m**, green | 90 s battery | Not a light: you see in the dark but the torch is put away, so monsters spot you from closer. Tap the slot to put them on or off |

**How far you see (play-test rule):** the dark beyond your light is solid black fog, so what you hold decides your sight. No light (torch burnt out): **3.5–4 m**, embers only. Torch: **9 m** (down to 4.5 m as it burns out). Fire Stick: **14 m**. Night Goggles: **18 m** in green. Wall sconces and fire pools light their own area. Torches and Night Goggles are guaranteed spawns on every floor (a torch 6+ steps from the start, goggles 8+ steps), on top of the random table.

### 9.5 Armor and defense
| Item | Slot | Effect |
|---|---|---|
| Leather Vest | Body | −20% damage, 150 armor points |
| Warm Cloak | Body | −10% damage, cold gain −60% |
| Fire-Resistant Armor | Body | −15% damage, fire and lava −60% |
| Wooden Shield | Off hand | Blocks 70% of frontal damage automatically when you're not attacking. 120 points. **Means giving up your light** |
| Shield Generator | Backpack (consumable) | Bubble absorbs 50 damage for 10 s |

### 9.6 Consumables and tools
| Item | Effect |
|---|---|
| Medkit (2/slot) | +60 HP over 2 s, or **instantly revives a downed teammate** at 60 HP |
| Herbs (3/slot) | +20 HP over 5 s. Cures burning |
| Water Flask (2/slot) | Puts out fire on you. Makes a Magma Golem brittle. Drinking it gives +10 HP |
| Holy Oil (2 uses) | Coats your weapon in fire for 30 s |
| Bone Charm | The next Shade or Skeleton hit on you misses |
| Flint (3 uses) | Fully relights a torch or lantern |
| Night Goggles (90 s) | See 18 m in the dark (green). The torch goes away while worn. Uncommon |
| Flare (1) | Throw: red light over 10 m for 30 s, seen through walls on the minimap |
| Chalk (20 marks) | Draws a glowing mark on a wall. Teammates see it. Erased by a shift |
| Compass (2 uses) | Points for 20 s to the nearest rune, or the altar once all runes are found, or the exit once it's open |
| Map Scroll | Reveals a 10-cell radius on the minimap (shared with the team) |
| Walkie-Talkie | Passive: clear long-range voice when proximity voice is on |
| Satchel | Passive, applied when picked up: +2 backpack slots for the rest of the run |
| Phoenix Feather (rare) | Revives a Spirit teammate. In solo: an automatic revive once |
| Stone Block | Carried in both hands (no slot). Weighs down a pressure plate |
| Lore Stone | Collectible. No slot |
| **Rune Stone** | Objective. 3 per floor. Takes a backpack slot |

### 9.7 Spawn rules
- **Tiers:** Common 60% / Uncommon 30% / Rare 10% (7% on Hard). Each world's table = the common pool + its themed items.
- **Dead ends** get 2× the spawn weight, which rewards exploring risky spots. Items never spawn on sigils.
- **After each shift**, 30% of untouched items move and 4–6 new items appear ("the labyrinth gives and takes").
- Cache Nooks hold 2 items of Uncommon tier or better. Item counts scale with the number of players (§12.6).

---

## 10. Combat
- **Melee:** each swing checks an arc in front of you (reach and angle per weapon) against monster hitboxes. **Aim assist** turns you up to 15° toward the nearest monster in that arc.
- **Throws:** arc preview, 10° aim-assist cone, projectiles bounce off walls.
- **Damage types and weaknesses:**

| | Blunt | Slash | Fire | Explosive | Energy | Notes |
|---|---|---|---|---|---|---|
| Stone / Ice / Magma Golem | ×1.5 | ×0.5 | Ice ×2, Magma immune | ×2 | ×1 | Knockback immune |
| Skeleton | ×1.5 (finisher) | ×0.75 | ✓ finisher | ✓ finisher | ×1 | Re-forms otherwise |
| Shade | only in light | only in light | ×2 | ×1 | ×1 | Invulnerable in darkness |
| Vine Stalker | ×0.5 | ×1.5 | ×2 | ×1 | ×1 | |
| Drone / Wraith | ×1 | ×1 | ×0.5 | ×1 | ×3 / ×2 | EMP stuns |

- **Status effects:** Burn (damage over time), Slow (web, cold), Stun, Shock (knockback), Root (vines).
- **Game feel:** 50 ms hit-stop on impact, small screen shake, monster stagger and flash, damage-direction indicator, vibration on hits, satisfying break and crumble effects.

---

## 11. Monsters

### 11.1 AI design
- **States:** Idle → Wander → Investigate (heard a noise) → Chase (saw you) → Attack → Flee (light or fire, for some types) → Return.
- **Perception:**
  - Sight: a 110° cone. Range depends on your visibility (§8.2). Line of sight is checked with a fast walk along the maze grid.
  - Hearing: noise travels along paths, not through walls.
  - Updated 5 times a second, spread across frames.
- **Navigation:** for each player, a **distance map** (a flood fill over the grid) is recomputed 4 times a second and after every shift. Chasing monsters just walk downhill on it, so there is no per-monster pathfinding cost. Wander and investigate use cached A*.
- **Behavior modules** combine into monsters: Melee, Ranged, Pack (flank via the second-best route), Ambush (hide in wall), Phase (ignores field walls), Light-averse, Regenerate, Patrol, Shift-spawn, Flying. **New monster = config + model**, no new AI code.

### 11.2 Monster roster
| Monster | World | HP | Speed (m/s) | Damage | Behavior |
|---|---|---|---|---|---|
| Crawler | Catacombs | 30 | 5.5 | 8 | Packs of 2–3, flanks |
| Cave Spider | Catacombs | 45 | 4.0 | 10 + web (50% slow for 3 s, 8 m range) | Waits at dead ends |
| Shade | Catacombs, Ossuary | 40 | 3.5 | 5/s drain | Invisible and invulnerable outside light. Flees light. Hunts players in darkness |
| Stone Golem | Catacombs (shift-spawn) | 200 | 2.2 | 30 | Slow, steps out of walls at shifts |
| Night Wolf | Hedge | 50 | **6.5 (faster than your sprint)** | 12 | Packs of 2–4, circles you, flees fire for 4 s |
| Vine Stalker | Hedge (shift-spawn) | 60 | 3.0 (8 while burrowed) | 14 + root 1.5 s | Hides inside hedges and ambushes |
| Skeleton | Ossuary (shift-spawn packs) | 50 | 3.8 | 12 | Re-forms after 8 s unless finished with Blunt, Fire or Explosive damage |
| Phase Wraith | Energy | 70 | 4.0 | 15 | Passes through field walls, blinks 6 m |
| Sentinel Drone | Energy (shift-spawn) | 40 | 4.5 (patrol) | 12 laser after a 2 s visible charge-up | Patrols lines and alerts others |
| Frost Bat | Frozen | 20 | 7.0 (flying) | 6 + cold +10 | Swarms of 4–6, dive attacks |
| Ice Golem | Frozen (shift-spawn) | 220 | 2.0 | 28 + slow | Freezing breath cone (cold +25) |
| Ember Imp | Magma | 25 | 5.0 | 10 fireball (12 m range) | Keeps its distance. Explodes on death (20 damage, 2 m) |
| Magma Golem | Magma (shift-spawn) | 250 | 2.0 | 32 + burn | Leaves a lava trail that lasts 4 s |

**Size (play-test rule): every monster is bigger than the player.** The hero is 1 unit tall; Crawler ×1.32, Grave Stalker ×1.42, Bone Knight ×1.75, the Warden ×2.5. Their reach grows with size (2.0–3.0 m) so they feel heavy and dangerous.

**Current build (Floors 1–6 all use the Catacombs look until the other worlds are made):** the roster is three KayKit skeletons. **Bone Crawler** (30 HP, fast, weak to blunt), **Grave Stalker** (45 HP, fastest, sees farther, weak to fire) and **Bone Knight** (140 HP, slow, steps out of the walls at each shift, takes half crush damage, weak to explosives). The table above stays the target roster.

**Elites:** a world monster with +100% HP and glowing eyes. One guards a Rune Vault on every floor, and they guard the anchors in Nightmare. They drop Uncommon+ loot.

### 11.3 The Warden (recurring hunter)
- A tall armored stone jailer. HP 1200 (scaled for co-op).
- Walks at 3 m/s. **Charges** at 7 m/s for 2 s after a 1 s roar telegraph. Grab = 45 damage.
- **Hunts by sound** (hears from 30 m along paths). Moves *through* walls during a shift and is immune to crushing. Puts out wall sconces.
- **Floors 3–5:** appears at the 2nd shift. Can't be killed: at 0 HP it is stunned for 15 s, then retreats and returns later. Grenades stun it for 5 s and fire makes it back off for 3 s.
- **Floor 6 showdown:** it guards the Exit Stairway in the Forge Gate. It is killable here and must be defeated (the exit window doesn't close during the fight).
- **Nightmare:** roams the whole map, then fuses with the Heart in the final phase.

### 11.4 Spawning
- Every 25–40 s while below the cap. Spawn cells are at least 6 steps from every player and out of view.
- At each shift, 1–3 shift-spawn monsters step out of walls at least 4 cells away.
- Monsters more than 20 cells away and unseen for 30 s are recycled (frees performance).

---

## 12. Co-op multiplayer (gameplay)

### 12.0 What v0.6 builds
- **Network:** the host's phone runs the world (monsters, items, chests, runes, Shift timer, exit) and talks directly to each guest over WebRTC (PeerJS). The free PeerJS broker only introduces the phones. Snapshots 12/s; the maze and Shift layouts come from the floor seed. Voice is a WebRTC mesh between all players.
- **Lobby:** Host a game → 5-letter code; Join with the code; the host picks difficulty and starts (2–4 players).
- **Rules built:** shared runes and altar; monsters hunt the nearest player; kills credit the killer (XP and kill shards); one pair of goggles per player near the start; downed 30 s with tap-to-revive (40% health); a fallen player spectates and returns on the next floor; anyone can take the team down the stairs; team wipe → the host retries the floor (retries by difficulty); monster count ×1.5 per extra player.
- **v0.7:** giving items (hold a slot near a teammate; a Medkit revives a downed one), teammates and pings on every map, shared exploration.
- **Not built yet:** Quick Match, late join, host migration, Spirit form, co-op puzzles, HP scaling, a TURN relay for strict mobile networks.

### 12.1 Rooms and lobby
- **Create Room** → 6-letter code (no confusable letters like O/0 or I/1) plus a share link (WhatsApp etc.).
- **Join with Code**, or **Quick Match** (joins a public room with the same mode and difficulty).
- **Lobby:** players with their colors, ready check, starting kit choice (§17), a voice test meter. The host picks mode and difficulty and can kick players.
- If the host leaves, the host role passes to the next player automatically (the server owns the game, so nothing breaks).

### 12.2 Team rules
- Runes found by anyone count for the team. The minimap is shared, as are chalk marks and map-scroll reveals.
- **Descend rule:** when **all standing players** are in the exit zone, the team descends. Downed players and Spirits come along automatically, but **a downed player left behind drops their backpack items**.
- Items can be given to teammates. Medkits can heal or revive teammates.

### 12.3 Downed, revive, Spirit
- **At 0 HP you're downed for 30 s.** You can crawl at 0.8 m/s, ping, talk and chat.
- **Revive:** a teammate holds Interact for 3 s (you come back at 30 HP), or uses a Medkit (instant, 60 HP).
- If time runs out, or you're crushed while downed, you become a **Spirit**. A Spirit floats through walls, can scout, ping and talk, but can't fight or carry items. Spirits revive at the next Rest Chamber, or instantly with a **Phoenix Feather**.
- **Team wipe** (everyone downed or a Spirit) → the floor restarts from the Rest Chamber checkpoint. On Hard, 3 wipes per run.

### 12.4 Co-op puzzles and their solo versions
| Puzzle | Co-op | Solo version |
|---|---|---|
| Pressure plates (Floor 2+) | Two players stand on two plates | Carry a **Stone Block** onto one plate (also allowed in co-op) |
| Twin levers (Floor 4+) | Two levers far apart, pulled within 1 s. Needs voice or quick-chat timing | One **timed lever**: 8 s to reach the gate |
| Heart shield (Nightmare) | Twin levers drop the shield faster | Destroy all 4 vents (slower) |

### 12.5 Joining and leaving
- Late joiners enter **only at a Rest Chamber**, between floors.
- A disconnected player has 60 s to rejoin and keeps their character. After that their items drop at their last position.

### 12.6 Scaling with player count
| Players | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| Monster count | ×1.0 | ×1.35 | ×1.7 | ×2.0 |
| Monster HP | ×1.0 | ×1.2 | ×1.4 | ×1.6 |
| Item spawns | ×1.0 | ×1.5 | ×2.0 | ×2.5 |
| Warden HP | ×1.0 | ×1.5 | ×2.0 | ×2.5 |
| Heart HP | ×1.0 | ×1.6 | ×2.2 | ×2.8 |

---

## 13. Communication & safety

| Feature | Detail |
|---|---|
| **Voice chat** | Push-to-talk (default) or open mic. Mute any player. Speaking icon over the head and in the team list |
| **Proximity voice** (setting) | Volume fades with distance and is muffled through walls. A **Walkie-Talkie** item restores clear long-range voice. Optional for Hardcore: **your voice makes noise monsters can hear** |
| **Text chat** | 120 characters max, 1 message/s, emoji, an overlay that fades. Optional word filter |
| **Quick-chat wheel** | "Follow me", "Danger!", "Safe zone here", "Need light", "Rune found", "Wait", "Help me!", "Thanks" |
| **Pings** | Tap Ping for a marker where you're looking: item, monster or location (detected automatically). Double-tap = "Danger" ping. Visible through walls for 10 s. **Fully usable without a mic** |
| **Team list** | Names, health, mic icon, downed or Spirit status, direction arrows |

**Safety (also required by Google Play for apps with chat):**
- Voice is **off by default with strangers** (Quick Match) and on by default with friends (room codes).
- Mute, **Block** (permanent: hides chat and mutes voice for that player on your device) and **Report** (sends the last 20 chat lines and player IDs to the server log).
- Nicknames are filtered. No accounts, no personal data, and voice is never recorded.

---

## 14. Controls, HUD and menus

### 14.1 Touch layout (landscape)
```
┌──────────────────────────────────────────────────────────────────┐
│ ♥▬▬▬▬ ⚡▬▬▬  🛡▬▬     ⏱ 3:42    ᚱ 1/3          [minimap]  [⏸]   │
│ team: Asha ♥▬▬ 🎙   Ravi ♥▬ ✝                              [📷]   │
│                                                                  │
│                 (left side: floating joystick)  (right: drag to look)
│                                                     [🎙] [💬] [📍]│
│                                              [✋]                 │
│        ( ◯ )                         [🧨]          [⚔ ATTACK]     │
│                                            [⬇]  [🏃]              │
│  [Main][Off][Body]  [B1][B2][B3]                                 │
└──────────────────────────────────────────────────────────────────┘
```
| Control | Behavior |
|---|---|
| Joystick (left 45% of screen) | Appears where the thumb touches. **Push to the outer ring = sprint** |
| Look (right side) | Drag to look. Adjustable sensitivity. Optional gyroscope aiming |
| ⚔ Attack | Tap = attack. Hold 0.6 s = heavy attack |
| 🧨 Throw | Hold = aim arc (drag to turn), release = throw, release on ✖ = cancel. Throws a Grenade, or the Fire Stick if you have no grenade |
| ✋ Interact | Contextual, appears only when relevant: pick up, open, pull, revive (hold), place rune, light sconce, chalk |
| ⬇ Crouch / 🏃 Sprint | Toggles (sprint also on the joystick) |
| 📷 Camera | Tap = FPP/TPP. Long-press = shoulder swap |
| Slots | Tap = equip or use. Long-press = drop / give / swap |
| Minimap | Tap = full map (the game doesn't pause, even in solo) |
| 🎙 / 💬 / 📍 | Push-to-talk. Tap = chat, hold = quick-chat wheel. Ping |

- **Layout editor:** move and resize every button. Left-handed mirror mode.
- **Bluetooth gamepads** are supported (standard mapping).

### 14.2 HUD
- Bars: health, stamina, armor.
- **Shift timer** (grows large under 30 s). Rune counter.
- Cold meter (Frozen only). Sanity shown as a screen-edge vignette.
- Slots with durability pips. Fog-of-war minimap showing teammates, pings and, in Nightmare, each region's countdown.
- **Sound direction arcs** (for accessibility). Damage direction indicator. Interaction prompt.
- The HUD updates 10 times a second (cheap).

### 14.3 Menu flow
```
Splash → "Tap to start" (unlocks audio) → MAIN MENU
  ├ Play Story ─► Kit select ─► Loading ─► Floor ─► Rest Chamber ─► … ─► Results
  ├ Nightmare / Endless / Daily (unlockable)
  ├ Co-op ─► Create Room | Join with Code | Quick Match ─► Lobby ─► Loading ─► …
  ├ Collection (kits, cosmetics, lore stones, records, achievements)
  ├ Settings
  └ How to Play
Pause: Resume · Settings · Controls · Leave (confirm). Back button = pause.
```

### 14.4 Settings
- **Graphics:** quality preset (Auto/Low/Medium/High), render scale, FPS cap (30/60), FOV, **brightness calibration screen**, head-bob, particles.
- **Camera & controls:** default FPP/TPP, sensitivity, invert Y, gyroscope, layout editor, left-handed mode, auto-pickup, aim assist.
- **Audio:** master, music, effects and voice volumes. Voice mode (push-to-talk / open / off). Proximity voice. Mic test.
- **Accessibility:** sound direction indicators, subtitles for audio cues, colorblind mode (sigils and pings use shapes as well as colors), text size, screen-distortion off, haptics on/off, reduced camera shake.
- **Game:** language (English at launch, ready for translation), chat filter, Quick Match voice default.

### 14.5 Onboarding
- The first-ever game is Floor 1 with contextual tips. **The first shift comes at 3:00** (not 5:00) so players learn the core mechanic early.
- Arrows point to the nearest sigil during the first warning. A "How to Play" page uses illustrated cards.

---

## 15. Audio & atmosphere
- **Ambience per world:** drips and chains / wind in leaves and crickets / whispers and rattles / electric hum / howling blizzard / bubbling lava.
- **Adaptive music in layers:** calm drone → tension at the warning → percussion when chased → crescendo at the shift.
- **3D sound:** sound comes from where it happens (cheaper method on Low/Medium, headphone-quality on High). Sounds through walls are **muffled** based on how much longer the path is than a straight line, which helps you locate monsters in the maze.
- At most 16 / 24 / 32 sounds at once (Low/Medium/High). Files are OGG, total ≤ 8 MB. Rumble, wind and noise are **generated in code**, which adds 0 MB.
- **Vibration:** shift rumble pattern, hits, a heartbeat at low HP, countdown ticks.

---

## 16. Art direction & assets
- **Style:** *stylized low-poly dark fantasy*. Chunky, readable shapes, procedural or hand-painted textures with strong light and dark contrast, and a limited palette per world (3–4 key colors plus a light color).
- Monsters get a cheap **rim light** so their silhouettes read in the dark. No gore.
- **Player characters:** one base model with 4 outfit colors by player slot (orange, teal, purple, lime, checked for colorblind players) and cosmetic patterns.
- Monsters: 500–2,500 triangles each.
- **UI:** carved stone and parchment theme, large touch targets (at least 48 dp), icons first.
- **VFX:** dust, embers, fireflies, snow, sparks and shift debris (particles reused from a pool). Chalk and scorch decals. Shader effects: sigil pulse, field scanlines, flowing lava cracks, Shade fade-in, hedge burn, wall rise and sink.
- **Asset sources (all CC0, free for any use):**
  - Quaternius: characters, monsters, animations
  - KayKit: dungeon pieces, skeletons
  - Kenney: UI, icons, sounds
  - Poly Haven: textures, scaled down
  - plus procedural generation in code
  - Every asset is logged in `ASSETS.md` with its source and license. In use now: KayKit Adventurers (hero, sword, bomb) and KayKit Skeletons (monsters, all animations), packed by `tools/build-models.mjs`.
  - Mixamo and paid packs are avoided to keep licensing simple.

---

## 17. Progression, saves & records
### 17.1 Hero level and skills (v1.2, replaces the v1.1 perks)
- **XP** from kills (more for Big and Giant monsters), runes, chests, surviving shifts and clearing floors. Each level adds +5 health, +3 stamina and +2% damage on its own.
- **Skill points:** 1 per level, 2 on every 5th level. Spend them any time by tapping the level badge (the game pauses), or in the Rest Chamber. The Rest Chamber can also refund all points.
- **8 skills, 5 ranks each.** Rank 1 is open from the start; rank *r* needs hero level 2·(r−1).

| Skill | Per rank | Extra |
|---|---|---|
| Vitality | +12 max health, +0.25 health/s regen | regen only after 8 s without damage |
| Stamina | +15 max stamina, +12% refill | |
| Strength | +10% melee damage, +12% knockback | weapons wear 8% slower per rank |
| Agility | +3% move speed | rank 1 unlocks **Dash** (dodge ~3.5 m, untouchable for 0.35 s, 10 stamina; cooldown 7 s → 3.4 s at rank 5) |
| Night Sight | see 1.3 m farther (half as much with a light in hand), +15% dim light | |
| Invincibility | +0.12 s safety after each hit | rank 1 unlocks **Stone Skin** (3 s → 5 s of no damage except a Shift crush; cooldown 80 s → 48 s) |
| Stealth | −10% noise | backstab ×2.3 → ×3.5 |
| Survival | heals +15%, torches +12% longer | +12% item drops |

- **Backstab:** a hit on a monster that has not noticed you, from behind, deals ×2 or more.
- **Combo:** the 3rd hit within 1.2 s is a finisher (×1.5 damage, ×1.6 knockback).
- **Awareness markers:** a yellow **?** over a monster that heard something, a red **!** when it has seen you.
- Damage numbers float up from every hit.
- Saves from v0.3 with perks are converted: each perk taken becomes a free skill point.

**Starting kits** (choose one at the start of a run):

| Kit | Items | Unlocked by |
|---|---|---|
| Wanderer | Torch + Chalk | Default |
| Brawler | Baseball Bat + Torch | Reach Floor 2 |
| Medic | Medkit + Herbs + Candle | Revive 5 teammates, or finish Floor 2 solo |
| Scout | Compass + Map Scroll + Glow Stick | Reach Floor 3 |
| Demolisher | Grenade ×2 + Torch | Reach Floor 4 |
| Pyro | Fire Stick + Flint | Reach Floor 5 |

- **Rest Chamber**, between floors:
  - heal to full (Easy/Normal), +50 HP (Hard) or +30 HP (Hardcore)
  - **Swap Shrine**: trade 2 items for 1 random item of a higher tier
  - rearrange items with the team
  - read lore, ready up
  - the doorway shows the next world
- **Cosmetics** (visual only): outfit colors and patterns, flame colors (a blue torch flame, for example), a sigil emote. Earned through achievements.
- **Records and achievements**, for example:
  - deepest floor, fastest floor, shifts survived, **monsters crushed by shifts**
  - "Stone Cold": crush 10 monsters
  - "Lights Out": finish a floor without a light source
- **Saves:** settings, profile (nickname, anonymous device ID), unlocks, records, and the solo run checkpoint (mode, difficulty, floor, inventory, stats, retries). Written at each Rest Chamber and each Nightmare anchor. The save format is versioned so updates never break old saves.
- **Co-op checkpoint:** saved on the host's phone. "Continue run" re-creates the room so the same players can rejoin.

---

# PART B — TECHNICAL DESIGN

## 18. Technology stack
| Area | Choice | Notes |
|---|---|---|
| Language | **TypeScript** (strict) everywhere | Changed from JavaScript: shared types between game and server catch bugs early |
| Repo layout | Monorepo with npm workspaces: `shared`, `client`, `server` | |
| 3D | **three.js** (latest stable, version pinned) | WebGL2 |
| Build | Vite | |
| UI | Plain DOM + CSS with small helpers | No React: less overhead and fewer memory spikes |
| Audio | Web Audio API | |
| Physics | **None.** Custom collision against the maze grid | Faster and fully predictable (§19.5) |
| Android | **Capacitor** (latest stable) + official plugins | |
| Server | Node.js LTS + **Colyseus** + @colyseus/schema | Rooms, matchmaking, delta state sync, reconnection |
| Voice | WebRTC (built into the browser and WebView) | |
| Tests | Vitest (unit), Playwright (browser), headless bot simulation (Node) | |
| Code quality | ESLint + Prettier | |
| Assets | gltf-transform (mesh compression + KTX2 textures), ffmpeg → OGG | |
| CI/CD | GitHub Actions | |
| Hosting | Game server in Docker on Fly.io / Render / Railway. Web test build on GitHub Pages. TURN relay from Metered or Cloudflare | |

## 19. Architecture

### 19.1 Overview
```
            ┌──────────────── packages/shared (pure TypeScript, no 3D) ────────────────┐
            │ rng · maze gen · shift rules · items · combat · monsters/AI · sim step    │
            └──────────────▲──────────────────────────────────────▲───────────────────┘
                           │                                      │
 ┌────────────── client (phone) ───────────────┐        ┌───────── server (Node) ─────────┐
 │ Input ─► LocalSim (solo: runs shared sim)    │  WSS   │ Colyseus LabyrinthRoom          │
 │       └► NetSim (co-op: predict own player,  │◄──────►│  authoritative sim @30 Hz       │
 │                 interpolate others)          │        │  state patches @20 Hz + events  │
 │ Presentation: three.js, audio, UI, haptics   │        │  voice signaling relay          │
 │ Voice ◄────────── WebRTC peer-to-peer / TURN relay ──────────► teammates' phones        │
 └──────────────────────────────────────────────┘        └─────────────────────────────────┘
```

### 19.2 Simulation vs presentation
- The **Sim** is plain data (entities with Transform, Health, Inventory, AI, Status…) plus systems: movement, collision, combat, AI, items, shift, spawner, status effects, noise. It **never touches three.js**, so the same code runs on phones and on the server.
- **Presentation** reads the Sim state each frame and interpolates. It listens to an **event bus** (ShiftWarning, Hit, Death, ItemPicked…) to trigger sounds, effects and vibration.
- **Solo:** the Sim runs on the phone. **Co-op:** the server runs the Sim, and the phone only predicts the player's own movement.

### 19.3 Game loop
- Fixed **30 Hz simulation tick**. Rendering runs at the display rate, capped at 30 or 60, and interpolates between ticks.
- Input is read every frame and applied on the next tick.
- Rendering stops when the app is backgrounded or paused. Menus render at 30 fps or stay static.

### 19.4 Maze data
- Grid stored in a `Uint8Array`: each cell stores only its **East and South walls**, so every wall is stored exactly once and can never disagree. A parallel array stores flags (sigil, cracked, prefab, hazard…).
- Network layout = 2 bits per cell: **29×29 ≈ 211 bytes, 63×63 ≈ 1 KB.**

### 19.5 Collision and line of sight (no physics engine)
- Players and monsters are circles (r 0.35 m) tested against the wall boxes of the 3×3 nearby cells, with push-out and wall sliding.
- Projectiles and line-of-sight use a fast walk along the grid cells (Amanatides–Woo DDA). Melee uses an arc-vs-circle test.

### 19.6 Monster navigation
- One flood-fill distance map (`Uint16Array`) per player, refreshed 4 times a second and after shifts: about 0.1 ms on 841 cells. Chasers follow the downhill direction, and wanderers use cached A*.
- Monsters more than 30 m away update their AI once a second and their animation not at all.

### 19.7 Data-driven content
Content lives in `shared/data/`: `worlds/*.ts`, `items.ts`, `mobs.ts`, `floors.ts`, `difficulty.ts`, `loot.ts`. Balancing means editing numbers, not code (see Appendix A).

### 19.8 Project structure
```
labyrinth-dungeon/
  packages/
    shared/src/
      rng/  maze/ (generate, braid, guarantee, shift, prefabs)  sim/ (world, systems/*)
      ai/   (perception, flowField, astar, behaviors/*)  combat/  items/  net/ (protocol, layoutCodec)
      data/ (worlds/*, items, mobs, floors, difficulty, loot, kits)
    client/src/
      main.ts  boot/ (benchmark, loader)  core/ (input, audio, haptics, save, events)
      render/ (renderer, presets, adaptiveRes, lightPool, lightMask, chunks, shaders/*)
      world/ (mazeView, shiftAnim, sky, fog, props)  camera/ (fpp, tpp, switch)
      entities/ (playerView, mobView, itemView, characterModel)  fx/ (particles, decals)
      net/ (netClient, prediction, interpolation, voice, chat, pings)
      ui/ (hud, joystick, menus, lobby, minimap, chatWheel, settings, layoutEditor)
      public/assets/ (models .glb, textures .ktx2, audio .ogg)
    client/android/          # Capacitor Android project
    server/src/
      index.ts  rooms/LabyrinthRoom.ts  schema/*  matchmaking.ts  voiceSignal.ts
      turnCredentials.ts  moderation.ts  Dockerfile
  tools/ (asset pipeline, bot-sim, perf tests)
  .github/workflows/ (ci.yml, android.yml, server-deploy.yml, pages.yml)
  GAME_DESIGN.md  ASSETS.md  PRIVACY.md
```

## 20. Rendering & performance (smooth on most devices)

### 20.1 Targets
| Device class | Example | Target |
|---|---|---|
| Low-end | 3 GB RAM, Android 8+, Mali-G52 / Adreno 610 class GPU | **Steady 30 fps** (Low preset) |
| Mid-range | 4–6 GB RAM, Adreno 618 / Mali-G57+ | **60 fps** (Medium) |
| High-end | Flagships | 60 fps (High) |
| **Baseline test phone** | **Samsung Galaxy M21** (Exynos 9611, Mali-G72 MP3, 4–6 GB RAM, 1080×2340) | Medium preset with adaptive resolution; must hold 30+ fps on Low |
| Minimum | Android 8+ with **WebGL2** and an updated Android System WebView | Unsupported devices see a friendly message |

### 20.2 Quality presets (chosen automatically, can be changed)
Four tiers so the same game suits a cheap phone, a flagship, a tablet or a PC (v1.2: Ultra added, bloom moved to Medium).

| Setting | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Meant for | old / budget phones | most phones and tablets | recent mid and high-end phones | flagships, PCs |
| FPS target | 30 | 60 | 60 | 60 |
| Pixel ratio cap (× adaptive 0.6–1.0) | 1.0 | 1.25 | 1.75 | 2.0 |
| Dynamic light pool | 2 | 4 | 6 | 8 |
| Materials | Lambert (cheapest) | Phong + normal maps | PBR (Standard) + normal maps | PBR, 1024 px textures, ×8 anisotropic |
| Post-processing (bloom + colour grade + vignette + grain, one combined pass) | Off: CSS vignette, plain tone mapping | Lite: bloom at 40% resolution, 4 blur levels | Full: bloom at 60%, 6 levels, MSAA ×2 | Full, MSAA ×4 |
| Floating dust / embers / snow | 35% | 70% | 100% | 100% |
| Fog / view distance | 18 m | 24 m | 30 m | 36 m |
| Shadows | Blob shadows | Blob shadows | Blob shadows + light-mask occlusion (§20.4) | same |
| Concurrent sounds | 16 | 24 | 32 | 32 |

Flames everywhere (hand torch, wall torches, fire stick) are an animated noise shader on a camera-facing quad, the same cost on every tier. Glowing eyes and fire are drawn brighter than white so bloom picks them up.

**Auto-detect** on first launch:
- a 3-second benchmark scene that measures frame time
- the GPU name, checked against lists of known weak GPUs (old Mali, Adreno 5xx and below, PowerVR, Intel HD), strong mobile GPUs (recent Adreno 7xx, Mali-G7xx, Xclipse, Apple) and desktop GPUs
- device memory and CPU core count

**Auto steps both ways (v1.2):** on Auto, if the frame rate stays low after the render scale has reached its floor, the game drops one tier and remembers that tier as a ceiling for this device. After 25 s of smooth play at full scale it tries one tier higher, never above the remembered ceiling.

### 20.3 Rendering techniques
1. **Instanced, chunked walls:** walls are grouped into 8×8-cell chunks, each one instanced mesh, so a chunk outside the view is skipped entirely. A whole floor is a handful of draw calls.
2. **Wall animation in the vertex shader:** a per-wall "rise" value animates sinking and rising on the GPU. During a shift only changed walls update, which is cheap.
3. **Fixed light pool:** three.js recompiles shaders when the *number* of lights changes, which causes stutter. So there are always exactly N lights, moved to the nearest light sources and dimmed to 0 when unused. Distant torches, fields and lava glow through emissive materials at almost no cost.
4. **Shader warm-up:** every material is compiled behind the loading screen, so nothing compiles mid-game.
5. **Post-processing only where it pays:** on Low the vignette and damage flash are **CSS overlays at zero GPU cost**. On Medium and up they move into the single combined grade pass (the `postprocessing` library merges bloom, grading, vignette, hurt tint and grain into one full-screen shader), so they cost nothing extra there either. The FPP hands are drawn after the world inside the same composer.
6. **Cheap tricks for expensive looks:**
   - ice refraction → fresnel + a pre-baked reflection map
   - energy fields → additive scanline shader, no depth writes, limited overdraw
   - the Shade fade-in → a distance-to-light shader uniform
7. **Low-poly + LOD:** far monsters use simpler meshes and slower animation updates. Off-screen monsters don't animate.
8. **Separate pass for FPP hands:** render the world, clear depth, then render the hands (a few hundred triangles).

### 20.4 Light leaking through walls (a known problem and its fix)
Without shadow maps, torchlight passes through walls and lights the floor of the next
corridor. That looks wrong and leaks information. **Fix: a light visibility mask.**
- For each pooled light, the CPU walks the grid to find which cells it can actually reach. That is cheap and only recomputed when the light changes cell or the maze shifts.
- The result is written into a small data texture with 1 texel per cell and 1 bit per light.
- The floor and wall shaders read it and switch off light from sources that can't see that cell.
- This works on all presets, avoids costly shadow maps, and gives clean corridor lighting.

### 20.5 CPU, memory and stutter
- **No per-frame allocations:** objects are reused, and pools are used for items, projectiles, particles, monsters and audio nodes. This avoids garbage-collection hitches.
- AI is spread across frames. Distance maps are tiny. The HUD updates 10 times a second.
- **One world loaded at a time** (Story): the old world's assets are freed in the Rest Chamber and the next ones loaded.
- Respects thermal limits: if FPS keeps dropping, adaptive resolution lowers first, then the preset is suggested to step down.

### 20.6 Nightmare streaming
- The 9 regions are separate chunks. Only the **current region and its neighbors** are drawn, and at most 3–4 worlds' assets are in memory.
- 256 px textures on Low/Medium. Monsters in far regions sleep, both on the server and in solo.
- The Turn moves whole region groups (a transform animation). Collision uses region-local coordinates, so the ring rotation is just a change of offsets.

### 20.7 Budgets (checked automatically in CI where possible)
| Budget | Low | Medium | High |
|---|---|---|---|
| Draw calls | ≤ 60 | ≤ 100 | ≤ 150 |
| Triangles on screen | ≤ 80k | ≤ 150k | ≤ 300k |
| GPU texture memory | ≤ 64 MB | ≤ 128 MB | ≤ 192 MB |
| Frame time, 95th percentile | ≤ 33 ms | ≤ 16.7 ms | ≤ 16.7 ms |

- Total app memory ≤ 300 MB (≤ 350 MB in Nightmare).
- APK ≤ 40 MB.
- Cold start ≤ 6 s on mid-range phones. Floor load ≤ 3 s.

### 20.8 Adaptive resolution
- The game checks the frame-time average over 2 s.
- If it's more than 15% over target, render scale × 0.9 (minimum 0.6).
- If it stays more than 20% under target for 5 s, render scale × 1.05.
- A debug FPS / memory / draw-call overlay is available from day one (Settings → Show FPS and performance stats; off by default for players).
- Frame time is smoothed (a short running average) before it drives movement, so a single slow frame does not make the camera jump.
- UI animation (menus, banners, damage numbers, bar changes) uses GSAP and only `transform` and `opacity`, which the phone's compositor animates without re-laying out the page.

### 20.9 Screen sizes: every Android phone and tablet (play-test addition)
- **One UI scale** (`--u`) is set from the screen: about 1.0 on a typical phone held sideways (~860×400 CSS px), down to 0.72 on small phones and up to 1.45 on tablets. Every HUD size (bars, buttons, slots, minimap, joystick radius, text) is multiplied by it, so the layout looks the same on a 5" phone and a 12" tablet.
- Menus and panels grow up to ×1.3 on tablets and scroll on small phones.
- Safe areas (notches, rounded corners, gesture bars) keep buttons clear.
- Phones play sideways only. Tablets and unfolded foldables can also play upright (Android 16+ ignores a landscape lock on large screens); the camera then widens its view so you see as much to the sides as on a 3:2 screen.
- Checked at 568×320, 640×360, 740×360, 892×411 (Galaxy M21), 1024×768, 1280×800 and 800×1280 (upright tablet) with no overlapping controls.

## 21. Networking (co-op)

### 21.1 Model
- **Server-authoritative:** the server owns the maze, shift timer, monsters, items, damage, runes and exit. This makes desync and cheating very hard.
- **Rates:**
  - server simulation: 30 Hz
  - state patches: 20 Hz (Colyseus delta encoding: only changes are sent)
  - client input: 30 Hz, with sequence numbers
- **Own player:** predicted locally using the shared movement code and corrected when the server disagrees by more than 0.3 m. **Others:** smoothly interpolated about 100 ms behind.
- **Melee:** the client sends "attack at tick N facing X". The server checks the hit with a small lag tolerance, and the client shows hit effects immediately.
- **Pickups:** shown immediately, confirmed by the server, and rolled back if another player got there first.

### 21.2 Messages
| Client → Server | Server → Client |
|---|---|
| input, attack, heavy, throw, use, interact, pickup, drop, give, ping, chat, quickchat, ready, kit, rtc:signal | state patches, `shiftWarn{cycle, at}`, `shiftStart{cycle, at, layout}`, damage, downed, revive, spirit, runePlaced, exitOpen, floorComplete, chat, ping, rtc:signal, kick, versionMismatch |

### 21.3 Time sync
Ping exchanges at join and every 10 s estimate the server clock offset. Shift animations start at the same server time on every phone.

### 21.4 Shift sync
The server sends the **complete new layout** (211 B to 1 KB) instead of relying on every
phone generating the same maze. That removes the "two phones generate different mazes"
risk entirely. Seeds are still used for solo, Daily and replays.

### 21.5 Bandwidth (per player)
| Traffic | Downstream | Upstream |
|---|---|---|
| Game state | ~5 KB/s (4 players + ~16 nearby monsters, compact numbers, only changes) | ~0.4 KB/s |
| Voice (Opus 24 kbps ≈ 3 KB/s per talker) | up to ~9 KB/s when 3 teammates talk | ~9 KB/s while you talk (3 peers) |
| **Typical hour of play** | **~15–25 MB** (worst case ~50 MB) | |

### 21.6 Rooms, reconnection, versions
- `joinOrCreate` with filters for Quick Match. Room codes are kept in memory on the server; moving to multiple servers later needs a shared store (Redis).
- **Reconnection** has a 60 s window, and the client reconnects automatically when the app returns from the background.
- **Version check:** the client and server compare protocol versions. A mismatch shows "Please update".
- **Server endpoints:**
  - `wss://…` game connection
  - `/turn-credentials` short-lived voice-relay credentials
  - `/health`
  - `/version`
- **Validation:**
  - rate limits on every message
  - movement speed checks
  - inventory actions checked on the server
- **Server capacity:** a small 1 vCPU instance should host roughly 20–40 Story rooms. This is an estimate to confirm with a load test; Nightmare rooms are heavier.

## 22. Voice chat (technical)
- **WebRTC mesh:** each phone connects directly to each teammate (at most 3 connections), which is fine for 4 players. A media server is only needed for bigger groups.
- **Signaling** (offer/answer/ICE) goes through the Colyseus room. Connection setup tries **STUN** (direct) first and falls back to a **TURN relay** when mobile networks block direct connections. TURN credentials are short-lived and come from the server.
- **Audio:** mono Opus at 24 kbps, with echo cancellation, noise suppression and auto gain on. Push-to-talk switches the mic track on and off (instant, no reconnection).
- **Proximity voice:** each remote stream → Web Audio gain + low-pass filter driven by distance and walls. *Known Chrome quirk:* a remote WebRTC stream only plays through Web Audio if it is also attached to a muted `<audio>` element, so we do that.
- **Speaking indicator:** an audio level meter with a threshold.
- **Android:** RECORD_AUDIO and MODIFY_AUDIO_SETTINGS permissions are requested the first time voice is turned on. Bluetooth headsets are routed by Android. **Voice is tested in a Phase 0 spike** (§28) because it is a risk area.

## 23. Android integration
- **Capacitor** wraps the web game in an Android app that uses the phone's system WebView (kept updated through the Play Store).
- **Plugins:**
  - App: lifecycle and back button
  - Haptics
  - Preferences: saves
  - Screen Orientation: landscape lock
  - Status Bar and immersive fullscreen
  - Splash Screen
  - Keep Awake (community plugin)
- **Permissions:** INTERNET, RECORD_AUDIO (only when voice is used), MODIFY_AUDIO_SETTINGS, VIBRATE.
- **Lifecycle:**
  - Backgrounded → pause the game in solo, keep the connection for up to 60 s in co-op, and stop rendering.
  - Resumed → reconnect if needed.
  - Incoming call → audio pauses.
- Screen notches are handled with safe-area insets. The audio context is unlocked by the "Tap to start" screen.
- **Output:** a debug APK for testing and a signed **AAB** for the Play Store (required for new apps).

## 24. Build, test & deploy
- **Code lives in a GitHub repository** from Phase 0. This cloud workspace is temporary, so anything not pushed is lost.
- **CI on every push:** type-check → unit tests → build. Then:
  - the **web build** deploys to GitHub Pages, giving you a test link to open in Chrome on your phone
  - a **debug APK** is built as a downloadable artifact
- Tagged releases build a signed AAB (the signing key is stored as a GitHub secret).
- **Server:** Docker image, auto-deployed to the host from the `main` branch, with a health check.
- **Tests:**
  - **Unit (Vitest):**
    - maze connectivity across 10,000 seeds
    - safe-zone distance guarantee
    - the shift keeps anchors and stays connected
    - prefab placement, loot tables, inventory rules, damage math
    - the layout codec round-trips correctly
  - **Bot simulation:** headless bots play floors for each world and difficulty (1,000 runs each). They check that every floor is completable within the shift windows (no soft-locks) and give balance data such as how often players get crushed.
  - **Browser smoke and performance tests (Playwright):** scripted fly-throughs with a throttled CPU, recording frame times and draw calls. *Caveat:* this environment has no real GPU, so performance numbers here are only indicative. **Real-device testing is mandatory.**
  - **Network:** load test with bot clients, plus simulated latency and packet loss (200 ms / 2%).
  - **Devices:** your phone, at least one low-end phone (3 GB RAM, Mali-G52 class) and one mid-range phone. Then friends through closed testing.

---

# PART C — ANALYSIS

## 25. Pros & cons of key decisions

### 25.1 Engine choice
| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **Three.js + Capacitor** | Test link to your phone from day 1. One codebase for web, Android and later iOS. Small download. Can be fully built and tested in this cloud environment. Server shares the same TypeScript code | WebView adds overhead, so the top-end performance is lower than native. No visual editor (everything is code or procedural). More custom work (animation, collision). Some old phones have weak WebViews | **Chosen.** The performance risk is handled by the low-poly style, presets and an early performance spike |
| Godot 4 | Native performance, editor, animation tools, free | Hard to build and test here. Server would be a separate headless Godot build. Heavier web export | Strong alternative. Switching later means a rewrite |
| Unity | Most powerful, huge asset store | Large APK (50 MB+), licensing terms, can't be built here | Not suitable for this workflow |

### 25.2 Architecture choices
| Decision | Pros | Cons / mitigation |
|---|---|---|
| Server-authoritative (vs one phone as host) | No host advantage, the host can leave, very hard to cheat, works on mobile networks | Needs a hosted server (cost; free tiers sleep) → about $5/month once friends play regularly |
| Shared simulation package | Rules written once, solo works offline, bots can test balance | The simulation must stay free of three.js → enforced by lint rules |
| No physics engine (grid collision) | Very fast, predictable, tiny | No ragdolls or physics props → not needed in a maze. Grenades bounce with simple custom code |
| Voice via peer-to-peer mesh | No media server cost, low latency | Doesn't scale beyond about 6 players (we cap at 4). Mobile networks need TURN → relay included |
| No accounts | No login friction, little personal data | No cloud saves or friends list → post-1.0: Google Play Games sign-in |
| DOM-based UI | Sharp text, easy layout, no extra GPU cost | Must avoid heavy layout updates → HUD updates at 10 Hz and uses transforms |

### 25.3 Design choices
| Feature | Pros | Cons / mitigation |
|---|---|---|
| The Shift | Unique, memorable tension, a natural rhythm | Can feel random or unfair → 60 s and 30 s warnings, distance guarantee, sigil healing, crush damage tuned per difficulty |
| Darkness | Atmosphere and the light-reveals-you trade-off | Hard to see on phone screens and outdoors → brightness calibration, glints on items, rim light on monsters, minimum ambient light |
| Limited inventory | Real choices, team sharing | Annoying juggling → clear long-press menu, auto-pickup, Satchel, Swap Shrine |
| Procedural mazes | Endless replay value | Can feel samey → prefab rooms, 6 worlds, hazards, events, Rifts |
| Voice and co-op | Coordination is the best part of co-op | Complexity and safety issues → pings and quick-chat work fully without voice, plus safety tools |
| FPP + TPP | Player choice and comfort | Two camera modes and animation sets to maintain → shared rig, TPP uses a simple facing rule |
| Nightmare mega-map | Epic finale, combines everything | The heaviest content for performance and design → region streaming, regional simulation, **The Turn is a stretch goal** with a fallback |
| 6 worlds × unique monsters | Variety and progression | Large content load → behavior modules + configs, CC0 models, and the cut list (§28.3) |

## 26. Flaws found in earlier drafts, and how this version fixes them
1. **Nothing happens for 5 minutes on a first play**, so new players get bored before they learn the core mechanic. → The first-ever shift comes at 3:00, and the shift timeline adds 60 s and 30 s warnings.
2. **Camping on sigils** could make the game trivial. → Loot sits in corridors and dead ends, sigil healing is capped at 50%, cracked sigils from Floor 3, monsters target sigil campers during warnings, and the exit window forces movement.
3. **Unfair crushes** (no sigil nearby). → A generation guarantee: a sigil is always within 16–18 steps (§5.4), and the pre-shift cues are strong.
4. **Unclear what "being in a corridor" means.** → A precise rule: the character's center must be in a lit sigil cell (0.3 m grace), with visible crush pillars.
5. **Co-op puzzles would break solo.** → Every co-op puzzle has a solo version (Stone Block, timed lever).
6. **Solo had no answer to being downed.** → Second Wind once per floor.
7. **Light leaking through walls** without shadows (a visual bug in the earlier plan). → Light visibility mask (§20.4).
8. **Shader stutters** from changing light counts and from new worlds loading. → Fixed light pool and shader warm-up.
9. **The earlier plan promised a WebGL1 fallback.** Current three.js no longer supports WebGL1. → WebGL2 is required (almost all active Android devices have it), and other devices see a clear message.
10. **Voice bandwidth was overstated earlier** (30–50 KB/s). → Correct numbers: about 3 KB/s per talker (§21.5).
11. **Relying on every phone generating the same maze** was fragile. → The server sends the actual layout (≤ 1 KB per shift).
12. **A* in a Web Worker** was over-engineered. → Distance maps on the main thread are cheaper and simpler.
13. **Session length too long for mobile.** → Checkpoints at every Rest Chamber and Nightmare anchor, and floors of 10–20 min.
14. **Strangers' voice chat and Play Store rules.** → Voice off by default in Quick Match, mute / block / report, filtered nicknames, privacy policy.
15. **Burned hedges, grenade breaches and see-through fields** could trivialize mazes. → They are temporary (reset at shifts or after 60 s), items are limited, outer and vault walls are unbreakable, and fog limits vision through fields.
16. **The Frozen cold meter plus darkness was too punishing.** → Sigils are warm braziers, and the darkness becomes whiteout fog instead.
17. **Hedge foliage with transparency is slow on mobile GPUs.** → Opaque leafy meshes on Low; alpha cards only on higher presets.
18. **Sound-reliant design excludes deaf and hard-of-hearing players.** → Sound direction arcs and subtitles for audio cues.
19. **Nightmare made too repetitive** (the previous plan just repeated harder worlds). → It is replaced by The Convergence finale and Endless Nightmare.
20. **The Nightmare map could exceed memory.** → Region streaming and a cap of 3–4 worlds in memory.
21. **The work was not saved anywhere permanent.** This environment is temporary. → A GitHub repo from Phase 0.

## 27. Risk register
| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| 1 | **Scope too big** for the timeline | High | High | Build the MVP first. Content is data-driven. Strict cut list (§28.3) |
| 2 | Low-end performance inside WebView | Medium | High | Phase 0 performance spike on a real cheap phone, presets, adaptive resolution, budgets in CI |
| 3 | Voice fails in WebView or on mobile networks | Medium | Medium | Phase 0 voice spike, TURN relay, pings and quick-chat as full fallback |
| 4 | Stutter from shader compiles or garbage collection | Medium | Medium | Light pool, warm-up, pooling, no per-frame allocations |
| 5 | Inconsistent art from mixed asset packs | Medium | Medium | Few packs, shared materials and palette, procedural textures |
| 6 | Balance (solo vs 4 players, difficulty curve) | High | Medium | Scaling tables, bot simulations, tunable config, playtests |
| 7 | Play Store hurdles (12 testers for 14 days, chat rules) | High | Medium | Start closed testing early. Sideload APKs to friends meanwhile |
| 8 | Free server tiers sleep (first join takes up to ~1 min) | High | Low | "Waking up server…" message. Small paid plan when needed |
| 9 | Nightmare complexity (The Turn, streaming) | Medium | High | Built last. The Turn is a stretch goal; the fallback is regional shifts only |
| 10 | Darkness unreadable on phone screens | Medium | Medium | Calibration screen, minimum ambient light, rim lights, playtests outdoors |
| 11 | Motion sickness | Low | Medium | FOV slider, head-bob off, TPP option, reduced shake |
| 12 | Battery drain and heat | Medium | Medium | 30 fps cap option, thermal-aware scaling, stop rendering when paused |
| 13 | Old WebView or unsupported device | Low | Medium | WebGL2 check, minimum requirements listed on the store page |

---

# PART D — PRODUCTION

## 28. Roadmap

### 28.1 Phases
Size: **S** small · **M** medium · **L** large · **XL** very large. Every phase ends with a build you can play on your phone.

| Phase | Deliverable | Done when… | Size |
|---|---|---|---|
| **0. Setup & spikes** | GitHub repo, monorepo, CI, web test link, "hello" APK. **Spikes:** performance test of a 29×29 instanced maze on your phone; microphone + WebRTC inside the Capacitor WebView | The APK installs. The performance spike holds 30+ fps on a low-end class device. Voice works between 2 phones | M |
| **1. Walk the maze** | Catacombs maze generation, chunked walls, procedural stone, torch light + light pool + light mask, joystick and look controls, grid collision, **FPP ⇄ TPP**, quality presets, auto-detect, FPS overlay | Walk a 17×17 maze smoothly in both camera modes | L |
| **2. The Shift** | Timer, warnings, sigils, re-layout algorithm, wall shader animation, crush pillars, damage, guarantee tests | 10,000-seed tests pass. A shift every 5 min (3 min on first play) works | M |
| **3. Items & combat** | Inventory slots, spawns, loot tables, pickup / drop / swap, melee + heavy attacks, throwing, grenade wall breach, torch burn, chalk, durability | Every MVP item works, with HUD and slots | L |
| **4. Monsters** | AI framework (perception, distance maps, modules), Crawler, Spider, Shade, Stone Golem, spawning, crush-by-shift, hit feedback | Monsters chase, attack and get crushed correctly | L |
| **5. Floor loop (solo)** | Runes, altar, exit, Rest Chamber, Swap Shrine, menus, saves and checkpoints, difficulty, Second Wind, the Warden (stun-only), tutorial tips | **MVP: a complete solo game in the Catacombs** | L |
| **6. Worlds 2–4** | World system + Hedge Maze, Bone Ossuary, Energy Grid with their hazards, items and monsters | Floors 1–4 playable in order | XL |
| **7. Co-op core** | Colyseus server, lobby, codes, Quick Match, prediction and interpolation, synced shift (layout bitset), deploy | 4 phones see each other and survive a shift together | L |
| **8. Co-op gameplay** | Synced monsters, items, damage, runes, exit. Downed / revive / Spirit. Item giving. Plates and levers. Scaling. Reconnection | A full co-op floor playable start to finish | L |
| **9. Communication** | Text chat, quick-chat wheel, pings, voice (push-to-talk, open mic, mute, proximity, Walkie-Talkie), block / report / filter | **ALPHA: 4 worlds, co-op with voice** | M |
| **10. Worlds 5–6** | Frozen Crypt, Magma Forge, Warden showdown, kits and unlocks | The Story run (Floors 1–6) is complete | L |
| **11. Nightmare: Convergence** | 9-region map, streaming, regional shifts, anchors, Rifts, the Heart boss (3 phases), The Turn (stretch) | The finale is playable solo and in a squad | XL |
| **12. Atmosphere & polish** | Adaptive music, all sound effects, particles, haptics, sanity, accessibility options, cosmetics, achievements | **BETA** | L |
| **13. Release pipeline** | Signed AAB, store listing, privacy policy, data safety form, content rating, closed test (12 testers / 14 days), production server | Live on the Play Store (or sideload release) | M |
| **14. Tuning & extras** | Device-matrix performance pass, balancing with bot data, Endless mode, Daily Labyrinth | **1.0** | M |

### 28.2 Milestones
- **MVP (after Phase 5):** a full solo game in one world. The first point where the core fun can be judged. If the Shift isn't fun here, it is redesigned before adding content.
- **Alpha (after Phase 9):** 4 worlds plus co-op with voice. Friends playtest.
- **Beta (after Phase 12):** all content plus polish. Wide testing on many devices.
- **1.0 (after Phase 14):** release.

### 28.3 Cut list (what goes first if time runs short)
1. The Turn (keep regional shifts)
2. Sanity effects
3. Proximity voice (keep team voice)
4. Daily Labyrinth / Endless
5. High-preset extras (bloom, heat haze)
6. Quick Match (keep room codes)
7. Worlds 5–6 move to an update after 1.0

**Never cut:** the Shift, light and darkness, limited inventory, FPP/TPP, co-op with pings, and performance targets.

## 29. Decisions
**Made (13 Dec 2026):**
- Name: **Labyrinth Dungeon**.
- Baseline test phone: **Samsung Galaxy M21**.
- Code lives on GitHub. APKs are built by GitHub Actions.
- Distribution: **sideload test APKs on your own phone first**, then publish on the Play Store.

**Still open:**
1. **Money:** a free game, a paid game, or free with cosmetic purchases? (The design is free of pay-to-win.)
2. **Languages** at launch: English only, or others too?
3. **Horror level:** "creepy, no gore" (Teen rating, recommended), or darker?
4. **Online services** (needed at Phase 7): you create free accounts for the game server host and the TURN relay. I'll guide you step by step.

## 30. Release, legal & costs

### 30.1 Release checklist (Play Store)
- Google Play developer account ($25, one time). New personal accounts must first run a **closed test with at least 12 testers for 14 days** before production. This is the current Google rule; check it again at release time.
- Signed **AAB**. Must target the **recent Android API level** Google requires (raised every year).
- **Privacy policy** (hosted on GitHub Pages): microphone use, anonymous device ID, chat relay and reports.
- **Data safety form** and the **content rating questionnaire** (disclose violence/horror and user interaction/voice chat).
- **User-generated-content rules:** report and block features in the app (included in Phase 9).
- Store page: screenshots, a short trailer, minimum requirements (Android 8+, WebGL2).

### 30.2 Legal
- All assets are CC0 or made by us, logged in `ASSETS.md`.
- Original names, creatures and story. The moving-maze idea is generic, but there are no Harry Potter (or other franchise) names, characters or designs.
- Check the final name for existing games and trademarks before release.

### 30.3 Costs
| Item | Cost |
|---|---|
| Development tools, libraries, CC0 assets | Free |
| GitHub (repo, Actions, Pages) | Free tier is enough |
| Google Play developer account | $25 one time (optional if you sideload) |
| Game server | Free tier (sleeps when idle) or about $5–10/month |
| TURN relay for voice | Free tier for small groups. Paid per GB beyond that |
| Domain name (optional) | About $10/year |

---

## Appendix A — Example world config (data-driven)
```ts
export const hedgeMaze: WorldConfig = {
  id: 'hedge',
  name: 'Hedge Maze',
  walls: { kind: 'hedge', height: 3.5, burnable: true, cuttable: 'thin', thornChance: 0.08 },
  sky: { kind: 'night', moon: true, stars: true },
  fog: { color: 0x0d1420, near: 4, far: 24 },
  ambient: 0x1a2233,
  shiftStyle: 'growWither',
  hazards: [{ type: 'thornWall', touchDamage: 5 }],
  roamingMobs: [{ id: 'nightWolf', weight: 1, pack: [2, 4] }],
  shiftSpawn: { id: 'vineStalker', count: [1, 2] },
  loot: { ...COMMON_LOOT, machete: 3, lantern: 2, herbs: 4, slingshot: 2, fireStick: 3 },
  sigil: 'flowerRing',
  ambience: ['wind_leaves', 'crickets'],
  particles: ['fireflies', 'mist'],
};
```

## Appendix B — Ideas after 1.0
- Google Play Games sign-in, cloud saves, friends list and global leaderboards
- iOS version (same code through Capacitor)
- New worlds: Sunken Ruins (flooded, swimming), Clockwork Vault (gears, timed walls), Mirror Maze (illusion walls)
- **Betrayal mode:** one secret saboteur in the squad
- Spectator mode for Spirits, replays of runs (seed + inputs)
- Custom seeds to share with friends, and a simple maze editor
