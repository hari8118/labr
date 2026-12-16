import * as THREE from 'three';
import { CELL, WALL_H } from '@ld/shared';
import type { Preset } from '../render/presets';
import { patchMazeMaterial, type LightMask } from '../render/lightMask';
import type { ItemArt } from './ItemArt';

function stoneMat(preset: Preset, mask: LightMask, color: number, emissive = 0): THREE.Material {
  const m =
    preset.material === 'lambert'
      ? new THREE.MeshLambertMaterial({ color, emissive })
      : new THREE.MeshPhongMaterial({ color, emissive, shininess: 6 });
  patchMazeMaterial(m, mask);
  return m;
}

/** Where the three obelisks stand (radians): clear of the chamber's four doorways. */
const OBELISK_ANGLES = [Math.PI / 4, (Math.PI * 11) / 12, (Math.PI * 19) / 12];
const OBELISK_R = 3.0;
const SOCKET_Y = 1.55;
const CRYSTAL_Y = 1.75;
const FLIGHT = 1.1;
const FILL = 1.3;
const FINALE = 4.5;
const RUNE_BLUE = 0x6f9dff;

/** The glyph circle carved into the dais: rings, ticks and runes, drawn once. */
function glyphTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.translate(256, 256);
  g.strokeStyle = '#ffffff';
  g.lineCap = 'round';
  const ring = (r: number, w: number) => {
    g.lineWidth = w;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  };
  ring(250, 5);
  ring(232, 2);
  ring(150, 4);
  ring(136, 2);
  // ticks between the outer rings
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    const r0 = i % 4 === 0 ? 232 : 240;
    g.lineWidth = i % 4 === 0 ? 3 : 1.5;
    g.beginPath();
    g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    g.lineTo(Math.cos(a) * 250, Math.sin(a) * 250);
    g.stroke();
  }
  // a band of runes: angular strokes from a fixed seed, the same every time
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 24; i++) {
    g.save();
    g.rotate((i / 24) * Math.PI * 2);
    g.translate(0, -186);
    g.lineWidth = 3.2;
    g.beginPath();
    const pts = 3 + Math.floor(rnd() * 3);
    let x = (rnd() - 0.5) * 18;
    let y = -18;
    g.moveTo(x, y);
    for (let k = 0; k < pts; k++) {
      x = (rnd() - 0.5) * 24;
      y += 36 / pts;
      g.lineTo(x, y);
    }
    g.moveTo(-10, (rnd() - 0.5) * 20);
    g.lineTo(10, (rnd() - 0.5) * 20);
    g.stroke();
    g.restore();
  }
  // the three-pointed star joining the obelisks
  g.lineWidth = 3;
  for (let k = 0; k < 2; k++) {
    g.beginPath();
    OBELISK_ANGLES.forEach((a, i) => {
      const r = k ? 136 : 232;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    g.closePath();
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowMat(color: number, opacity: number, fog = true): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog, side: THREE.DoubleSide });
}

interface Flight {
  slot: number;
  t: number;
  from: THREE.Vector3;
}

/**
 * The Rune Altar (§4.3), rebuilt in v0.7 as the floor's centrepiece: a two-step dais with a
 * carved glyph circle, three obelisks that each hold a Rune Stone, and a crystal heart on a
 * carved pedestal. Placing a rune flies it into its obelisk; light runs down the obelisk, along
 * a channel in the floor and round a third of the circle. The third rune wakes the altar:
 * beams join the obelisks to the crystal, it rises and blazes, a shockwave rolls out and a
 * column of light climbs to the ceiling. Emissive meshes and sprites only: no extra lights,
 * so it costs the same on every phone.
 */
export class Altar {
  readonly group = new THREE.Group();
  readonly x: number;
  readonly z: number;
  /** Runes the altar counts (the game's number). */
  placed = 0;
  /** Solid parts for the player to bump into (world x, z, radius). */
  readonly solids: { x: number; z: number; r: number }[] = [];
  /** A rune arrived in its socket (world position), and the finale began. */
  onArrive?: (slot: number, x: number, y: number, z: number) => void;
  onFinale?: () => void;
  private runes: THREE.Object3D[] = [];
  private runeGlow: THREE.Sprite[] = [];
  private veins: THREE.Mesh[] = [];
  private channels: THREE.Mesh[] = [];
  private sectors: THREE.Mesh[] = [];
  private beams: THREE.Mesh[] = [];
  private sockets: THREE.Vector3[] = [];
  /** 0..1 how lit each obelisk is; -1 = no rune yet. */
  private fill = [-1, -1, -1];
  private flights: Flight[] = [];
  private shown = 0;
  private finaleT = -1;
  private crystal: THREE.Mesh;
  private crystalMat: THREE.MeshBasicMaterial;
  private core: THREE.Sprite;
  private halo: THREE.Sprite;
  private shock: THREE.Mesh;
  private column: THREE.Mesh;
  private ringBase: THREE.Mesh;
  private disposables: { dispose(): void }[] = [];
  private tmp = new THREE.Vector3();

