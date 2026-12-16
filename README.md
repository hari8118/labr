# Labyrinth Dungeon

A co-op survival-horror labyrinth game for Android: a dark stone maze whose walls **shift every 5 minutes**.
Stand on a glowing crossroads sigil or get crushed. The full design is in [GAME_DESIGN.md](GAME_DESIGN.md).

**Status (v0.7):** the complete solo game, six worlds, levels and skills, and **co-op for 2–4 players** with chat and
voice. What matches the plan and what is missing: [STATUS.md](STATUS.md).
- **co-op (v0.6):** one phone hosts and shows a 5-letter room code, up to 3 friends join with it over the internet. Same labyrinth for everyone, shared runes, monsters hunt whoever is nearest, revive downed teammates, descend as a team. Team chat with quick messages, and voice chat (🎤). Hold an item next to a teammate to give it to them; teammates and their calls show on everyone's map.
- **the Rune Altar (v0.7):** a carved dais with a glowing glyph circle, three obelisks and a crystal heart. Each rune flies into its obelisk and lights a path to the heart; the third wakes the altar.
- **main menu** with Continue (saved at the start of each floor), New run (4 difficulties, 6 starting kits unlocked by depth), How to play, Records
- the **Shift**: a 5-minute timer (3:00 for the very first one), rumble and bell warnings, walls sink and rise into a new layout, crush pillars in every corridor; from Floor 3 some sigils are cracked and go dark
- **3 Rune Stones** in far dead-end vaults (one is guarded), the **Rune Altar**, then a **stairway** down after the next Shift; a **Rest Chamber** with a **Swap Shrine** between floors; escape after Floor 6, then Endless
- **light decides how far you see**: about 4 m in the dark, 9 m with a torch, 18 m (green) with Night Goggles, 24 m (6 blocks) with the Fire Stick
- **skeleton monsters bigger than you** that hear, see, chase, flee fire and guard posts; **the Warden** hunts by sound from Floor 3, and guards the last exit
- **dungeon traps**: spike plates, dart walls, falling rocks and fire vents, re-set at every Shift (they hurt skeletons too)
- 19 item kinds in 3 tiers: bat, sword, fire stick, grenade, flare, medkit, herbs, torch, flint, night goggles, chalk, compass, map scroll, satchel, leather vest, wooden shield, phoenix feather, lore stones; stone chests in dead ends
- tap to attack, **hold for a heavy blow**; hold the throw button to aim with an arc; crouch to sneak
- stamina that matters, Second Wind once per floor, retries by difficulty
- first/third-person camera, grey mountain-stone walls, automatic graphics quality, a HUD that scales to every phone and tablet

## Install the test build on your phone
1. Open the **Releases** page of this repository on your phone and download `LabyrinthDungeon-dev.apk` from **Dev build** (`dev-latest`).
2. Open the downloaded file. Android asks to allow installs from your browser/Files app: allow it once.
3. New builds install over the old one (same signing key), so settings are kept.

## Controls
| Touch | Keyboard (browser) |
|---|---|
| Left thumb: floating joystick. Push past the ring to sprint | W A S D / arrows, Shift to sprint |
| Right side: drag to look | Drag the mouse on the right half |
| ⚔ button: tap to attack, hold 0.6 s for a heavy attack | F (hold for heavy) |
| JUMP button: jump over floor traps | Space |
| 💣 / 🔥 button: hold to aim (drag to turn), release to throw, release on ✖ to cancel | G (hold, release) |
| Blue action button (appears when there is something to do): pick up, swap weapon, place runes, descend | E |
| Backpack slots: tap to use (medkit, goggles, chalk, compass…), hold to drop. Tap a grenade or flare to pick what the throw button throws | 1–5 |
| ⬇ button: crouch (quiet and harder to see, but slow) | X or Ctrl |
| 📷 button: FPP / TPP (long-press: swap shoulder) | C |
| Dash button (after you learn Agility): quick dodge, briefly untouchable | Q |
| Stone Skin button (after you learn Invincibility): a few seconds of no damage | V |
| **Hero portrait / LV** badge (top left): open the Hero screen and spend skill points. The ring around the portrait fills with kills; a badge shows unspent points | |
| Co-op only: 💬 team chat (quick messages or type), 🎤 voice on / mute, team list with health under your bars | |
| RUN button: tap to keep running · ⚙ settings and pause (also the Android Back button) | |
| Minimap: tap for the full map, tap again to close | |

