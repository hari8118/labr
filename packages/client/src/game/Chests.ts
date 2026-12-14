import * as THREE from 'three';
import { CELL, DIRS, DX, DY, hasWall, type Maze } from '@ld/shared';
import type { ItemArt } from '../world/ItemArt';

export interface Chest {
  cell: number;
  x: number;
  z: number;
  group: THREE.Group;
  lid: THREE.Object3D;
  opened: boolean;
  /** Seconds spent opening it (0 → 2 s, §4.3). */
  progress: number;
  /** 0..1 lid angle animation. */
  open: number;
}

/** Cache Nooks (§4.3): stone chests in dead ends, against the back wall, facing the way in. */
export class Chests {
  readonly group = new THREE.Group();
  list: Chest[] = [];

  constructor(private art: ItemArt) {}

  clear(): void {
    this.list.forEach((c) => {
      c.group.removeFromParent();
      this.art.release(c.group);
    });
    this.list = [];
  }

  build(cells: number[], maze: Maze): void {
    this.clear();
    for (const cell of cells) {
      const cx = cell % maze.w;
      const cy = Math.floor(cell / maze.w);
      // face the opening; sit against the opposite wall
      const open = DIRS.find((d) => !hasWall(maze, cx, cy, d)) ?? 0;
      const x = (cx + 0.5) * CELL - DX[open] * 1.15;
      const z = (cy + 0.5) * CELL - DY[open] * 1.15;
      const group = this.art.chest();
      group.position.set(x, 0, z);
      group.rotation.y = Math.atan2(DX[open], DY[open]);
      this.group.add(group);
      this.list.push({ cell, x, z, group, lid: group.getObjectByName('lid')!, opened: false, progress: 0, open: 0 });
    }
  }

  nearest(x: number, z: number, radius: number): Chest | null {
    let best: Chest | null = null;
    let bd = radius;
    for (const c of this.list) {
      if (c.opened) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  update(dt: number, camX: number, camZ: number, viewDistance: number): void {
    for (const c of this.list) {
      c.group.visible = Math.hypot(c.x - camX, c.z - camZ) < viewDistance + 2;
      if (c.opened && c.open < 1) {
        c.open = Math.min(1, c.open + dt * 1.5);
        c.lid.rotation.x = -c.open * 1.9;
      } else if (!c.opened) c.lid.rotation.x = -Math.min(0.25, c.progress * 0.12) * (1 + Math.sin(c.progress * 30) * 0.3);
    }
  }
}