  constructor(cx: number, cy: number, preset: Preset, mask: LightMask, art: ItemArt) {
    this.x = (cx + 0.5) * CELL;
    this.z = (cy + 0.5) * CELL;
    this.group.position.set(this.x, 0, this.z);
    const D = this.disposables;
    const stone = stoneMat(preset, mask, 0x9a9da2);
    const dark = stoneMat(preset, mask, 0x4a4d52);
    const trim = stoneMat(preset, mask, 0x7d6a4a); // bronze-gold inlay
    D.push(stone, dark, trim);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = this.group) => {
      const m = new THREE.Mesh(geo, mat);
      parent.add(m);
      D.push(geo);
      return m;
    };

    // the dais: two low steps
    add(new THREE.CylinderGeometry(3.45, 3.55, 0.05, 48).translate(0, 0.025, 0), dark);
    add(new THREE.CylinderGeometry(3.0, 3.06, 0.04, 48).translate(0, 0.07, 0), stone);
    add(new THREE.TorusGeometry(3.03, 0.03, 4, 64).rotateX(Math.PI / 2).translate(0, 0.09, 0), trim);

    // the glyph circle: faint when asleep, a third lights per rune
    const tex = glyphTexture();
    D.push(tex);
    const ringGeo = new THREE.RingGeometry(0.05, 2.95, 64, 1);
    const baseMat = glowMat(0x6f8fd0, 0.06);
    baseMat.map = tex;
    this.ringBase = add(ringGeo, baseMat);
    this.ringBase.rotation.x = -Math.PI / 2;
    this.ringBase.position.y = 0.095;
    D.push(baseMat);
    for (let i = 0; i < 3; i++) {
      const mid = OBELISK_ANGLES[i];
      const geo = new THREE.RingGeometry(0.05, 2.95, 24, 1, -mid - Math.PI / 3, (Math.PI * 2) / 3);
      const mat = glowMat(RUNE_BLUE, 0);
      mat.map = tex;
      const sec = add(geo, mat);
      sec.rotation.x = -Math.PI / 2;
      sec.position.y = 0.1;
      this.sectors.push(sec);
      D.push(mat);
    }

