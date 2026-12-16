import { bfs, CELL, DIRS, FLAG_ALTAR, FLAG_SCONCE, FLAG_SIGIL, hasWall, type Floor, N, E, S, W } from '@ld/shared';

/** Fog-of-war minimap (§14.2). Cells are revealed as the torch lights them. */
export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private explored: Uint8Array;
  private dist: Int32Array;
  private lastCell = -1;
  private timer = 0;
  /** Bell has rung: show every sigil, explored or not (§5.1). */
  alert = false;
  /** Open exit stairway cell, or -1. */
  exitCell = -1;
  /** Map Scroll markers (runes, chests), shown on explored cells. */
  markers: { cell: number; color: string }[] = [];
  /** Co-op: teammates (blue dots, orange when downed) and pings (pulsing rings). */
  mates: { x: number; z: number; down: boolean }[] = [];
  pings: { x: number; z: number; t: number }[] = [];
  /** Traps the player has spotted. */
  traps: number[] = [];
  /** Cells with a burning flare: shown even where the map is unexplored. */
  flares: number[] = [];
  private time = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private floor: Floor,
  ) {
    this.ctx = canvas.getContext('2d')!;
    const n = floor.maze.w * floor.maze.h;
    this.explored = new Uint8Array(n);
    this.dist = new Int32Array(n);
  }

  /** A Shift scrambles the map: forget what was explored (§5.2). */
  wipe(): void {
    this.explored.fill(0);
    this.markers = [];
    this.lastCell = -1;
    this.timer = 0;
  }

  /** Map Scroll (§9.6): reveal every cell within `r` cells. */
  reveal(cx: number, cy: number, r: number): void {
    const m = this.floor.maze;
    for (let y = Math.max(0, cy - r); y <= Math.min(m.h - 1, cy + r); y++)
      for (let x = Math.max(0, cx - r); x <= Math.min(m.w - 1, cx + r); x++) if (Math.hypot(x - cx, y - cy) <= r) this.explored[y * m.w + x] = 1;
  }

  /** Force a redraw on the next update (walls changed). */
  refresh(): void {
    this.lastCell = -1;
    this.timer = 0;
  }

  update(dt: number, x: number, z: number, yaw: number): void {
    this.time += dt;
    const m = this.floor.maze;
    const cell = Math.floor(z / CELL) * m.w + Math.floor(x / CELL);
    if (cell !== this.lastCell && cell >= 0 && cell < m.w * m.h) {
      this.lastCell = cell;
      bfs(m, [cell], 2, this.dist);
      for (let i = 0; i < this.dist.length; i++) if (this.dist[i] >= 0) this.explored[i] = 1;
    }
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.15;
    this.draw(x, z, yaw);
  }

  private draw(px: number, pz: number, yaw: number): void {
    const { ctx, canvas } = this;
    const m = this.floor.maze;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = canvas.clientWidth * dpr;
    if (canvas.width !== size) canvas.width = canvas.height = size;
    const s = size / Math.max(m.w, m.h);
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(6,7,8,0.72)';
    ctx.fillRect(0, 0, size, size);
    ctx.lineWidth = Math.max(1, s * 0.16);
    ctx.strokeStyle = '#a9adb4';
    for (let y = 0; y < m.h; y++) {
      for (let x = 0; x < m.w; x++) {
        const i = y * m.w + x;
        if (!this.explored[i]) continue;
        ctx.fillStyle = '#33363b';
        ctx.fillRect(x * s, y * s, s, s);
        if (m.flags[i] & FLAG_SIGIL) {
          ctx.fillStyle = '#5b86ff';
          ctx.beginPath();
          ctx.arc((x + 0.5) * s, (y + 0.5) * s, s * 0.22, 0, Math.PI * 2);
          ctx.fill();
        } else if (m.flags[i] & FLAG_SCONCE) {
          ctx.fillStyle = '#ffa040';
          ctx.fillRect((x + 0.4) * s, (y + 0.4) * s, s * 0.2, s * 0.2);
        }
        ctx.beginPath();
        for (const d of DIRS) {
          if (!hasWall(m, x, y, d)) continue;
          if (d === N) (ctx.moveTo(x * s, y * s), ctx.lineTo((x + 1) * s, y * s));
          if (d === S) (ctx.moveTo(x * s, (y + 1) * s), ctx.lineTo((x + 1) * s, (y + 1) * s));
          if (d === W) (ctx.moveTo(x * s, y * s), ctx.lineTo(x * s, (y + 1) * s));
          if (d === E) (ctx.moveTo((x + 1) * s, y * s), ctx.lineTo((x + 1) * s, (y + 1) * s));
        }
        ctx.stroke();
      }
    }
    // sigils always shown once the bell rings, the altar is always known
    const pulse = 0.6 + 0.4 * Math.sin(this.time * 6);
    for (let i = 0; i < m.w * m.h; i++) {
      const x = i % m.w;
      const y = (i / m.w) | 0;
      if (m.flags[i] & FLAG_ALTAR) {
        ctx.fillStyle = '#e9c46a';
        ctx.fillRect((x + 0.2) * s, (y + 0.2) * s, s * 0.6, s * 0.6);
      } else if (this.alert && m.flags[i] & FLAG_SIGIL) {
        ctx.fillStyle = `rgba(110,150,255,${pulse})`;
        ctx.beginPath();
        ctx.arc((x + 0.5) * s, (y + 0.5) * s, s * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (const c of this.flares) {
      ctx.fillStyle = `rgba(255,74,58,${0.6 + 0.4 * pulse})`;
      ctx.beginPath();
      ctx.arc(((c % m.w) + 0.5) * s, (((c / m.w) | 0) + 0.5) * s, s * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const mk of this.markers) {
      if (!this.explored[mk.cell]) continue;
      const x = mk.cell % m.w;
      const y = (mk.cell / m.w) | 0;
      ctx.fillStyle = mk.color;
      ctx.beginPath();
      ctx.moveTo((x + 0.5) * s, (y + 0.15) * s);
      ctx.lineTo((x + 0.85) * s, (y + 0.5) * s);
      ctx.lineTo((x + 0.5) * s, (y + 0.85) * s);
      ctx.lineTo((x + 0.15) * s, (y + 0.5) * s);
      ctx.fill();
    }
    ctx.strokeStyle = '#ff5a3a';
    ctx.lineWidth = Math.max(1, s * 0.12);
    for (const c of this.traps) {
      const x = c % m.w;
      const y = (c / m.w) | 0;
      ctx.beginPath();
      ctx.moveTo((x + 0.3) * s, (y + 0.3) * s);
      ctx.lineTo((x + 0.7) * s, (y + 0.7) * s);
      ctx.moveTo((x + 0.7) * s, (y + 0.3) * s);
      ctx.lineTo((x + 0.3) * s, (y + 0.7) * s);
      ctx.stroke();
    }
    if (this.exitCell >= 0) {
      const x = this.exitCell % m.w;
      const y = (this.exitCell / m.w) | 0;
      ctx.fillStyle = '#7dffb0';
      ctx.beginPath();
      ctx.arc((x + 0.5) * s, (y + 0.5) * s, s * (0.35 + 0.15 * pulse), 0, Math.PI * 2);
      ctx.fill();
    }
    for (const pg of this.pings) {
      const k = (this.time * 1.5) % 1;
      ctx.strokeStyle = `rgba(255,211,107,${1 - k})`;
      ctx.lineWidth = Math.max(1, s * 0.14);
      ctx.beginPath();
      ctx.arc((pg.x / CELL) * s, (pg.z / CELL) * s, s * (0.4 + k * 1.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffd36b';
      ctx.beginPath();
      ctx.arc((pg.x / CELL) * s, (pg.z / CELL) * s, s * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const mt of this.mates) {
      ctx.fillStyle = mt.down ? `rgba(255,170,60,${pulse})` : '#7fc4ff';
      ctx.strokeStyle = '#08111a';
      ctx.lineWidth = Math.max(1, s * 0.08);
      ctx.beginPath();
      ctx.arc((mt.x / CELL) * s, (mt.z / CELL) * s, s * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // player arrow
    const cx = (px / CELL) * s;
    const cz = (pz / CELL) * s;
    ctx.save();
    ctx.translate(cx, cz);
    ctx.rotate(-yaw);
    ctx.fillStyle = '#ffcf6a';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.55);
    ctx.lineTo(s * 0.35, s * 0.35);
    ctx.lineTo(-s * 0.35, s * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
