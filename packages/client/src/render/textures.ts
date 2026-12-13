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

/** Stone blocks in staggered rows with mortar, moss specks and grime. */
function stoneBlocks(
  size: number,
  rng: Rng,
  opts: { rows: number; base: [number, number, number]; spread: number; moss: number; irregular: boolean },
): { color: HTMLCanvasElement; height: HTMLCanvasElement } {
  const [color, ctx] = canvas(size);
  const [height, hctx] = canvas(size);
  const mortar = Math.max(2, Math.round(size / 96));
  ctx.fillStyle = '#16120f';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#000';
  hctx.fillRect(0, 0, size, size);

  const rowH = size / opts.rows;
  for (let r = 0; r < opts.rows; r++) {
    const cols = opts.irregular ? 2 + rng.int(2) : 2;
    const offset = (r % 2) * 0.5 + (opts.irregular ? rng.next() * 0.3 : 0);
    const widths: number[] = [];
    for (let c = 0; c < cols; c++) widths.push(0.7 + rng.next() * 0.6);
    const total = widths.reduce((a, b) => a + b, 0);
    let x = offset * (size / cols);
    for (let c = 0; c < cols; c++) {
      const w = (widths[c] / total) * size;
      const y = r * rowH;
      const tint = 1 + (rng.next() - 0.5) * opts.spread;
      const [br, bg, bb] = opts.base.map((v) => Math.min(255, Math.max(0, v * tint)));
      const lift = 150 + rng.int(80);
      // draw wrapped horizontally so the texture tiles
      for (const wrap of [-size, 0, size]) {
        ctx.fillStyle = `rgb(${br | 0},${bg | 0},${bb | 0})`;
        ctx.fillRect(x + wrap + mortar, y + mortar, w - mortar * 2, rowH - mortar * 2);
        hctx.fillStyle = `rgb(${lift},${lift},${lift})`;
        hctx.fillRect(x + wrap + mortar, y + mortar, w - mortar * 2, rowH - mortar * 2);
        // bevel: darker lower-right edge
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(x + wrap + mortar, y + rowH - mortar * 3, w - mortar * 2, mortar * 2);
        ctx.fillRect(x + wrap + w - mortar * 3, y + mortar, mortar * 2, rowH - mortar * 2);
      }
      x += w;
    }
  }
  overlayNoise(ctx, size, rng, 0.32, [8, 32, 96]);
  overlayNoise(hctx, size, rng, 0.45, [16, 64]);

  // moss and grime specks
  for (let i = 0; i < size * opts.moss; i++) {
    const px = rng.next() * size;
    const py = rng.next() * size;
    const r = rng.next() * size * 0.012 + 1;
    ctx.fillStyle = rng.next() < 0.5 ? 'rgba(52,70,30,0.35)' : 'rgba(10,8,6,0.35)';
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
  const wall = stoneBlocks(size, rng, { rows: 6, base: [96, 86, 74], spread: 0.35, moss: 0.25, irregular: false });
  const floor = stoneBlocks(size, rng, { rows: 3, base: [70, 64, 58], spread: 0.3, moss: 0.08, irregular: true });
  const ceil = stoneBlocks(size, rng, { rows: 4, base: [44, 40, 36], spread: 0.3, moss: 0.05, irregular: true });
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
