import * as THREE from 'three';
import { Rng, type WorldId } from '@ld/shared';

/**
 * Procedural textures (§16): generated once at load, so the download stays tiny.
 * Each surface gets a colour map and, on Medium/High, a normal map from a height map.
 */
export interface SurfaceTextures {
  map: THREE.Texture;
  normalMap?: THREE.Texture;
  /** Parts that glow by themselves (energy lines, lava cracks). */
  emissiveMap?: THREE.Texture;
}

export interface WorldTextures {
  wall: SurfaceTextures;
  floor: SurfaceTextures;
  ceiling: SurfaceTextures;
  sigil: THREE.Texture;
  glow: THREE.Texture;
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

/** Smooth value noise by upscaling a tiny random canvas. */
function noise(size: number, cells: number, rng: Rng, lo = 0, hi = 255): HTMLCanvasElement {
  const [small, sctx] = canvas(cells);
  const img = sctx.createImageData(cells, cells);
  for (let i = 0; i < cells * cells; i++) {
    const v = lo + rng.next() * (hi - lo);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  sctx.putImageData(img, 0, 0);
  const [big, bctx] = canvas(size);
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = 'high';
  // draw 3x3 tiles so the upscaled noise wraps seamlessly
  const s = size;
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) bctx.drawImage(small, x * s, y * s, s, s);
  return big;
}

function overlayNoise(ctx: CanvasRenderingContext2D, size: number, rng: Rng, alpha: number, cells: number[]): void {
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  for (const c of cells) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(noise(size, c, rng), 0, 0);
  }
  ctx.restore();
}

