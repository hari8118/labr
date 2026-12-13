# Labyrinth Dungeon

A co-op survival-horror labyrinth game for Android: a dark stone maze whose walls **shift every 5 minutes**.
Stand on a glowing crossroads sigil or get crushed. The full design is in [GAME_DESIGN.md](GAME_DESIGN.md).

**Status:** Phase 0–1 (tech demo): walkable Stone Catacombs maze, torchlight, touch controls,
first/third-person camera, automatic graphics quality, minimap, voice test.

## Install the test build on your phone
1. Open the **Releases** page of this repository on your phone and download `LabyrinthDungeon-dev.apk` from **Dev build** (`dev-latest`).
2. Open the downloaded file. Android asks to allow installs from your browser/Files app: allow it once.
3. New builds install over the old one (same signing key), so settings are kept.

## Controls
| Touch | Keyboard (browser) |
|---|---|
| Left thumb: floating joystick. Push past the ring to sprint | W A S D / arrows, Shift to sprint |
| Right side: drag to look | Drag the mouse on the right half |
| 📷 button: FPP / TPP (long-press: swap shoulder) | C |
| 🏃 button: sprint toggle · ⚙ settings | |

## Develop
```bash
npm install
npm run dev        # http://localhost:5173 (also reachable from a phone on the same Wi-Fi)
npm test           # maze generation + collision tests
npm run typecheck
npm run build
```
Android: CI (`.github/workflows/android.yml`) builds the APK. Locally you need Node 24, JDK 21 and the
Android SDK: `npm run build && cd packages/client && npx cap sync android && cd android && ./gradlew assembleDebug`.

`packages/client/android/app/dev-debug.keystore` is a **development-only** key (password `android`)
so test builds can update each other. Play Store releases will use a private upload key kept out of git.

## Layout
- `packages/shared`: game rules with no 3D code (maze generation, collision). Will also run on the co-op server.
- `packages/client`: the three.js game, UI and the Capacitor Android project.
- `tools/gen-android-art.cjs`: regenerates the app icon and splash screen (needs Playwright).
