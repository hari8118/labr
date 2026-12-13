import * as THREE from 'three';
import { CELL, type ItemKind, type Maze } from '@ld/shared';
import type { ItemArt } from '../world/ItemArt';

export interface WorldItem {
  id: number;
  kind: ItemKind;
  x: number;
  z: number;
  count: number;
  durability?: number;
  /** Dropped by the player: stays where it was put, even at a Shift. */
  touched: boolean;
  obj: THREE.Group;
  glint: THREE.Sprite;
  phase: number;
}

const LYING: ItemKind[] = ['bat', 'sword', 'firestick', 'torch'];

/** Items lying in the labyrinth, with a faint glint so they can be spotted in the dark. */
export class WorldItems {
  readonly group = new THREE.Group();
  list: WorldItem[] = [];
  private nextId = 1;

  constructor(private art: ItemArt) {}

  add(kind: ItemKind, x: number, z: number, opts: { count?: number; durability?: number; touched?: boolean } = {}): WorldItem {
    const obj = new THREE.Group();
    const mesh = this.art.mesh(kind);
    if (LYING.includes(kind)) {
      mesh.rotation.set(0, 0, Math.PI / 2);
      mesh.position.set(0.35, 0.06, 0);
      mesh.rotation.y = Math.random() * Math.PI;
    } else if (kind === 'rune') {
      mesh.position.y = 0.45;
    }
    obj.add(mesh);
    const rune = kind === 'rune';
    const glint = this.art.glow(rune ? 0x4f7dff : 0xffd9a0, rune ? 1.6 : 0.5);
    glint.position.y = rune ? 0.75 : 0.3;
    obj.add(glint);
    obj.position.set(x, 0, z);
    obj.rotation.y = Math.random() * Math.PI * 2;
    this.group.add(obj);
    const it: WorldItem = {
      id: this.nextId++,
      kind,
      x,
      z,
      count: opts.count ?? 1,
      durability: opts.durability,
      touched: opts.touched ?? false,
      obj,
      glint,
      phase: Math.random() * 6,
    };
    this.list.push(it);
    return it;
  }

  /** Drop an item somewhere in a cell (centered for runes, scattered otherwise). */
  addAtCell(kind: ItemKind, cell: number, maze: Maze, centered = false): WorldItem {
    const jitter = centered ? 0 : 1.1;
    const x = ((cell % maze.w) + 0.5) * CELL + (Math.random() - 0.5) * 2 * jitter;
    const z = (Math.floor(cell / maze.w) + 0.5) * CELL + (Math.random() - 0.5) * 2 * jitter;
    return this.add(kind, x, z);
  }

  /** Move an item to another cell (the labyrinth "takes" it at a Shift, §9.7). */
  moveToCell(it: WorldItem, cell: number, maze: Maze): void {
    it.x = ((cell % maze.w) + 0.5) * CELL + (Math.random() - 0.5) * 2.2;
    it.z = (Math.floor(cell / maze.w) + 0.5) * CELL + (Math.random() - 0.5) * 2.2;
    it.obj.position.set(it.x, 0, it.z);
  }

  remove(it: WorldItem): void {
    it.obj.removeFromParent();
    this.art.release(it.obj);
    it.obj.traverse((c) => {
      const s = c as THREE.Sprite;
      if (s.isSprite) s.material.dispose();
    });
    this.list = this.list.filter((i) => i !== it);
  }

  clear(): void {
    [...this.list].forEach((i) => this.remove(i));
  }

  nearest(x: number, z: number, radius: number): WorldItem | null {
    let best: WorldItem | null = null;
    let bd = radius;
    for (const it of this.list) {
      const d = Math.hypot(it.x - x, it.z - z);
      if (d < bd) {
        bd = d;
        best = it;
      }
    }
    return best;
  }

  occupiedCells(w: number): Set<number> {
    return new Set(this.list.map((i) => Math.floor(i.z / CELL) * w + Math.floor(i.x / CELL)));
  }

  update(time: number, camX: number, camZ: number, viewDistance: number): void {
    for (const it of this.list) {
      const d = Math.hypot(it.x - camX, it.z - camZ);
      it.obj.visible = d < viewDistance;
      if (!it.obj.visible) continue;
      const rune = it.kind === 'rune';
      it.glint.material.opacity = rune ? 0.55 + Math.sin(time * 2 + it.phase) * 0.25 : 0.25 + Math.max(0, Math.sin(time * 1.7 + it.phase)) * 0.4;
      if (rune) {
        const m = it.obj.children[0];
        m.position.y = 0.45 + Math.sin(time * 1.6 + it.phase) * 0.08;
        m.rotation.y = time * 0.9;
      }
    }
  }
}
