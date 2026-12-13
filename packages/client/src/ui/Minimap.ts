import { bfs, CELL, DIRS, FLAG_SCONCE, FLAG_SIGIL, hasWall, type Floor, N, E, S, W } from '@ld/shared';

/** Fog-of-war minimap (§14.2). Cells are revealed as the torch lights them. */
export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private explored: Uint8Array;
  private dist: Int32Array;
  private lastCell = -1;
  private timer = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private floor: Floor,
  ) {
    this.ctx = canvas.getContext('2d')!;
    const n = floor.maze.w * floor.maze.h;
    this.explored = new Uint8Array(n);
    this.dist = new Int32Array(n);
  }

  update(dt: number, x: number, z: number, yaw: number): void {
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
    ctx.fillStyle = 'rgba(8,6,5,0.72)';
    ctx.fillRect(0, 0, size, size);
    ctx.lineWidth = Math.max(1, s * 0.16);
    ctx.strokeStyle = '#b9a58a';
    for (let y = 0; y < m.h; y++) {
      for (let x = 0; x < m.w; x++) {
        const i = y * m.w + x;
        if (!this.explored[i]) continue;
        ctx.fillStyle = '#3a312a';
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