    // the central pedestal: carved column, bronze bands, a bowl for the heart crystal
    add(new THREE.CylinderGeometry(0.9, 1.0, 0.22, 12).translate(0, 0.2, 0), dark);
    const profile = [
      [0.62, 0],
      [0.5, 0.08],
      [0.42, 0.2],
      [0.36, 0.55],
      [0.4, 0.62],
      [0.36, 0.7],
      [0.34, 0.95],
      [0.52, 1.08],
      [0.6, 1.16],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    add(new THREE.LatheGeometry(profile, 12).translate(0, 0.3, 0), stone);
    add(new THREE.TorusGeometry(0.39, 0.035, 5, 16).rotateX(Math.PI / 2).translate(0, 0.92, 0), trim);
    const bowl = [
      [0.15, 0],
      [0.55, 0.06],
      [0.68, 0.18],
      [0.62, 0.2],
      [0.5, 0.1],
      [0.1, 0.06],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    add(new THREE.LatheGeometry(bowl, 16).translate(0, 1.44, 0), trim);
    this.crystalMat = new THREE.MeshBasicMaterial({ color: 0x1c2a4a, transparent: true, opacity: 0.95, fog: false });
    D.push(this.crystalMat);
    this.crystal = add(new THREE.OctahedronGeometry(0.26, 0).scale(1, 1.7, 1), this.crystalMat);
    this.crystal.position.y = CRYSTAL_Y;
    this.core = art.glow(RUNE_BLUE, 1.2);
    this.core.material.fog = false;
    this.core.position.y = CRYSTAL_Y;
    this.halo = art.glow(0x9fc0ff, 4);
    this.halo.material.fog = false;
    this.halo.material.opacity = 0;
    this.halo.position.y = CRYSTAL_Y;
    this.group.add(this.core, this.halo);
    this.solids.push({ x: this.x, z: this.z, r: 1.0 });

    // three obelisks with a socket facing the heart
    for (let i = 0; i < 3; i++) {
      const a = OBELISK_ANGLES[i];
      const ox = Math.cos(a) * OBELISK_R;
      const oz = Math.sin(a) * OBELISK_R;
      const ob = new THREE.Group();
      ob.position.set(ox, 0.09, oz);
      // face the centre with local -z
      ob.rotation.y = Math.atan2(ox, oz);
      this.group.add(ob);
      add(new THREE.BoxGeometry(0.95, 0.28, 0.95).translate(0, 0.14, 0), dark, ob);
      add(new THREE.BoxGeometry(0.75, 0.12, 0.75).translate(0, 0.34, 0), stone, ob);
      add(new THREE.CylinderGeometry(0.2, 0.33, 2.5, 4, 1).rotateY(Math.PI / 4).translate(0, 1.65, 0), stone, ob);
      add(new THREE.ConeGeometry(0.24, 0.45, 4).rotateY(Math.PI / 4).translate(0, 3.12, 0), trim, ob);
      // the socket: a bronze ring on the inner face
      add(new THREE.TorusGeometry(0.2, 0.035, 5, 18).translate(0, SOCKET_Y, -0.3), trim, ob);
      // the vein: a strip of light from the socket down to the base, filled from the top
      const vmat = glowMat(RUNE_BLUE, 0.9);
      const vein = add(new THREE.PlaneGeometry(0.07, 1.25).translate(0, -0.625, 0), vmat, ob);
      vein.position.set(0, SOCKET_Y - 0.2, -0.25);
      vein.rotation.y = Math.PI;
      vein.scale.y = 0.001;
      vein.visible = false;
      this.veins.push(vein);
      D.push(vmat);
      // the channel in the floor from the obelisk to the pedestal
      const len = OBELISK_R - 1.0 - 0.45;
      const cmat = glowMat(RUNE_BLUE, 0.85);
      const ch = add(new THREE.PlaneGeometry(0.09, len).rotateX(-Math.PI / 2).translate(0, 0, -len / 2), cmat, ob);
      ch.position.set(0, 0.025, -0.45);
      ch.scale.z = 0.001;
      ch.visible = false;
      this.channels.push(ch);
      D.push(cmat);
      // the socket's world position (local to the altar group)
      const sock = new THREE.Vector3(0, SOCKET_Y + 0.09, -0.32).applyAxisAngle(new THREE.Vector3(0, 1, 0), ob.rotation.y).add(ob.position);
      this.sockets.push(sock);
      const rune = art.mesh('rune');
      rune.scale.setScalar(0.75);
      rune.position.copy(sock);
      rune.visible = false;
      const glow = art.glow(RUNE_BLUE, 1.0);
      glow.position.copy(sock);
      glow.visible = false;
      this.runes.push(rune);
      this.runeGlow.push(glow);
      this.group.add(rune, glow);
      // the beam from the socket to the heart (the finale)
      const to = new THREE.Vector3(0, CRYSTAL_Y, 0);
      const dist = sock.distanceTo(to);
      const bmat = glowMat(0x9fc0ff, 0, false);
      const beam = add(new THREE.CylinderGeometry(0.035, 0.035, dist, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, dist / 2), bmat);
      beam.position.copy(sock);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), to.clone().sub(sock).normalize());
      beam.visible = false;
      this.beams.push(beam);
      D.push(bmat);
      const wx = this.x + ox;
      const wz = this.z + oz;
      this.solids.push({ x: wx, z: wz, r: 0.6 });
    }

