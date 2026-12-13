# Labyrinth Dungeon

A co-op survival-horror labyrinth game for Android: a dark stone maze whose walls **shift every 5 minutes**.
Stand on a glowing crossroads sigil or get crushed. The full design is in [GAME_DESIGN.md](GAME_DESIGN.md).

**Status:** a playable solo prototype of the core loop (most of Phases 0–4 and part of Phase 5; the
Stone Catacombs look on every floor). What matches the plan and what is missing: [STATUS.md](STATUS.md).
- the **Shift**: a 5-minute timer (3:00 for the very first one), rumble and bell warnings, walls sink and rise into a new layout, crush pillars in every corridor
- about **5 safe sigils** per floor (more on bigger floors), always reachable in time (tested on 10,000 layouts per floor)
- **3 Rune Stones** in far dead-end vaults (one is guarded), the **Rune Altar** in the center, then a **stairway** down after the next Shift
- **skeleton monsters** that hear, see, chase and hit, and close in on anyone waiting on a sigil when the bell rings; Bone Knights step out of the walls at each Shift
- items: bat, sword, fire stick (lights the way, can be thrown once to leave a fire), grenade (also breaks walls), medkit, herbs, torch fuel; 3-slot backpack
- tap to attack, **hold for a heavy blow**; hold the throw button to aim with an arc
- **Second Wind** once per floor: when downed you have 10 s to use a Medkit or Herbs
- stamina that matters: below 30% you slow down, at 0 you can't sprint until it is back to 35%
- first/third-person camera with a KayKit hero, automatic graphics quality, minimap (tap for the full map), procedural sound

## Install the test build on your phone
1. Open the **Releases** page of this repository on your phone and download `LabyrinthDungeon-dev.apk` from **Dev build** (`dev-latest`).
2. Open the downloaded file. Android asks to allow installs from your browser/Files app: allow it once.
3. New builds install over the old one (same signing key), so settings are kept.

## Controls
| Touch | Keyboard (browser) |
|---|---|
| Left thumb: floating joystick. Push past the ring to sprint | W A S D / arrows, Shift to sprint |
| Right side: drag to look | Drag the mouse on the right half |
| ⚔ button: tap to attack, hold 0.6 s for a heavy attack | Space or F (hold for heavy) |
| 💣 / 🔥 button: hold to aim (drag to turn), release to throw, release on ✖ to cancel | G (hold, release) |
| Blue action button (appears when there is something to do): pick up, swap weapon, place runes, descend | E |
| Backpack slots: tap to use (medkit, herbs, grenade), hold to drop | 1 2 3 |
| 📷 button: FPP / TPP (long-press: swap shoulder) | C |
| 🏃 button: sprint toggle · ⚙ settings and pause (also the Android Back button) | |
| Minimap: tap for the full map, tap again to close | |

## How to play
1. Find the **3 Rune Stones**. They glow blue in dead ends far from the start. The objective line at the top counts them.
2. Bring them to the **Rune Altar** (gold on the minimap, the room in the middle) and tap **Place runes**.
3. When the bell tolls, get onto a **glowing blue sigil**. Anyone off a sigil when the walls move takes heavy damage, and skeletons caught there are crushed.
4. After the next Shift a **green beam** marks the stairway. Reach it and tap **Descend** before the Shift after that.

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
