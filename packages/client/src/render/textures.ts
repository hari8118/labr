import * as THREE from 'three';
import { Rng } from '@ld/shared';

/**
 * Procedural textures (§16): generated once at load, so the download stays tiny.
 * Each surface gets a colour map and, on Medium/High, a normal map from a height map.
 */
export interface SurfaceTextures {
  map: THREE.Texture;
  normalMap?: THREE.Texture;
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

export function createCatacombTextures(size: number, normalMaps: boolean, anisotropy: number): WorldTextures {
  const rng = new Rng(20261213);
  // grey mountain stone: neutral, so the warm torchlight does not turn it yellow
  const wall = stoneBlocks(size, rng, { rows: 5, base: [104, 106, 109], spread: 0.32, moss: 0.12, irregular: true, cracks: 10 });
  const floor = stoneBlocks(size, rng, { rows: 3, base: [76, 77, 79], spread: 0.28, moss: 0.04, irregular: true, cracks: 6 });
  const ceil = stoneBlocks(size, rng, { rows: 4, base: [50, 51, 54], spread: 0.3, moss: 0.03, irregular: true, cracks: 4 });
  const surf = (s: { color: HTMLCanvasElement; height: HTMLCanvasElement }, strength: number): SurfaceTextures => ({
    map: toTexture(s.color, true, anisotropy),
    normalMap: normalMaps ? toTexture(normalFromHeight(s.height, strength), false, anisotropy) : undefined,
  });
  return {
    wall: surf(wall, 4),
    floor: surf(floor, 3),
    ceiling: surf(ceil, 3),
    sigil: sigilTexture(),
    glow: glowTexture(),
  };
}

export function disposeTextures(t: WorldTextures): void {
  for (const s of [t.wall, t.floor, t.ceiling]) {
    s.map.dispose();
    s.normalMap?.dispose();
  }
  t.sigil.dispose();
  t.glow.dispose();
}