    // the finale pieces
    const smat = glowMat(0xbcd4ff, 0, false);
    this.shock = add(new THREE.RingGeometry(0.85, 1, 64).rotateX(-Math.PI / 2), smat);
    this.shock.position.y = 0.15;
    this.shock.visible = false;
    D.push(smat);
    const colMat = glowMat(0x9fc0ff, 0, false);
    this.column = add(new THREE.CylinderGeometry(0.45, 0.8, WALL_H * 1.6, 24, 1, true).translate(0, WALL_H * 0.8, 0), colMat);
    this.column.visible = false;
    D.push(colMat);
  }

  /**
   * More runes in the altar. `from` (world) is where each flies from (the hand that placed it);
   * without it they fall from above. `instant`: no animation (rebuilding the floor).
   */
  place(n: number, from?: THREE.Vector3, instant = false): void {
    const before = this.placed;
    this.placed = Math.min(3, this.placed + n);
    for (let slot = before; slot < this.placed; slot++) {
      if (instant) {
        this.fill[slot] = 1;
        this.runes[slot].visible = this.runeGlow[slot].visible = true;
        this.runes[slot].position.copy(this.sockets[slot]);
        this.shown = slot + 1;
        continue;
      }
      const start = from
        ? new THREE.Vector3(from.x - this.x, from.y, from.z - this.z)
        : this.sockets[slot].clone().add(new THREE.Vector3(0, 3, 0));
      this.flights.push({ slot, t: -(slot - before) * 0.35, from: start });
    }
    if (instant && this.placed >= 3) this.finaleT = FINALE;
  }

  update(time: number, dt = 1 / 60): void {
    // runes in flight: an arc, spinning, then a snap into the socket
    for (const f of this.flights) {
      f.t += dt;
      if (f.t < 0) continue;
      const r = this.runes[f.slot];
      r.visible = this.runeGlow[f.slot].visible = true;
      const k = Math.min(1, f.t / FLIGHT);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const to = this.sockets[f.slot];
      r.position.lerpVectors(f.from, to, e);
      r.position.y += Math.sin(k * Math.PI) * 1.2;
      r.rotation.y = time * 8;
      this.runeGlow[f.slot].position.copy(r.position);
      this.runeGlow[f.slot].scale.setScalar(1 + Math.sin(k * Math.PI) * 0.8);
      if (k >= 1) {
        this.fill[f.slot] = 0;
        this.shown = Math.max(this.shown, f.slot + 1);
        this.tmp.copy(to).add(this.group.position);
        this.onArrive?.(f.slot, this.tmp.x, this.tmp.y, this.tmp.z);
      }
    }
    this.flights = this.flights.filter((f) => f.t < FLIGHT);

    // light runs down each lit obelisk, along its channel and round its third of the circle
    let allLit = true;
    for (let i = 0; i < 3; i++) {
      const f = this.fill[i];
      if (f < 0) {
        allLit = false;
        continue;
      }
      if (f < 1) this.fill[i] = Math.min(1, f + dt / FILL);
      const v = this.fill[i];
      const vein = Math.min(1, v * 2);
      const chan = Math.max(0, Math.min(1, v * 2 - 0.6));
      const sec = Math.max(0, (v - 0.5) * 2);
      this.veins[i].visible = this.channels[i].visible = true;
      this.veins[i].scale.y = Math.max(0.001, vein);
      this.channels[i].scale.z = Math.max(0.001, chan);
      const pulse = 0.75 + Math.sin(time * 3 + i) * 0.2;
      (this.veins[i].material as THREE.MeshBasicMaterial).opacity = 0.9 * pulse;
      (this.channels[i].material as THREE.MeshBasicMaterial).opacity = 0.8 * pulse;
      (this.sectors[i].material as THREE.MeshBasicMaterial).opacity = sec * (0.55 + Math.sin(time * 1.7 + i) * 0.1);
      if (v < 1) allLit = false;
      // the seated rune bobs and turns slowly
      if (!this.flights.some((fl) => fl.slot === i)) {
        const r = this.runes[i];
        r.position.copy(this.sockets[i]);
        r.position.y += Math.sin(time * 1.6 + i * 2) * 0.04;
        r.rotation.y = time * 0.9 + i;
        this.runeGlow[i].position.copy(r.position);
        this.runeGlow[i].scale.setScalar(0.9 + Math.sin(time * 2.4 + i) * 0.1 + (v < 1 ? (1 - v) * 1.5 : 0));
      }
    }
    if (allLit && this.placed >= 3 && this.finaleT < 0) {
      this.finaleT = 0;
      this.onFinale?.();
    }

    // the heart: dim and slow while it waits, blazing and lifted once all three are in
    const lit = this.shown / 3;
    let rise = 0;
    let blaze = lit * 0.35;
    if (this.finaleT >= 0) {
      const ft = (this.finaleT = Math.min(FINALE + 1, this.finaleT + dt));
      rise = Math.min(1, ft / 1.6);
      blaze = 0.35 + 0.65 * Math.min(1, ft / 1.2);
      // beams from the obelisks into the heart
      const beamK = Math.min(1, ft / 0.5) * (ft < FINALE ? 1 : 0.55);
      this.beams.forEach((b, i) => {
        b.visible = true;
        (b.material as THREE.MeshBasicMaterial).opacity = beamK * (0.55 + Math.sin(time * 9 + i) * 0.15);
      });
      // the shockwave rolls out across the chamber
      const sk = (ft - 0.9) / 1.4;
      this.shock.visible = sk > 0 && sk < 1;
      if (this.shock.visible) {
        this.shock.scale.setScalar(0.5 + sk * 6);
        (this.shock.material as THREE.MeshBasicMaterial).opacity = (1 - sk) * 0.8;
      }
      // a column of light climbs and settles to a soft glow
      const ck = Math.min(1, Math.max(0, (ft - 0.9) / 0.6));
      this.column.visible = ck > 0;
      this.column.scale.y = ck;
      (this.column.material as THREE.MeshBasicMaterial).opacity = ck * (ft < 3 ? 0.35 : 0.35 - Math.min(0.25, (ft - 3) * 0.12)) * (0.9 + Math.sin(time * 4) * 0.1);
      (this.ringBase.material as THREE.MeshBasicMaterial).opacity = 0.06 + 0.25 * Math.min(1, ft / 2);
    }
    const spin = 0.4 + lit * 0.6 + (this.finaleT >= 0 ? 2.2 : 0);
    this.crystal.rotation.y += dt * spin;
    this.crystal.position.y = CRYSTAL_Y + rise * 0.55 + Math.sin(time * 1.3) * (0.03 + rise * 0.05);
    this.crystalMat.color.setRGB(0.11 + blaze * 0.5, 0.16 + blaze * 0.62, 0.29 + blaze * 0.71);
    this.core.position.y = this.halo.position.y = this.crystal.position.y;
    this.core.scale.setScalar(1 + blaze * 1.6 + Math.sin(time * 3) * 0.08);
    this.core.material.opacity = 0.35 + blaze * 0.65;
    this.halo.material.opacity = this.finaleT >= 0 ? Math.min(0.55, this.finaleT * 0.4) * (0.85 + Math.sin(time * 2) * 0.15) : 0;
    this.halo.scale.setScalar(3 + rise * 2.5);
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.group.removeFromParent();
  }
}

