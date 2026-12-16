# Assets and licenses

Every third-party asset in the game is listed here. Only CC0 (public domain) assets are used, so
the game can be sold on the Play Store without attribution requirements. We credit the authors anyway.

| Asset | Used for | Author | License | Source |
|---|---|---|---|---|
| KayKit Adventurers Character Pack 1.0 | Hero (Rogue, hooded), sword, grenade (bomb) | Kay Lousberg | CC0 1.0 | https://github.com/KayKit-Game-Assets/kaykit-character-pack-adventures-1.0 |
| KayKit Skeletons Character Pack 1.0 | Bone Crawler (Skeleton Minion), Grave Stalker (Skeleton Rogue), Bone Knight (Skeleton Warrior), their blade and axe, and all character animations | Kay Lousberg | CC0 1.0 | https://github.com/KayKit-Game-Assets/kaykit-character-pack-skeletons-1.0 |

Made in code (no external files): the grey stone wall, floor and ceiling textures; the bat, fire stick, torch,
medkit, herbs, Rune Stone, flare, flint, night goggles, chalk, compass, map scroll, satchel, leather vest,
wooden shield, phoenix feather, lore stone and stone chest models; the traps; the altar and stairway; particles;
and every sound (Web Audio). The Warden is the KayKit Skeleton Warrior, scaled up and tinted pale stone.

## Rebuilding the models

The files in `packages/client/public/models/` are generated. They are committed so a normal build
needs nothing else. To regenerate them (for example to add a character or an animation):

```bash
mkdir -p ~/kaykit && cd ~/kaykit
git clone --depth 1 https://github.com/KayKit-Game-Assets/kaykit-character-pack-adventures-1.0
git clone --depth 1 https://github.com/KayKit-Game-Assets/kaykit-character-pack-skeletons-1.0
cd /path/to/labyrinth-dungeon
KAYKIT=~/kaykit npm run models
```

The script keeps only what the game uses:
- All KayKit characters share one skeleton, so the animation clips are stored once (`anims.glb`) and renamed to short names (`idle`, `walk`, `run`, `chop`, ...). Each character file holds only its mesh.
- Parts that share a material are merged, so a character costs 1 draw call (skeletons: 2, body and glowing eyes).
- About 2.3 MB in total (crouch-walk, taunt, block and sit clips were added for the Warden and the hero).

## Code libraries in the game
| Library | Used for | License |
|---|---|---|
| three.js | 3D rendering | MIT |
| postprocessing (pmndrs) | bloom and the combined grade pass | Zlib |
| GSAP | menu, banner, bar and damage-number animation | GSAP Standard "No Charge" license (free, including commercial games) |
| Capacitor | Android app shell | MIT |