/** Sobel normal map from a grayscale height canvas. */
function normalFromHeight(height: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const size = height.width;
  const src = height.getContext('2d')!.getImageData(0, 0, size, size).data;
  const [out, octx] = canvas(size);
  const img = octx.createImageData(size, size);
  const h = (x: number, y: number) => src[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function toTexture(c: HTMLCanvasElement, color: boolean, anisotropy: number): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Rounded rectangle path (plain rectangle on old WebViews without roundRect). */
function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/**
 * Mountain rock (grey granite): rough, uneven blocks with dark joints, cracks, mineral flecks
 * and a little lichen. Grey on purpose: warm torchlight tints it, so the base stays neutral.
 */
function stoneBlocks(
  size: number,
  rng: Rng,
  opts: { rows: number; base: [number, number, number]; spread: number; moss: number; irregular: boolean; cracks: number },
): { color: HTMLCanvasElement; height: HTMLCanvasElement } {
  const [color, ctx] = canvas(size);
  const [height, hctx] = canvas(size);
  const mortar = Math.max(2, Math.round(size / 110));
  ctx.fillStyle = '#121314';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#000';
  hctx.fillRect(0, 0, size, size);

  // rows of uneven height, so it reads as split rock rather than bricks
  const heights: number[] = [];
  for (let r = 0; r < opts.rows; r++) heights.push(opts.irregular ? 0.7 + rng.next() * 0.6 : 0.85 + rng.next() * 0.3);
  const hTotal = heights.reduce((a, b) => a + b, 0);
  let y = 0;
  for (let r = 0; r < opts.rows; r++) {
    const rowH = (heights[r] / hTotal) * size;
    const cols = 2 + rng.int(opts.irregular ? 3 : 2);
    const offset = rng.next();
    const widths: number[] = [];
    for (let c = 0; c < cols; c++) widths.push(0.6 + rng.next() * 0.9);
    const total = widths.reduce((a, b) => a + b, 0);
    let x = offset * (size / cols);
    for (let c = 0; c < cols; c++) {
      const w = (widths[c] / total) * size;
      const tint = 1 + (rng.next() - 0.5) * opts.spread;
      // a slight cool or warm cast per stone, like real granite
      const cast = (rng.next() - 0.5) * 10;
      const [br, bg, bb] = [opts.base[0] * tint + cast * 0.3, opts.base[1] * tint, opts.base[2] * tint - cast * 0.2].map((v) =>
        Math.min(255, Math.max(0, v)),
      );
      const lift = 140 + rng.int(90);
      // rounded corners: each stone is an inset rounded rectangle, drawn wrapped so the texture tiles
      const rad = Math.min(w, rowH) * (0.12 + rng.next() * 0.12);
      const jitter = () => (rng.next() - 0.5) * mortar * 1.6;
      const sx = x + mortar + jitter();
      const sy = y + mortar + jitter();
      const sw = w - mortar * 2 + jitter();
      const sh = rowH - mortar * 2 + jitter();
      for (const wx of [-size, 0, size]) {
        for (const wy of [-size, 0, size]) {
          ctx.fillStyle = `rgb(${br | 0},${bg | 0},${bb | 0})`;
          rrect(ctx, sx + wx, sy + wy, sw, sh, rad);
          ctx.fill();
          hctx.fillStyle = `rgb(${lift},${lift},${lift})`;
          rrect(hctx, sx + wx, sy + wy, sw, sh, rad);
          hctx.fill();
          // shading: lit top edge, shadowed lower edge
          const g = ctx.createLinearGradient(0, sy + wy, 0, sy + wy + sh);
          g.addColorStop(0, 'rgba(255,255,255,0.07)');
          g.addColorStop(0.5, 'rgba(0,0,0,0)');
          g.addColorStop(1, 'rgba(0,0,0,0.3)');
          ctx.fillStyle = g;
          rrect(ctx, sx + wx, sy + wy, sw, sh, rad);
          ctx.fill();
        }
      }
      x += w;
    }
    y += rowH;
  }
  overlayNoise(ctx, size, rng, 0.38, [6, 24, 80, 200]);
  overlayNoise(hctx, size, rng, 0.5, [12, 48, 160]);

  // cracks: thin dark wandering lines (and grooves in the height map)
  for (let i = 0; i < opts.cracks; i++) {
    let px = rng.next() * size;
    let py = rng.next() * size;
    let a = rng.next() * Math.PI * 2;
    const steps = 6 + rng.int(10);
    ctx.strokeStyle = 'rgba(12,12,13,0.65)';
    hctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.lineWidth = hctx.lineWidth = Math.max(1, size / 512);
    ctx.beginPath();
    hctx.beginPath();
    ctx.moveTo(px, py);
    hctx.moveTo(px, py);
    for (let k = 0; k < steps; k++) {
      a += (rng.next() - 0.5) * 1.2;
      px += Math.cos(a) * size * 0.02;
      py += Math.sin(a) * size * 0.02;
      ctx.lineTo(px, py);
      hctx.lineTo(px, py);
    }
    ctx.stroke();
    hctx.stroke();
  }

  // mineral flecks (light quartz, dark mica) and a little grey-green lichen
  for (let i = 0; i < size * 1.4; i++) {
    const v = rng.next() < 0.5 ? 200 : 30;
    ctx.fillStyle = `rgba(${v},${v},${v + 4},${0.12 + rng.next() * 0.15})`;
    ctx.fillRect(rng.next() * size, rng.next() * size, 1 + rng.int(2), 1 + rng.int(2));
  }
  for (let i = 0; i < size * opts.moss; i++) {
    const px = rng.next() * size;
    const py = rng.next() * size;
    const r = rng.next() * size * 0.01 + 1;
    ctx.fillStyle = rng.next() < 0.5 ? 'rgba(78,92,70,0.3)' : 'rgba(8,8,9,0.35)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return { color, height };
}

function sigilTexture(): THREE.Texture {
  const size = 256;
  const [c, ctx] = canvas(size);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.translate(size / 2, size / 2);
  ctx.strokeStyle = '#fff';
  ctx.shadowColor = '#fff';
  ctx.shadowBlur = 10;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 110, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 88, 0, Math.PI * 2);
  ctx.stroke();
  // runes around the ring
  const rng = new Rng(7);
  for (let i = 0; i < 12; i++) {
    ctx.save();
    ctx.rotate((i / 12) * Math.PI * 2);
    ctx.translate(0, -99);
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      ctx.moveTo(rng.range(-6, 6), rng.range(-7, 7));
      ctx.lineTo(rng.range(-6, 6), rng.range(-7, 7));
    }
    ctx.stroke();
    ctx.restore();
  }
  // crossroads star
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 70, Math.sin(a) * 70);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture(): THREE.Texture {
  const size = 128;
  const [c, ctx] = canvas(size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,220,160,1)');
  g.addColorStop(0.25, 'rgba(255,150,60,0.55)');
  g.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Layer {
  color: HTMLCanvasElement;
  height: HTMLCanvasElement;
  glow?: HTMLCanvasElement;
}

/** Draw something at (x, y) and at its wrapped copies, so the texture tiles. */
function wrapped(size: number, x: number, y: number, r: number, draw: (x: number, y: number) => void): void {
  for (const wx of [-size, 0, size]) {
    for (const wy of [-size, 0, size]) {
      const px = x + wx;
      const py = y + wy;
      if (px + r < 0 || py + r < 0 || px - r > size || py - r > size) continue;
      draw(px, py);
    }
  }
}

/** The Skull Ossuary (§6): walls of stacked skulls in rows, bones packed between them. */
function skullWall(size: number, rng: Rng): Layer {
  const [color, ctx] = canvas(size);
  const [height, hctx] = canvas(size);
  ctx.fillStyle = '#1a1612';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#000';
  hctx.fillRect(0, 0, size, size);
  // bones laid crosswise as filler
  for (let i = 0; i < 70; i++) {
    const x = rng.next() * size;
    const y = rng.next() * size;
    const a = rng.next() * Math.PI;
    const len = size * (0.05 + rng.next() * 0.06);
    const v = 120 + rng.int(50);
    wrapped(size, x, y, len, (px, py) => {
      for (const [c, col] of [
        [ctx, `rgb(${v},${v - 8},${v - 22})`],
        [hctx, 'rgb(110,110,110)'],
      ] as [CanvasRenderingContext2D, string][]) {
        c.save();
        c.translate(px, py);
        c.rotate(a);
        c.fillStyle = col;
        c.fillRect(-len / 2, -size * 0.008, len, size * 0.016);
        c.beginPath();
        c.arc(-len / 2, 0, size * 0.014, 0, Math.PI * 2);
        c.arc(len / 2, 0, size * 0.014, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
    });
  }
  const rows = 4;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 5;
    const off = (r % 2) * 0.5;
    for (let c = 0; c < cols; c++) {
      const cx = ((c + off + (rng.next() - 0.5) * 0.15) / cols) * size;
      const cy = (r + 0.5 + (rng.next() - 0.5) * 0.1) * rowH;
      const w = (size / cols) * (0.36 + rng.next() * 0.05);
      const h = rowH * 0.42;
      const v = 150 + rng.int(60);
      const tilt = (rng.next() - 0.5) * 0.3;
      wrapped(size, cx, cy, w * 1.2, (px, py) => {
        // the cranium and jaw
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(tilt);
        const g = ctx.createRadialGradient(-w * 0.2, -h * 0.4, w * 0.1, 0, 0, w * 1.1);
        g.addColorStop(0, `rgb(${v + 30},${v + 22},${v + 5})`);
        g.addColorStop(1, `rgb(${v - 50},${v - 58},${v - 70})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(0, -h * 0.1, w * 0.5, h * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(-w * 0.3, h * 0.25, w * 0.6, h * 0.35);
        // eye sockets, nose, teeth
        ctx.fillStyle = '#0d0907';
        for (const sx of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(sx * w * 0.2, h * 0.02, w * 0.13, h * 0.16, sx * 0.25, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.moveTo(0, h * 0.18);
        ctx.lineTo(-w * 0.06, h * 0.32);
        ctx.lineTo(w * 0.06, h * 0.32);
        ctx.fill();
        ctx.fillStyle = 'rgba(13,9,7,0.8)';
        for (let t = -2; t <= 2; t++) ctx.fillRect(t * w * 0.1 - 1, h * 0.42, 2, h * 0.16);
        ctx.restore();
        hctx.save();
        hctx.translate(px, py);
        hctx.rotate(tilt);
        const hg = hctx.createRadialGradient(0, -h * 0.1, 0, 0, -h * 0.1, w * 0.6);
        hg.addColorStop(0, '#fff');
        hg.addColorStop(1, '#555');
        hctx.fillStyle = hg;
        hctx.beginPath();
        hctx.ellipse(0, -h * 0.1, w * 0.5, h * 0.62, 0, 0, Math.PI * 2);
        hctx.fill();
        hctx.fillStyle = '#000';
        for (const sx of [-1, 1]) {
          hctx.beginPath();
          hctx.ellipse(sx * w * 0.2, h * 0.02, w * 0.13, h * 0.16, 0, 0, Math.PI * 2);
          hctx.fill();
        }
        hctx.restore();
      });
    }
  }
  overlayNoise(ctx, size, rng, 0.3, [8, 40, 160]);
  return { color, height };
}

/** The Thorn Hedge (§6): a dense wall of dark leaves, black thorny vines and a few red berries. */
function hedgeWall(size: number, rng: Rng, floor = false): Layer {
  const [color, ctx] = canvas(size);
  const [height, hctx] = canvas(size);
  ctx.fillStyle = floor ? '#2a2218' : '#0b1609';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#202020';
  hctx.fillRect(0, 0, size, size);
  if (floor) overlayNoise(ctx, size, rng, 0.6, [10, 40, 120]);
  const leaves = floor ? 500 : 2600;
  for (let i = 0; i < leaves; i++) {
    const x = rng.next() * size;
    const y = rng.next() * size;
    const len = size * (floor ? 0.008 : 0.02) * (0.6 + rng.next());
    const a = rng.next() * Math.PI * 2;
    const g = 50 + rng.int(70);
    const col = floor ? `rgba(${30 + rng.int(30)},${g},${20 + rng.int(15)},0.8)` : `rgb(${12 + rng.int(25)},${g},${15 + rng.int(25)})`;
    const lift = 80 + rng.int(170);
    wrapped(size, x, y, len, (px, py) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(px, py, len, len * 0.42, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px - Math.cos(a) * len, py - Math.sin(a) * len);
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      ctx.stroke();
      hctx.fillStyle = `rgb(${lift},${lift},${lift})`;
      hctx.beginPath();
      hctx.ellipse(px, py, len, len * 0.42, a, 0, Math.PI * 2);
      hctx.fill();
    });
  }
  if (!floor) {
    // black thorny vines winding up through the leaves
    for (let v = 0; v < 9; v++) {
      let px = rng.next() * size;
      let py = size;
      let a = -Math.PI / 2 + (rng.next() - 0.5) * 0.6;
      ctx.strokeStyle = '#120d08';
      hctx.strokeStyle = '#fff';
      ctx.lineWidth = hctx.lineWidth = size * 0.008;
      for (let k = 0; k < 40; k++) {
        a += (rng.next() - 0.5) * 0.5;
        const nx = px + Math.cos(a) * size * 0.03;
        const ny = py + Math.sin(a) * size * 0.03;
        for (const [c] of [[ctx], [hctx]] as [CanvasRenderingContext2D][]) {
          for (const wy of [0, size, -size]) {
            c.beginPath();
            c.moveTo(px, py + wy);
            c.lineTo(nx, ny + wy);
            c.stroke();
          }
        }
        if (k % 3 === 0) {
          ctx.fillStyle = '#1d140c';
          ctx.beginPath();
          ctx.moveTo(nx, ny);
          ctx.lineTo(nx + Math.cos(a + 1.4) * size * 0.015, ny + Math.sin(a + 1.4) * size * 0.015);
          ctx.lineTo(nx + Math.cos(a) * size * 0.006, ny + Math.sin(a) * size * 0.006);
          ctx.fill();
        }
        px = nx;
        py = ny;
        if (py < 0) py += size;
      }
    }
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = rng.next() < 0.7 ? '#8a1010' : '#c9b8e0';
      ctx.beginPath();
      ctx.arc(rng.next() * size, rng.next() * size, size * 0.004 + 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  overlayNoise(ctx, size, rng, 0.25, [16, 64]);
  return { color, height };
}

/** The Energy Fields (§6): dark panels crossed by glowing lines of light (they glow on their own). */
function energyWall(size: number, rng: Rng, hue: [number, number, number], floor = false): Layer {
  const [color, ctx] = canvas(size);
  const [height, hctx] = canvas(size);
  const [glow, gctx] = canvas(size);
  ctx.fillStyle = floor ? '#0c0d16' : '#0f1020';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, size, size);
  gctx.fillStyle = '#000';
  gctx.fillRect(0, 0, size, size);
  // panels
  const n = floor ? 4 : 3;
  const cell = size / n;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const v = 18 + rng.int(14);
      ctx.fillStyle = `rgb(${v},${v},${v + 14})`;
      ctx.fillRect(x * cell + 3, y * cell + 3, cell - 6, cell - 6);
      hctx.fillStyle = '#c0c0c0';
      hctx.fillRect(x * cell + 3, y * cell + 3, cell - 6, cell - 6);
    }
  overlayNoise(ctx, size, rng, 0.25, [20, 80]);
  const [r, g, b] = hue;
  const line = (c: CanvasRenderingContext2D, w: number, a: number, pts: [number, number][]) => {
    c.strokeStyle = `rgba(${r},${g},${b},${a})`;
    c.lineWidth = w;
    c.beginPath();
    pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
    c.stroke();
  };
  // circuit traces with right-angle turns, and glowing seams between panels
  for (let k = 0; k <= n; k++) {
    for (const c of [ctx, gctx]) {
      line(c, size * 0.006, 0.9, [
        [k * cell, 0],
        [k * cell, size],
      ]);
      line(c, size * 0.006, 0.9, [
        [0, k * cell],
        [size, k * cell],
      ]);
    }
  }
  for (let t = 0; t < (floor ? 8 : 14); t++) {
    let px = Math.round(rng.next() * n) * cell;
    let py = rng.next() * size;
    const pts: [number, number][] = [[px, py]];
    for (let s = 0; s < 4; s++) {
      if (s % 2 === 0) px += (rng.next() - 0.5) * cell * 1.2;
      else py += (rng.next() - 0.5) * cell * 1.2;
      pts.push([px, py]);
    }
    for (const c of [ctx, gctx]) {
      c.shadowColor = `rgb(${r},${g},${b})`;
      c.shadowBlur = size * 0.01;
      line(c, size * 0.004, 0.85, pts);
      c.fillStyle = `rgb(${r},${g},${b})`;
      c.beginPath();
      c.arc(px, py, size * 0.008, 0, Math.PI * 2);
      c.fill();
      c.shadowBlur = 0;
    }
  }
  // hexagonal energy shimmer
  if (!floor) {
    gctx.globalAlpha = 0.25;
    for (let i = 0; i < 30; i++) {
      const cx = rng.next() * size;
      const cy = rng.next() * size;
      const rad = size * 0.03;
      gctx.strokeStyle = `rgb(${r},${g},${b})`;
      gctx.lineWidth = 1.5;
      gctx.beginPath();
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (k) gctx.lineTo(px, py);
        else gctx.moveTo(px, py);
      }
      gctx.stroke();
    }
    gctx.globalAlpha = 1;
  }
  return { color, height, glow };
}

/** The Frozen Crypt (§6): blocks of blue-white ice with frost, cracks and frozen bubbles. */
function iceWall(size: number, rng: Rng, floor = false): Layer {
  const s = stoneBlocks(size, rng, {
    rows: floor ? 3 : 4,
    base: floor ? [150, 170, 190] : [130, 160, 190],
    spread: 0.18,
    moss: 0,
    irregular: !floor,
    cracks: 14,
  });
  const ctx = s.color.getContext('2d')!;
  // frost: soft white patches, brighter near the bottom
  for (let i = 0; i < 60; i++) {
    const x = rng.next() * size;
    const y = rng.next() * size;
    const rad = size * (0.02 + rng.next() * 0.06);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(235,245,255,0.35)');
    g.addColorStop(1, 'rgba(235,245,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // frozen bubbles
  for (let i = 0; i < size * 0.3; i++) {
    ctx.strokeStyle = 'rgba(230,245,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(rng.next() * size, rng.next() * size, 1 + rng.next() * size * 0.004, 0, Math.PI * 2);
    ctx.stroke();
  }
  // a deep blue tint in the joints
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgb(200,225,255)';
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';
  return s;
}

/** The Magma Forge (§6): black basalt with cracks of glowing lava (the cracks glow on their own). */
function magmaWall(size: number, rng: Rng, floor = false): Layer {
  const s = stoneBlocks(size, rng, { rows: floor ? 3 : 5, base: [74, 64, 58], spread: 0.35, moss: 0, irregular: true, cracks: 4 });
  const ctx = s.color.getContext('2d')!;
  const [glow, gctx] = canvas(size);
  gctx.fillStyle = '#000';
  gctx.fillRect(0, 0, size, size);
  // lava veins: glowing wandering cracks, wider and hotter on the floor
  const veins = floor ? 14 : 9;
  for (let i = 0; i < veins; i++) {
    let px = rng.next() * size;
    let py = rng.next() * size;
    let a = rng.next() * Math.PI * 2;
    const steps = 10 + rng.int(14);
    const w = size * (floor ? 0.012 : 0.007) * (0.6 + rng.next());
    const pts: [number, number][] = [[px, py]];
    for (let k = 0; k < steps; k++) {
      a += (rng.next() - 0.5) * 1.1;
      px += Math.cos(a) * size * 0.025;
      py += Math.sin(a) * size * 0.025;
      pts.push([px, py]);
    }
    for (const [c, col, lw, blur] of [
      [gctx, 'rgba(255,90,10,0.9)', w * 2.6, size * 0.02],
      [gctx, 'rgba(255,200,80,1)', w, 0],
      [ctx, 'rgba(255,110,20,0.95)', w * 1.4, size * 0.01],
    ] as [CanvasRenderingContext2D, string, number, number][]) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.shadowColor = 'rgb(255,80,0)';
      c.shadowBlur = blur;
      c.lineCap = 'round';
      c.beginPath();
      pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.stroke();
      c.shadowBlur = 0;
    }
  }
  // soot and embers
  for (let i = 0; i < size; i++) {
    ctx.fillStyle = rng.next() < 0.8 ? 'rgba(0,0,0,0.3)' : 'rgba(255,140,40,0.5)';
    ctx.fillRect(rng.next() * size, rng.next() * size, 1 + rng.int(2), 1 + rng.int(2));
  }
  return { ...s, glow };
}

/** The textures of one world (§6): walls, floor and ceiling, generated in code. */
export function createWorldTextures(world: WorldId, size: number, normalMaps: boolean, anisotropy: number): WorldTextures {
  const rng = new Rng(20261213 + WORLD_SEED[world]);
  let wall: Layer;
  let floor: Layer;
  let ceil: Layer;
  switch (world) {
    case 'ossuary':
      wall = skullWall(size, rng);
      floor = stoneBlocks(size, rng, { rows: 3, base: [84, 78, 70], spread: 0.28, moss: 0.02, irregular: true, cracks: 8 });
      ceil = stoneBlocks(size, rng, { rows: 4, base: [48, 44, 40], spread: 0.3, moss: 0, irregular: true, cracks: 4 });
      break;
    case 'hedge':
      wall = hedgeWall(size, rng);
      floor = hedgeWall(size, rng, true);
      ceil = hedgeWall(size, rng);
      break;
    case 'energy':
      wall = energyWall(size, rng, [70, 200, 255]);
      floor = energyWall(size, rng, [200, 70, 255], true);
      ceil = energyWall(size, rng, [40, 90, 160], true);
      break;
    case 'frost':
      wall = iceWall(size, rng);
      floor = iceWall(size, rng, true);
      ceil = stoneBlocks(size, rng, { rows: 4, base: [60, 72, 88], spread: 0.3, moss: 0, irregular: true, cracks: 4 });
      break;
    case 'magma':
      wall = magmaWall(size, rng);
      floor = magmaWall(size, rng, true);
      ceil = stoneBlocks(size, rng, { rows: 4, base: [30, 26, 24], spread: 0.3, moss: 0, irregular: true, cracks: 4 });
      break;
    default:
      // grey mountain stone: neutral, so the warm torchlight does not turn it yellow
      wall = stoneBlocks(size, rng, { rows: 5, base: [104, 106, 109], spread: 0.32, moss: 0.12, irregular: true, cracks: 10 });
      floor = stoneBlocks(size, rng, { rows: 3, base: [98, 98, 100], spread: 0.28, moss: 0.04, irregular: true, cracks: 6 });
      ceil = stoneBlocks(size, rng, { rows: 4, base: [62, 63, 66], spread: 0.3, moss: 0.03, irregular: true, cracks: 4 });
  }
  const surf = (s: Layer, strength: number): SurfaceTextures => ({
    map: toTexture(s.color, true, anisotropy),
    normalMap: normalMaps ? toTexture(normalFromHeight(s.height, strength), false, anisotropy) : undefined,
    emissiveMap: s.glow ? toTexture(s.glow, true, anisotropy) : undefined,
  });
  return {
    wall: surf(wall, 4),
    floor: surf(floor, 3),
    ceiling: surf(ceil, 3),
    sigil: sigilTexture(),
    glow: glowTexture(),
  };
}

const WORLD_SEED: Record<WorldId, number> = { catacombs: 0, ossuary: 11, hedge: 23, energy: 37, frost: 41, magma: 53 };

export function disposeTextures(t: WorldTextures): void {
  for (const s of [t.wall, t.floor, t.ceiling]) {
    s.map.dispose();
    s.normalMap?.dispose();
    s.emissiveMap?.dispose();
  }
  t.sigil.dispose();
  t.glow.dispose();
}