/** The Exit Stairway (§4.3): a pit with steps going down and a beam visible through the fog. */
export class ExitStair {
  readonly group = new THREE.Group();
  readonly cell: number;
  readonly x: number;
  readonly z: number;
  private beamMat: THREE.MeshBasicMaterial;
  private disposables: { dispose(): void }[] = [];

  constructor(cell: number, w: number, preset: Preset, mask: LightMask) {
    this.cell = cell;
    this.x = ((cell % w) + 0.5) * CELL;
    this.z = (Math.floor(cell / w) + 0.5) * CELL;
    this.group.position.set(this.x, 0, this.z);
    const hole = new THREE.Mesh(
      new THREE.CircleGeometry(1.25, 24).rotateX(-Math.PI / 2).translate(0, 0.02, 0),
      new THREE.MeshBasicMaterial({ color: 0x000000 }),
    );
    const rimMat = stoneMat(preset, mask, 0x6a6c70);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.12, 6, 24).rotateX(-Math.PI / 2).translate(0, 0.04, 0), rimMat);
    // a few steps spiralling down into the dark
    const stepMat = stoneMat(preset, mask, 0x585a5e);
    const stepGeo = new THREE.BoxGeometry(0.9, 0.06, 0.35);
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(stepGeo, stepMat);
      const a = i * 0.8;
      s.position.set(Math.cos(a) * 0.65, -0.05 - i * 0.18, Math.sin(a) * 0.65);
      s.rotation.y = -a;
      this.group.add(s);
    }
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0x7dffb0,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false, // a guide you can see through walls and fog
      fog: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.1, WALL_H * 3, 16, 1, true).translate(0, WALL_H * 1.5, 0), this.beamMat);
    beam.renderOrder = 6;
    this.group.add(hole, rim, beam);
    this.disposables.push(hole.geometry, hole.material, rim.geometry, rimMat, stepGeo, stepMat, beam.geometry, this.beamMat);
  }

  update(time: number, camX: number, camZ: number): void {
    const d = Math.hypot(camX - this.x, camZ - this.z);
    // fade the beam when you are right next to it
    this.beamMat.opacity = (0.12 + Math.sin(time * 2.5) * 0.04) * Math.min(1, Math.max(0.15, (d - 2) / 8));
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.group.removeFromParent();
  }
}