## How to play
1. Find the **3 Rune Stones**. They glow blue in dead ends far from the start. The objective line at the top counts them.
2. Bring them to the **Rune Altar** (gold on the minimap, the room in the middle) and tap **Place runes**.
3. When the bell tolls, get onto a **glowing blue sigil**. Anyone off a sigil when the walls move takes heavy damage, and skeletons caught there are crushed.
4. After the next Shift a **green beam** marks the stairway. Reach it and tap **Descend** before the Shift after that.
5. Watch the floor: darker plates, hissing grates and dusty ceilings are traps. Keep a light: without one you see almost nothing.
6. Level up from kills, runes and shifts, then tap the **LV** badge to raise skills. Hit monsters from behind before they notice you (no **?** or **!** above them) for a backstab.
7. From Floor 3 the **Warden** hunts by sound. It can only be stunned until Floor 6, where it guards the way out.
8. Night goggles lie near the start of every floor (one pair per player in co-op): pick them up and tap them for green night vision.

### Co-op
1. Everyone opens **Co-op** from the main menu. One player taps **Host a game** and reads out the 5-letter code.
2. The others type the code and tap **Join**. The host picks the difficulty and taps **Start**.
3. The host's phone runs the monsters, the items and the Shift timer, so the host should have the steadiest connection.
4. At 0 health you are **downed for 30 s**: a teammate walks up and taps **Revive**. If nobody does, you fall and watch your team until it reaches the next floor. If the whole team falls, the host restarts the floor.
5. **Split up:** your teammates are blue dots on your map, and the map fills in wherever any of you walks. Quick messages (💬, like "Rune here") put a gold marker on everyone's map and a beacon in the world for 20 s.
6. **Give items:** stand next to a teammate (a blue hint appears) and hold a backpack slot, or your weapon slot, to hand it over. A Medkit or Herbs given to a downed teammate gets them up at once.
7. Anyone at the stairway can take the whole team down; whoever is standing on it when the Shift hits goes down with everyone.
8. Every phone needs the internet. Rooms are found through the free PeerJS service; game data and voice go directly between phones.

## Develop
```bash
npm install
npm run dev        # http://localhost:5173 (also reachable from a phone on the same Wi-Fi)
npm test           # maze, sigils, Shift re-layout, items, collision and combat-number tests (150 seeds)
npm run test:long  # the same maze tests on 10,000 seeds per floor (about 3 minutes)
npm run models     # rebuild the 3D models from the KayKit packs (see ASSETS.md)
npm run build:web-json  # web build for hosts that refuse .glb files (models wrapped as .json)
npm run typecheck
npm run build
```
Android: CI (`.github/workflows/android.yml`) builds the APK. Locally you need Node 24, JDK 21 and the
Android SDK: `npm run build && cd packages/client && npx cap sync android && cd android && ./gradlew assembleDebug`.

`packages/client/android/app/dev-debug.keystore` is a **development-only** key (password `android`)
so test builds can update each other. Play Store releases will use a private upload key kept out of git.

## Layout
- `packages/shared`: game rules and numbers with no 3D code (maze generation, the Shift, collision, items, damage). Will also run on the co-op server.
- `packages/client`: the three.js game, UI and the Capacitor Android project.
- `tools/gen-android-art.cjs`: regenerates the app icon and splash screen (needs Playwright).
- `tools/build-models.mjs`: packs the KayKit characters and animations into `packages/client/public/models/`.

Third-party assets and their licenses: [ASSETS.md](ASSETS.md).
