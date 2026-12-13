import * as THREE from 'three';
import {
  bfs,
  CELL,
  DIRS,
  DX,
  DY,
  FIRST_SHIFT_SECONDS,
  FLAG_SIGIL,
  FLAG_ROOM,
  FLAG_VAULT,
  floorSpec,
  generateFloor,
  GRENADE,
  hasWall,
  HERBS_HEAL,
  inBounds,
  isLocked,
  ITEMS,
  MEDKIT_HEAL,
  N,
  openings,
  placeItems,
  PLAYER,
  PLAYER_RADIUS,
  randomSeed,
  raycastWalls,
  relayout,
  resolveCircle,
  Rng,
  RUNES_DONE_SHIFT_SECONDS,
  scatterItems,
  setWall,
  SHIFT,
  TORCH_BURN,
  unionMaze,
  WALL_H,
  WEAPONS,
  type Dir,
  type Floor,
  type FloorSpec,
  type ItemKind,
  type Maze,
  type MonsterKind,
  type WeaponKind,
} from '@ld/shared';
import { PRESETS, lowerPreset, type Preset } from '../render/presets';
import { createCatacombTextures, disposeTextures, type WorldTextures } from '../render/textures';
import { LightMask } from '../render/lightMask';
import { AdaptiveResolution } from '../render/adaptiveRes';
import { Particles } from '../render/Particles';
import { MazeView } from '../world/MazeView';
import { HandTorch } from '../world/torch';
import { ItemArt } from '../world/ItemArt';
import { Altar, ExitStair } from '../world/Landmarks';
import { Models } from '../assets/Models';
import { Player } from '../entities/Player';
import { PlayerAvatar } from '../entities/PlayerAvatar';
import { CameraRig } from '../camera/CameraRig';
import type { Input } from '../input/Input';
import type { Ambience } from '../audio/Ambience';
import { Minimap } from '../ui/Minimap';
import type { Hud } from '../ui/Hud';
import { saveSettings, settings, type PresetName } from '../settings';
import { Monsters, type Monster } from './Monsters';
import { WorldItems, type WorldItem } from './WorldItems';
import { Inventory, type InventoryState } from './Inventory';
import { ViewModel } from './ViewModel';

export interface GameUi {
  stats: HTMLElement;
  minimap: HTMLCanvasElement;
  cameraButton: HTMLElement;
  hud: Hud;
  toast(msg: string): void;
  /** The run ended (no Second Wind left). */
  onDeath(floor: number): void;
  setFade(on: boolean): void;
}

type ShiftPhase = 'calm' | 'moving';

interface Grenade {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  mesh: THREE.Object3D;
}

const TORCH_RADIUS = 10;
const SCONCE_RADIUS = 9;
const FOG_COLOR = 0x050403;
const SEEN_SHIFT_KEY = 'ld.seenShift';

function vibrate(p: number | number[]): void {
  try {
    navigator.vibrate?.(p);
  } catch {
    /* not supported */
  }
}

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 1, 0.05, 80);
  readonly player = new Player();
  readonly rig: CameraRig;
  readonly inv = new Inventory();
  preset: Preset;
  floor!: Floor;
  floorNo = 1;
  spec!: FloorSpec;
  /** 'title' (attract mode), 'play', 'pause', 'dead', 'transition'. */
  state: 'title' | 'play' | 'pause' | 'dead' | 'transition' = 'title';
  loaded = false;
  /** The attack button is being held: keep swinging. */
  attackHeld = false;

  private mask = new LightMask();
  private models: Models;
  private art!: ItemArt;
  private particles: Particles;
  private view: MazeView | null = null;
  private tex: WorldTextures | null = null;
  private minimap: Minimap | null = null;
  private monsters!: Monsters;
  private items!: WorldItems;
  private altar: Altar | null = null;
  private exit: ExitStair | null = null;
  private vm!: ViewModel;
  private avatar!: PlayerAvatar;
  private lightGroup = new THREE.Group();
  private lights: THREE.PointLight[] = [];
  private lightTarget: number[] = [];
  private slotSconce: number[] = [];
  private sconceDist = new Int32Array(0);
  private lastPlayerCell = -1;
  private vmTorch: HandTorch;
  private tppTorch: HandTorch;
  private hemi: THREE.HemisphereLight;
  private adaptive = new AdaptiveResolution();
  private rng = new Rng(randomSeed());
  private time = 0;
  private lastFrame = 0;
  private statFrames = 0;
  private statTime = 0;
  private statMs = 0;
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector2();
  private glowTex: THREE.Texture;

  // floor state
  private runesPlaced = 0;
  private checkpoint: InventoryState | null = null;
  private secondWind = true;
  private spawnTimer = 30;
  private playerDist = new Int32Array(1);
  private flowCell = -1;
  private flowDirty = true;
  private grenades: Grenade[] = [];
  private healPool = 0;
  // the Shift
  private shiftPhase: ShiftPhase = 'calm';
  private shiftTimer = 300;
  private shiftT = 0;
  private shiftIndex = 0;
  private shiftTo: Maze | null = null;
  private shiftUnion: Maze | null = null;
  private shiftNext: Maze | null = null;
  private shiftFlags = { rumble: false, bell: false, slam: false, damage: false, lastTick: 99 };
  // combat
  private swing: { t: number; hitAt: number; dur: number; done: boolean; weak: boolean; kind: WeaponKind } | null = null;
  private attackCooldown = 0;
  private shake = 0;
  private hitStop = 0;
  private flash = 0;
  private interaction: (() => void) | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    initialPreset: PresetName,
    private input: Input,
    private audio: Ambience,
    private ui: GameUi,
    private gpuName: string,
  ) {
    this.gpuName = gpuName.replace(/^ANGLE \((.*)\)$/, '$1').slice(0, 48);
    this.preset = PRESETS[initialPreset];
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.preset.antialias,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = settings.brightness;
    this.scene.background = new THREE.Color(FOG_COLOR);
    this.scene.fog = new THREE.Fog(FOG_COLOR, 1.5, this.preset.viewDistance);
    this.hemi = new THREE.HemisphereLight(0x5a4d40, 0x0d0a08, 0.35);
    this.scene.add(this.hemi, this.lightGroup, this.camera);

    this.rig = new CameraRig(this.camera, settings.camera);
    this.rig.headBob = settings.headBob;
    this.rig.fppFov = settings.fov;

    this.glowTex = createGlow();
    this.vmTorch = new HandTorch(this.glowTex, { viewModel: true });
    this.tppTorch = new HandTorch(this.glowTex, { viewModel: false });
    this.particles = new Particles(this.glowTex);
    this.scene.add(this.particles.points);
    this.models = new Models(this.mask);

    this.player.onFootstep = (sprint) => this.onFootstep(sprint);
    input.onCameraKey = () => this.toggleCamera();
    input.onKey = (code) => this.onKey(code);

    this.applyPreset(initialPreset, false);
    window.addEventListener('resize', () => (this.needsResize = true));
    this.resize();
    requestAnimationFrame(this.frame);
  }

  /** Load models, then show a floor behind the title screen. */
  async load(onProgress?: (done: number, total: number) => void): Promise<void> {
    await this.models.load(onProgress);
    this.models.setPreset(this.preset);
    this.art = new ItemArt(this.models, this.mask, this.glowTex);
    this.art.setPreset(this.preset);
    this.vm = new ViewModel(this.art, this.vmTorch);
    this.avatar = new PlayerAvatar(this.models, this.art, this.tppTorch);
    this.scene.add(this.avatar.root);
    this.monsters = new Monsters(this.models, {
      attackPlayer: (m, dmg) => this.monsterHitsPlayer(m, dmg),
      sound: (kind, m) => this.monsterSound(kind, m),
      died: (m) => this.monsterDied(m),
    });
    this.items = new WorldItems(this.art);
    this.scene.add(this.monsters.group, this.items.group);
    this.loaded = true;
    this.newGame();
    this.state = 'title';
  }

  // ---------- setup ----------

  applyPreset(name: PresetName, rebuildWorld = true): void {
    this.preset = PRESETS[name];
    const p = this.preset;
    if (this.tex) disposeTextures(this.tex);
    this.tex = createCatacombTextures(p.textureSize, p.normalMaps, p.anisotropy);
    (this.scene.fog as THREE.Fog).far = p.viewDistance;
    this.camera.far = p.viewDistance + 8;
    this.camera.updateProjectionMatrix();

    // fixed light pool: the count never changes during play (no shader recompiles, §20.3.3)
    this.lights.forEach((l) => l.removeFromParent());
    this.lights = [];
    for (let i = 0; i < p.lights; i++) {
      const torch = i === 0;
      const l = new THREE.PointLight(torch ? 0xffa865 : 0xff9446, 0, torch ? TORCH_RADIUS : SCONCE_RADIUS, 2);
      this.lightGroup.add(l);
      this.lights.push(l);
    }
    this.lightTarget = new Array(p.lights).fill(0);
    this.slotSconce = new Array(p.lights).fill(-1);
    this.adaptive.reset();
    if (this.loaded) this.needsResize = true;
    else this.resize();
    if (this.loaded) {
      this.models.setPreset(p);
      this.art.setPreset(p);
      // items keep their old materials otherwise
      const keep = this.items.list.map((i) => ({ kind: i.kind, x: i.x, z: i.z, count: i.count, durability: i.durability }));
      this.items.clear();
      keep.forEach((k) => this.items.add(k.kind, k.x, k.z, k));
      const w = this.inv.weapon;
      this.avatar.setWeapon('fists');
      this.avatar.setWeapon(w);
    }
    if (rebuildWorld && this.floor) this.buildWorld();
  }

  /** A whole new run from floor 1 (or 6 for the stress test). */
  newGame(): void {
    this.inv.reset();
    this.player.health = this.player.maxHealth;
    this.player.stamina = 100;
    this.startFloor(settings.mazeSize === 'stress' ? 6 : 1);
  }

  /** Build floor n. Inventory carries over; runes never do. */
  startFloor(n: number, seed = randomSeed()): void {
    this.floorNo = n;
    this.spec = floorSpec(n);
    this.floor = generateFloor({ ...this.spec, seed, sconceDensity: 3 });
    this.rng = new Rng(seed ^ 0xa11ce);
    this.inv.takeRunes();
    this.checkpoint = this.inv.save();
    this.secondWind = true;
    this.runesPlaced = 0;
    this.grenades.forEach((g) => g.mesh.removeFromParent());
    this.grenades = [];
    this.swing = null;
    this.healPool = 0;
    this.shiftPhase = 'calm';
    this.shiftIndex = 0;
    this.shiftNext = this.shiftUnion = null;
    this.resetShiftFlags();
    let first = false;
    try {
      first = !localStorage.getItem(SEEN_SHIFT_KEY);
    } catch {
      /* no storage */
    }
    this.shiftTimer = n === 1 && first ? FIRST_SHIFT_SECONDS : this.spec.shiftSeconds;
    this.spawnTimer = 25 + this.rng.next() * 15;

    const { x, y } = this.floor.spawn;
    this.player.spawnAt(x, y);
    const m = this.floor.maze;
    const yawFor = [0, -Math.PI / 2, Math.PI, Math.PI / 2];
    const open = DIRS.find((d) => !hasWall(m, x, y, d)) ?? N;
    this.player.yaw = yawFor[open];
    this.player.pitch = 0;
    this.player.invulnerable = 0;
    this.buildWorld();
    this.populate(seed);
    this.ui.hud.reset();
    this.updateObjective();
    this.avatar.revive();
    this.avatar.setWeapon(this.inv.weapon);
    this.vm.setWeapon(this.inv.weapon);
  }

  private buildWorld(): void {
    this.view?.dispose();
    this.altar?.dispose();
    this.exit?.dispose();
    this.exit = null;
    this.mask.setMaze(this.floor.maze);
    this.view = new MazeView(this.floor, this.preset, this.tex!, this.mask);
    this.scene.add(this.view.group);
    this.minimap = new Minimap(this.ui.minimap, this.floor);
    const { altar } = this.floor;
    this.altar = new Altar(altar.x, altar.y, this.preset, this.mask, this.art);
    this.altar.place(this.runesPlaced);
    this.scene.add(this.altar.group);
    this.sconceDist = new Int32Array(this.floor.maze.w * this.floor.maze.h);
    this.playerDist = new Int32Array(this.floor.maze.w * this.floor.maze.h);
    this.slotSconce.fill(-1);
    this.lastPlayerCell = -1;
    this.flowDirty = true;
    this.renderer.compile(this.scene, this.camera); // shader warm-up (§20.3.4)
  }

  /** Runes, loose items and the first monsters. */
  private populate(seed: number): void {
    const f = this.floor;
    const m = f.maze;
    this.items.clear();
    this.monsters.clear();
    for (const v of f.vaults) this.items.addAtCell('rune', v.y * m.w + v.x, m, true);
    for (const it of placeItems(f, seed ^ 0x1735, this.spec.items)) this.items.addAtCell(it.kind, it.cell, m);

    // one Rune Vault has an elite guard (§4.3)
    const guardKind: MonsterKind = this.floorNo <= 1 ? 'crawler' : this.floorNo <= 3 ? 'stalker' : 'knight';
    const v = this.rng.pick(f.vaults);
    const vc = v.y * m.w + v.x;
    const out = DIRS.find((d) => !hasWall(m, v.x, v.y, d)) ?? N;
    const g = this.monsters.spawn(guardKind, vc, m, { elite: true, guard: true, yaw: [0, -Math.PI / 2, Math.PI, Math.PI / 2][out] });
    g.x += DX[out] * 1.1;
    g.z += DY[out] * 1.1;

    const fromSpawn = bfs(m, [f.spawn.y * m.w + f.spawn.x]);
    for (let i = 1; i < this.spec.startMobs; i++) {
      const cell = this.pickSpawnCell(fromSpawn, 8);
      if (cell >= 0) this.monsters.spawn(this.floorNo >= 2 && this.rng.next() < 0.35 ? 'stalker' : 'crawler', cell, m);
    }
  }

  /** A free cell at least minSteps away (along paths), not a sigil, room or vault, out of sight. */
  private pickSpawnCell(dist: Int32Array, minSteps: number): number {
    const m = this.floor.maze;
    const busy = new Set(this.monsters.list.map((x) => x.cellY * m.w + x.cellX));
    const options: number[] = [];
    for (let i = 0; i < m.w * m.h; i++) {
      if (dist[i] < minSteps || busy.has(i) || m.flags[i] & (FLAG_SIGIL | FLAG_ROOM | FLAG_VAULT)) continue;
      const x = ((i % m.w) + 0.5) * CELL;
      const z = (Math.floor(i / m.w) + 0.5) * CELL;
      const dx = x - this.player.x;
      const dz = z - this.player.z;
      const d = Math.hypot(dx, dz);
      if (d < 22 && raycastWalls(this.maze, this.player.x, this.player.z, dx / d, dz / d, d) >= d - 0.1) continue;
      options.push(i);
    }
    return options.length ? this.rng.pick(options) : -1;
  }

  /** The walls used for movement and light: old and new together while a Shift runs (§5.5). */
  get maze(): Maze {
    return this.shiftUnion ?? this.floor.maze;
  }

  private needsResize = false;

  resize(): void {
    this.needsResize = false;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, this.preset.pixelRatioCap) * this.adaptive.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setBrightness(v: number): void {
    this.renderer.toneMappingExposure = v;
  }

  toggleCamera(): void {
    settings.camera = this.rig.toggle();
    saveSettings();
    this.ui.cameraButton.textContent = settings.camera === 'fpp' ? 'FPP' : 'TPP';
  }

  // ---------- frame loop ----------

  private fpsCap(): number {
    return settings.fpsCap || this.preset.fps;
  }

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    const cap = this.fpsCap();
    const elapsed = now - this.lastFrame;
    if (elapsed < 1000 / cap - 2) return;
    this.lastFrame = now;
    if (elapsed > 500) return; // first frame or returning from background
    const dt = Math.min(0.1, elapsed / 1000);
    if (this.loaded) this.update(dt);
    // resizing clears the canvas, so only do it right before drawing a frame (no black flashes at a 30 fps cap)
    if (this.needsResize) this.resize();
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (this.loaded && this.rig.blend < 0.5 && this.state !== 'title') {
      this.renderer.clearDepth();
      this.renderer.render(this.vm.scene, this.camera);
    }
    this.trackPerformance(elapsed, dt, cap);
  };

  private update(dt: number): void {
    this.time += dt;
    const p = this.player;
    const playing = this.state === 'play';
    // a tiny freeze on solid hits makes them feel heavy
    const simDt = this.hitStop > 0 ? dt * 0.15 : dt;
    if (this.hitStop > 0) this.hitStop -= dt;

    if (playing) {
      const look = this.input.consumeLook();
      const k = 0.0042 * settings.sensitivity;
      p.yaw -= look.dx * k;
      p.pitch -= look.dy * k * (settings.invertY ? -1 : 1);
      p.update(simDt, this.input.movement(), this.maze);
    } else if (this.state === 'title') {
      p.yaw += dt * 0.15;
      p.update(dt, { x: 0, y: 0, sprint: false }, this.maze);
    } else {
      this.input.consumeLook();
      p.update(simDt, { x: 0, y: 0, sprint: false }, this.maze);
    }
    const [lo, hi] = this.rig.pitchLimits();
    p.pitch = Math.max(lo, Math.min(hi, p.pitch));
    this.pushOutOfObstacles();
    this.updateFlow();

    if (playing || this.state === 'dead') {
      this.updateShift(simDt);
      this.monsters.update(simDt, this.monsterWorld(), this.rng);
      this.updateSpawning(simDt);
    }
    if (playing) {
      this.updateCombat(simDt);
      this.updateInteraction();
      this.updateSurvival(dt);
    }
    this.updateGrenades(simDt);

    // camera, bodies, view model
    this.rig.update(dt, p, this.maze);
    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.12;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.12;
      this.shake = Math.max(0, this.shake - dt * 2.2);
    }
    this.avatar.setWeapon(this.inv.weapon);
    this.avatar.update(simDt, p.x, p.z, p.yaw, p.speed, p.sprinting, p.backwards);
    const tpp = this.rig.blend > 0.5;
    this.avatar.root.visible = tpp && this.rig.armLength > 0.7;
    this.vm.setWeapon(this.inv.weapon);
    this.vmTorch.update(this.time);
    this.tppTorch.update(this.time);
    const torchOn = this.inv.torch > 0;
    this.vmTorch.group.visible = this.tppTorch.group.visible = true;
    this.scene.updateMatrixWorld();
    this.vm.update(dt, this.camera, p.bob, Math.min(1, p.speed / 3.5), torchOn ? 1 : 0.15);

    this.updateLights(dt);
    this.view!.update(this.time, this.camera.position, this.preset.viewDistance, dt);
    this.view!.setAlert(this.alertLevel, this.time);
    this.altar?.update(this.time);
    this.exit?.update(this.time, this.camera.position.x, this.camera.position.z);
    this.items.update(this.time, this.camera.position.x, this.camera.position.z, this.preset.viewDistance);
    this.particles.update(simDt);
    this.minimap!.alert = this.alertLevel > 0;
    this.minimap!.exitCell = this.exit ? this.exit.cell : -1;
    this.minimap!.update(dt, p.x, p.z, p.yaw);
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 4);
    }
    this.hemi.intensity = 0.35 + this.flash * 2.5;
    this.audio.update(dt);
    this.updateHud(dt);
  }

  private get alertLevel(): number {
    if (this.shiftPhase === 'moving') return 2;
    if (this.shiftTimer <= SHIFT.fastAt) return 2;
    if (this.shiftTimer <= SHIFT.bellAt) return 1;
    return 0;
  }

  private monsterWorld() {
    const p = this.player;
    const lit = this.inv.torch > 0;
    return {
      maze: this.maze,
      playerDist: this.playerDist,
      px: p.x,
      pz: p.z,
      playerAlive: p.alive && this.state === 'play',
      seeRange: lit ? PLAYER.seenLit : PLAYER.seenDark,
      time: this.time,
      camX: this.camera.position.x,
      camZ: this.camera.position.z,
      viewDistance: this.preset.viewDistance,
    };
  }

  /** The chase flow field (§19.6): steps from the player's cell to every cell. */
  private updateFlow(): void {
    const m = this.maze;
    const c = this.player.cellY * m.w + this.player.cellX;
    if (c === this.flowCell && !this.flowDirty) return;
    this.flowCell = c;
    this.flowDirty = false;
    bfs(m, [c], Infinity, this.playerDist);
  }

  private pushOutOfObstacles(): void {
    const p = this.player;
    // the altar pedestal
    if (this.altar) {
      const dx = p.x - this.altar.x;
      const dz = p.z - this.altar.z;
      const d = Math.hypot(dx, dz);
      const r = 1.05 + PLAYER_RADIUS;
      if (d < r && d > 1e-4) {
        p.x = this.altar.x + (dx / d) * r;
        p.z = this.altar.z + (dz / d) * r;
      }
    }
    // monsters are solid
    for (const m of this.monsters?.list ?? []) {
      if (!m.alive) continue;
      const dx = p.x - m.x;
      const dz = p.z - m.z;
      const d = Math.hypot(dx, dz);
      const r = m.def.radius + PLAYER_RADIUS;
      if (d < r && d > 1e-4) {
        const push = r - d;
        p.x += (dx / d) * push * 0.5;
        p.z += (dz / d) * push * 0.5;
        m.x -= (dx / d) * push * 0.5;
        m.z -= (dz / d) * push * 0.5;
      }
    }
    const pos = { x: p.x, z: p.z };
    resolveCircle(this.maze, pos, PLAYER_RADIUS);
    p.x = pos.x;
    p.z = pos.z;
  }

  // ---------- the Shift (§5) ----------

  private resetShiftFlags(): void {
    this.shiftFlags = { rumble: false, bell: false, slam: false, damage: false, lastTick: 99 };
  }

  private updateShift(dt: number): void {
    if (this.shiftPhase === 'moving') {
      this.shiftT += dt;
      const t = this.shiftT;
      this.view!.setShiftTime(t, SHIFT.sinkEnd, SHIFT.crushAt, SHIFT.riseEnd);
      this.shake = Math.max(this.shake, 0.35);
      if (!this.shiftFlags.slam && t >= SHIFT.crushAt) {
        this.shiftFlags.slam = true;
        this.audio.slam();
        this.shake = 1.2;
        vibrate(250);
        for (let k = 0; k < 4; k++) this.particles.emit(this.player.x + (Math.random() - 0.5) * 6, WALL_H - 0.2, this.player.z + (Math.random() - 0.5) * 6, 6, 0x6a5a48, { speed: 0.6, up: -0.2, life: 1.4, gravity: 3, spread: 2 });
      }
      if (!this.shiftFlags.damage && t >= SHIFT.damageAt) {
        this.shiftFlags.damage = true;
        this.shiftDamage();
      }
      if (t >= SHIFT.riseEnd) this.endShift();
      this.audio.setRumble(1);
      return;
    }
    this.shiftTimer -= dt;
    const T = this.shiftTimer;
    this.audio.setRumble(T < SHIFT.rumbleAt ? ((SHIFT.rumbleAt - Math.max(0, T)) / SHIFT.rumbleAt) * 0.7 : 0);
    if (T < SHIFT.rumbleAt) this.shake = Math.max(this.shake, ((SHIFT.rumbleAt - T) / SHIFT.rumbleAt) * 0.12);
    if (!this.shiftFlags.rumble && T <= SHIFT.rumbleAt) {
      this.shiftFlags.rumble = true;
      this.ui.toast('The walls tremble…');
      vibrate(120);
    }
    if (!this.shiftFlags.bell && T <= SHIFT.bellAt) {
      this.shiftFlags.bell = true;
      this.audio.bell();
      vibrate([300, 120, 300]);
      this.ui.hud.showBanner('THE BELL TOLLS', 'Get to a glowing blue sigil before the walls move', 3.5);
      // work out the new layout now, not in the middle of the animation
      this.shiftNext = relayout(this.floor, this.shiftIndex + 1);
    }
    if (T <= SHIFT.fastAt) {
      const sec = Math.ceil(T);
      if (sec !== this.shiftFlags.lastTick && sec >= 1) {
        this.shiftFlags.lastTick = sec;
        this.audio.tick(sec <= 5);
        if (sec <= 5) vibrate(60);
      }
    }
    if (T <= 0) this.beginShift();
  }

  private beginShift(): void {
    const from = this.floor.maze;
    const to = this.shiftNext ?? relayout(this.floor, this.shiftIndex + 1);
    this.shiftNext = null;
    this.shiftPhase = 'moving';
    this.shiftT = 0;
    this.shiftTo = to;
    this.shiftUnion = unionMaze(from, to);
    this.view!.beginShift(from, to);
    this.mask.setMaze(this.shiftUnion);
    this.monsters.mazeChanged(this.shiftUnion);
    this.flowDirty = true;
    this.lastPlayerCell = -1;
    this.audio.grind(SHIFT.riseEnd);
    try {
      localStorage.setItem(SEEN_SHIFT_KEY, '1');
    } catch {
      /* no storage */
    }
  }

  /** Is the player's center on a sigil (with 0.3 m grace at the edges, §5.2)? */
  private onSigil(x: number, z: number): boolean {
    const m = this.floor.maze;
    for (const [ox, oz] of [
      [0, 0],
      [0.3, 0.3],
      [-0.3, 0.3],
      [0.3, -0.3],
      [-0.3, -0.3],
    ]) {
      const cx = Math.floor((x + ox) / CELL);
      const cy = Math.floor((z + oz) / CELL);
      if (inBounds(m, cx, cy) && m.flags[cy * m.w + cx] & FLAG_SIGIL) return true;
    }
    return false;
  }

  private shiftDamage(): void {
    const p = this.player;
    // the exit window ends now; anyone already on the stairs goes down (§5.5)
    if (this.exit) {
      if (Math.hypot(p.x - this.exit.x, p.z - this.exit.z) < 1.8 && p.alive) {
        this.descend();
        return;
      }
      this.exit.dispose();
      this.exit = null;
    }
    if (!this.onSigil(p.x, p.z) && p.alive) {
      this.ui.toast('Crushed by the moving walls!');
      this.hurtPlayer(SHIFT.playerDamage, null, true);
    }
    const killed = this.monsters.crush(this.floor.maze);
    if (killed) this.ui.toast(killed === 1 ? 'A skeleton was crushed' : `${killed} skeletons were crushed`);
  }

  private endShift(): void {
    const to = this.shiftTo!;
    this.floor.maze = to;
    this.shiftIndex++;
    this.view!.endShift(to);
    this.mask.setMaze(to);
    this.shiftUnion = this.shiftTo = null;
    this.shiftPhase = 'calm';
    this.shiftTimer = this.spec.shiftSeconds;
    this.resetShiftFlags();
    this.audio.setRumble(0);
    this.minimap!.wipe();
    this.monsters.mazeChanged(to);
    this.flowDirty = true;
    this.lastPlayerCell = -1;
    this.updateFlow();

    // shift-spawn: Bone Knights step out of the walls (§11.4)
    const knights = this.floorNo <= 2 ? 1 : this.floorNo <= 4 ? 2 : 3;
    for (let i = 0; i < knights && this.monsters.aliveCount < this.spec.mobCap + 2; i++) {
      const cell = this.pickSpawnCell(this.playerDist, 4);
      if (cell >= 0) this.monsters.spawn('knight', cell, to, { rise: true });
    }
    // the labyrinth gives: a few new items (§9.7)
    if (this.items.list.length < this.spec.items + 6) {
      const taken = this.items.occupiedCells(to.w);
      for (const it of scatterItems(to, this.rng, 4 + this.rng.int(3), taken)) this.items.addAtCell(it.kind, it.cell, to);
    }
    if (this.runesPlaced >= 3) this.openExit();
    else this.ui.hud.showBanner('THE LABYRINTH HAS SHIFTED', 'Your map is gone. New paths, new dangers.', 3);
  }

  private openExit(): void {
    const m = this.floor.maze;
    const here = this.player.cellY * m.w + this.player.cellX;
    const altarCell = this.floor.altar.y * m.w + this.floor.altar.x;
    const cands = this.floor.sigils.filter((s) => s !== here && s !== altarCell && this.playerDist[s] >= 0);
    if (!cands.length) return;
    const max = Math.max(...cands.map((s) => this.playerDist[s]));
    const far = cands.filter((s) => this.playerDist[s] >= max * 0.6);
    const cell = this.rng.pick(far);
    this.exit = new ExitStair(cell, m.w, this.preset, this.mask);
    this.scene.add(this.exit.group);
    this.audio.rune();
    this.ui.hud.showBanner('THE WAY DOWN IS OPEN', 'Follow the green light to the stairway before the next Shift', 4);
    this.updateObjective();
  }

  // ---------- spawning ----------

  private updateSpawning(dt: number): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = 25 + this.rng.next() * 15;
    if (this.monsters.aliveCount >= this.spec.mobCap || this.shiftPhase === 'moving') return;
    const cell = this.pickSpawnCell(this.playerDist, 6);
    if (cell < 0) return;
    const stalker = (this.shiftIndex > 0 || this.floorNo > 1) && this.rng.next() < 0.3;
    this.monsters.spawn(stalker ? 'stalker' : 'crawler', cell, this.floor.maze, { rise: true });
  }

  // ---------- combat ----------

  attack(): void {
    if (this.state !== 'play' || !this.player.alive || this.attackCooldown > 0) return;
    const kind = this.inv.weapon;
    const w = WEAPONS[kind];
    const avail = this.player.spendStamina(w.stamina);
    const weak = avail < 1;
    const dur = (1 / w.rate) * (weak ? 1.5 : 1);
    this.swing = { t: 0, hitAt: (kind === 'fists' ? 0.1 : 0.2) * (weak ? 1.4 : 1), dur, done: false, weak, kind };
    this.attackCooldown = dur;
    this.audio.swing(kind === 'sword' || kind === 'bat');
    this.avatar.attack(kind, dur);
    this.vm.attack(dur);
    if (weak) this.ui.toast('Too tired: weak swing');
    // aim assist (§10): turn up to 15° toward the nearest monster in front
    const p = this.player;
    let best: Monster | null = null;
    let bestD = w.reach + 1.2;
    for (const m of this.monsters.list) {
      if (!m.alive) continue;
      const d = Math.hypot(m.x - p.x, m.z - p.z);
      if (d < bestD && Math.abs(angleTo(p, m.x, m.z)) < ((w.arc * 0.65) * Math.PI) / 180) {
        bestD = d;
        best = m;
      }
    }
    if (best) {
      const a = angleTo(p, best.x, best.z);
      p.yaw += Math.max(-0.26, Math.min(0.26, a));
    }
    this.makeNoise(PLAYER.noiseMelee);
  }

  private updateCombat(dt: number): void {
    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    if (this.attackHeld && this.attackCooldown <= 0) this.attack();
    const s = this.swing;
    if (!s) return;
    s.t += dt;
    if (!s.done && s.t >= s.hitAt) {
      s.done = true;
      this.meleeHit(s.kind, s.weak);
    }
    if (s.t >= s.dur) this.swing = null;
  }

  private meleeHit(kind: WeaponKind, weak: boolean): void {
    const p = this.player;
    const w = WEAPONS[kind];
    const half = ((w.arc / 2) * Math.PI) / 180;
    const targets = this.monsters.list
      .filter((m) => m.alive)
      .map((m) => ({ m, d: Math.hypot(m.x - p.x, m.z - p.z) }))
      .filter(({ m, d }) => d <= w.reach + m.def.radius && (d < 0.8 || Math.abs(angleTo(p, m.x, m.z)) <= half))
      .filter(({ m, d }) => raycastWalls(this.maze, p.x, p.z, (m.x - p.x) / d, (m.z - p.z) / d, d) >= d - 0.3)
      .sort((a, b) => a.d - b.d)
      .slice(0, w.maxTargets);
    if (!targets.length) return;
    let killed = false;
    for (const { m } of targets) {
      const dmg = w.damage * (weak ? 0.5 : 1);
      killed = this.monsters.damage(m, dmg, w.type, p.x, p.z, w.knockback) || killed;
      if (w.burn && m.alive) this.monsters.ignite(m, w.burn.dps, w.burn.seconds);
      const color = kind === 'firestick' ? 0xff7a2a : 0xd8d0c0;
      this.particles.emit(m.x, 1.2 * m.def.scale, m.z, 10, color, { speed: 2.5, life: 0.5 });
      this.audio.hit(this.pan(m.x, m.z), kind === 'bat' || kind === 'sword');
    }
    this.hitStop = 0.05;
    this.shake = Math.max(this.shake, 0.25);
    vibrate(30);
    if (this.inv.wear()) {
      this.ui.toast(`Your ${w.name} broke!`);
      this.audio.hit(0, true);
    }
    if (killed) vibrate(60);
  }

  private monsterHitsPlayer(m: Monster, dmg: number): void {
    this.hurtPlayer(dmg, m);
  }

  private hurtPlayer(amount: number, from: Monster | { x: number; z: number } | null, crush = false): void {
    const p = this.player;
    if (!p.alive || this.state !== 'play') return;
    if (p.invulnerable > 0 && !crush) return;
    p.health -= amount;
    this.ui.hud.damage(amount);
    this.audio.hurt();
    this.shake = Math.max(this.shake, 0.5 + amount / 40);
    vibrate(crush ? [120, 60, 220] : 70);
    if (from) {
      const dx = p.x - from.x;
      const dz = p.z - from.z;
      const d = Math.hypot(dx, dz) || 1;
      p.knock((dx / d) * 4, (dz / d) * 4);
    }
    if (p.health > 0) {
      this.avatar.oneShot('hit', 0.35);
      return;
    }
    if (this.secondWind) {
      // Second Wind (§8.3): once per floor you get back up
      this.secondWind = false;
      p.health = 35;
      p.invulnerable = 3;
      p.stamina = Math.max(p.stamina, 50);
      p.exhausted = false;
      this.ui.hud.showBanner('SECOND WIND', 'You get back up. Next time there is no mercy.', 3);
      for (const m of this.monsters.list) {
        const d = Math.hypot(m.x - p.x, m.z - p.z);
        if (m.alive && d < 5) this.monsters.damage(m, 0, 'blunt', p.x, p.z, 3);
      }
      return;
    }
    p.health = 0;
    this.state = 'dead';
    this.avatar.die();
    this.audio.setRumble(0);
    window.setTimeout(() => this.ui.onDeath(this.floorNo), 1600);
  }

  private monsterDied(m: Monster): void {
    // sometimes they drop something useful
    if (this.rng.next() < 0.22) {
      const kinds: ItemKind[] = ['medkit', 'herbs', 'grenade', 'torch'];
      this.items.add(this.rng.pick(kinds), m.x, m.z);
    }
  }

  private pan(x: number, z: number): number {
    return Math.max(-1, Math.min(1, angleTo(this.player, x, z) / -1.2));
  }

  private monsterSound(kind: 'growl' | 'rattle' | 'swing' | 'collapse', m: Monster): void {
    const d = Math.hypot(m.x - this.player.x, m.z - this.player.z);
    const steps = this.playerDist[m.cellY * this.floor.maze.w + m.cellX];
    // sound travels along corridors: use the path distance when it is longer
    const far = Math.max(d, steps >= 0 ? steps * CELL * 0.8 : d * 2);
    const vol = Math.max(0, 1 - far / 30);
    const pan = this.pan(m.x, m.z);
    if (kind === 'growl') this.audio.growl(pan, vol * (m.kind === 'knight' ? 1.3 : 1));
    else if (kind === 'rattle') this.audio.rattle(pan, vol * 0.7, 2);
    else if (kind === 'swing') this.audio.swing(m.kind === 'knight');
    else {
      this.audio.rattle(pan, vol, 8);
      this.particles.emit(m.x, 0.8, m.z, 14, 0xc8c0b0, { speed: 2, life: 0.7 });
    }
  }

  // ---------- grenades ----------

  private throwGrenade(): void {
    const p = this.player;
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const mesh = this.art.mesh('grenade');
    const g: Grenade = {
      x: p.x + dir.x * 0.6,
      y: 1.5,
      z: p.z + dir.z * 0.6,
      vx: dir.x * GRENADE.throwSpeed + p.vx * 0.5,
      vy: dir.y * GRENADE.throwSpeed + 3.5,
      vz: dir.z * GRENADE.throwSpeed + p.vz * 0.5,
      fuse: GRENADE.fuse,
      mesh,
    };
    this.scene.add(mesh);
    this.grenades.push(g);
    this.avatar.oneShot('throw', 0.5);
    this.audio.swing(false);
  }

  private updateGrenades(dt: number): void {
    for (const g of this.grenades) {
      g.fuse -= dt;
      g.vy -= 16 * dt;
      const steps = 3;
      for (let i = 0; i < steps; i++) {
        const sdt = dt / steps;
        g.x += g.vx * sdt;
        g.y += g.vy * sdt;
        g.z += g.vz * sdt;
        const pos = { x: g.x, z: g.z };
        if (resolveCircle(this.maze, pos, 0.12)) {
          // bounce off the wall we were pushed out of
          const nx = pos.x - g.x;
          const nz = pos.z - g.z;
          const nl = Math.hypot(nx, nz) || 1;
          const vn = (g.vx * nx + g.vz * nz) / nl;
          if (vn < 0) {
            g.vx -= (1.6 * vn * nx) / nl;
            g.vz -= (1.6 * vn * nz) / nl;
          }
          g.x = pos.x;
          g.z = pos.z;
        }
        if (g.y < 0.1) {
          g.y = 0.1;
          g.vy = Math.abs(g.vy) * 0.35;
          g.vx *= 0.7;
          g.vz *= 0.7;
        }
        if (g.y > WALL_H - 0.2) {
          g.y = WALL_H - 0.2;
          g.vy = -Math.abs(g.vy) * 0.4;
        }
      }
      g.mesh.position.set(g.x, g.y, g.z);
      g.mesh.rotation.x += dt * 8;
      if (g.fuse <= 0) this.explode(g);
    }
    this.grenades = this.grenades.filter((g) => g.fuse > 0);
  }

  private explode(g: Grenade): void {
    g.mesh.removeFromParent();
    this.art.release(g.mesh);
    this.audio.boom();
    this.flash = 1;
    const p = this.player;
    const dp = Math.hypot(p.x - g.x, p.z - g.z);
    this.shake = Math.max(this.shake, Math.max(0.4, 1.6 - dp / 10));
    vibrate(200);
    this.particles.emit(g.x, g.y + 0.3, g.z, 40, 0xff8a2a, { speed: 6, life: 0.8, gravity: 4 });
    this.particles.emit(g.x, g.y + 0.3, g.z, 20, 0x7a6a5a, { speed: 3, life: 1.4, gravity: 1 });
    const hits = (x: number, z: number) => {
      const d = Math.hypot(x - g.x, z - g.z);
      if (d > GRENADE.radius) return 0;
      if (d > 0.2 && raycastWalls(this.maze, g.x, g.z, (x - g.x) / d, (z - g.z) / d, d) < d - 0.3) return 0;
      return GRENADE.damage + (GRENADE.minDamage - GRENADE.damage) * (d / GRENADE.radius);
    };
    for (const m of this.monsters.list) {
      const dmg = hits(m.x, m.z);
      if (dmg > 0 && m.alive) this.monsters.damage(m, dmg, 'explosive', g.x, g.z, 2.5);
    }
    const self = hits(p.x, p.z);
    if (self > 0) this.hurtPlayer(self * 0.5, { x: g.x, z: g.z });
    // blow a hole in nearby walls until the next Shift (§9.3), not while walls are moving
    if (this.shiftPhase === 'calm') this.breachWalls(g.x, g.z);
    // everyone hears it
    const m = this.floor.maze;
    const cell = Math.floor(g.z / CELL) * m.w + Math.floor(g.x / CELL);
    const field = bfs(this.maze, [cell]);
    this.monsters.hear(field, PLAYER.noiseGrenade, cell, this.maze);
  }

  private breachWalls(x: number, z: number): void {
    const m = this.floor.maze;
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(z / CELL);
    let any = false;
    for (let yy = cy - 1; yy <= cy + 1; yy++) {
      for (let xx = cx - 1; xx <= cx + 1; xx++) {
        if (!inBounds(m, xx, yy)) continue;
        for (const d of [1, 2] as Dir[]) {
          if (!hasWall(m, xx, yy, d) || isLocked(m, this.floor.locks, xx, yy, d)) continue;
          if (!inBounds(m, xx + DX[d], yy + DY[d])) continue;
          // distance from the blast to the wall's middle
          const wx = d === 1 ? (xx + 1) * CELL : (xx + 0.5) * CELL;
          const wz = d === 1 ? (yy + 0.5) * CELL : (yy + 1) * CELL;
          if (Math.hypot(wx - x, wz - z) > GRENADE.breachRadius + 0.6) continue;
          setWall(m, xx, yy, d, false);
          this.view!.breach(m, xx, yy, d);
          this.particles.emit(wx, 1.5, wz, 24, 0x8a7a68, { speed: 3, life: 1.2, gravity: 8, spread: 1.5 });
          any = true;
        }
      }
    }
    if (any) {
      this.mask.setMaze(m);
      this.monsters.mazeChanged(m);
      this.flowDirty = true;
      this.lastPlayerCell = -1;
      this.minimap!.refresh();
      this.ui.toast('The blast broke through a wall!');
    }
  }

  // ---------- items, altar, exit ----------

  private updateInteraction(): void {
    const p = this.player;
    this.interaction = null;
    let label: string | null = null;

    if (this.exit && Math.hypot(p.x - this.exit.x, p.z - this.exit.z) < 1.8) {
      label = 'Descend ▼';
      this.interaction = () => this.descend();
    } else if (this.altar && Math.hypot(p.x - this.altar.x, p.z - this.altar.z) < 2.7 && this.inv.runes > 0) {
      label = `Place rune${this.inv.runes > 1 ? 's' : ''} ◆`;
      this.interaction = () => this.placeRunes();
    } else {
      const it = this.items.nearest(p.x, p.z, 1.5);
      if (it) {
        const def = ITEMS[it.kind];
        if (def.slot === 'fuel') {
          if (this.inv.torch < TORCH_BURN * 0.9) this.pickUp(it);
          else label = null;
        } else if (def.slot === 'weapon') {
          if (this.inv.weapon === 'fists') this.pickUp(it);
          else {
            label = `Swap: ${def.name}`;
            this.interaction = () => this.pickUp(it);
          }
        } else if (this.inv.hasRoom(it.kind)) this.pickUp(it);
        else {
          label = 'Backpack full';
          this.interaction = () => this.ui.toast('Backpack full: hold a slot to drop something');
        }
      }
    }
    this.ui.hud.action(label);
  }

  /** The Interact button or E key. */
  interact(): void {
    this.interaction?.();
  }

  private pickUp(it: WorldItem): void {
    const def = ITEMS[it.kind];
    const p = this.player;
    if (def.slot === 'fuel') {
      this.inv.torch = TORCH_BURN;
      this.ui.toast('Torch relit');
    } else if (def.slot === 'weapon') {
      const old = this.inv.equip(it.kind as WeaponKind, it.durability ?? WEAPONS[it.kind as WeaponKind].durability);
      if (old) this.items.add(old.kind as ItemKind, p.x + Math.sin(p.yaw) * 0.6, p.z + Math.cos(p.yaw) * 0.6, { durability: old.durability });
      this.ui.toast(`${def.name} equipped`);
      this.ui.hud.flashSlot(-1);
    } else {
      if (!this.inv.addToPack(it.kind, it.count)) return;
      this.ui.hud.flashSlot(this.inv.pack.findIndex((s) => s?.kind === it.kind));
      if (it.kind === 'rune') {
        this.audio.rune();
        const total = this.inv.runes + this.runesPlaced;
        this.ui.hud.showBanner('RUNE STONE', `${total} of 3 found — bring ${total > 1 ? 'them' : 'it'} to the altar in the middle`, 3);
      } else this.ui.toast(`${def.name} picked up`);
    }
    if (it.kind !== 'rune') this.audio.pickup();
    this.avatar.oneShot('pickup', 0.45);
    this.items.remove(it);
    this.updateObjective();
  }

  private placeRunes(): void {
    const n = this.inv.takeRunes();
    if (!n) return;
    this.runesPlaced = Math.min(3, this.runesPlaced + n);
    this.altar!.place(n);
    this.audio.rune();
    this.avatar.oneShot('interact', 0.6);
    this.particles.emit(this.altar!.x, 1.4, this.altar!.z, 30, 0x6f9dff, { speed: 2, life: 1.2, gravity: -1 });
    if (this.runesPlaced >= 3) {
      this.ui.hud.showBanner('THE ALTAR AWAKENS', 'The next Shift will open the way down', 4);
      vibrate([100, 60, 100, 60, 200]);
      // don't make the player wait long for that Shift
      if (this.shiftPhase === 'calm' && this.shiftTimer > RUNES_DONE_SHIFT_SECONDS) {
        this.shiftTimer = RUNES_DONE_SHIFT_SECONDS;
        this.resetShiftFlags();
      }
    } else this.ui.hud.showBanner(`${this.runesPlaced} OF 3 RUNES PLACED`, 'Find the rest in the dead ends of the labyrinth', 3);
    this.updateObjective();
  }

  /** Tap a backpack slot: use it. */
  useSlot(index: number): void {
    if (this.state !== 'play') return;
    const s = this.inv.pack[index];
    if (!s) return;
    const p = this.player;
    switch (s.kind) {
      case 'medkit':
      case 'herbs': {
        if (p.health >= p.maxHealth) {
          this.ui.toast('Already at full health');
          return;
        }
        this.inv.takeOne(index);
        this.healPool += s.kind === 'medkit' ? MEDKIT_HEAL : HERBS_HEAL;
        this.avatar.oneShot('use', 0.6);
        this.audio.pickup();
        break;
      }
      case 'grenade':
        this.inv.takeOne(index);
        this.throwGrenade();
        break;
      case 'rune':
        this.ui.toast('Bring Rune Stones to the altar in the middle of the floor');
        break;
      default:
        break;
    }
  }

  /** Hold a backpack slot: drop it. */
  dropSlot(index: number): void {
    if (this.state !== 'play') return;
    const s = this.inv.pack[index];
    if (!s) return;
    const p = this.player;
    this.inv.pack[index] = null;
    this.items.add(s.kind, p.x - Math.sin(p.yaw) * 0.9, p.z - Math.cos(p.yaw) * 0.9, { count: s.count });
    this.ui.toast(`Dropped ${ITEMS[s.kind].name}`);
  }

  private descend(): void {
    if (this.state !== 'play') return;
    this.state = 'transition';
    this.audio.descend();
    this.audio.setRumble(0);
    this.ui.setFade(true);
    this.ui.hud.action(null);
    window.setTimeout(() => {
      const next = this.floorNo + 1;
      this.player.heal(30);
      this.startFloor(next);
      this.state = 'play';
      this.ui.setFade(false);
      this.ui.hud.showBanner(`FLOOR ${next}`, 'The catacombs go deeper. More dead, fewer paths.', 4);
    }, 1200);
  }

  /** Try the same floor again with a new layout and the inventory you entered it with. */
  retry(): void {
    if (this.checkpoint) this.inv.load(this.checkpoint);
    this.player.health = this.player.maxHealth;
    this.player.stamina = 100;
    this.startFloor(this.floorNo);
    this.state = 'play';
  }

  private updateSurvival(dt: number): void {
    const p = this.player;
    // healing items work over a couple of seconds
    if (this.healPool > 0) {
      const h = Math.min(this.healPool, dt * 30);
      this.healPool -= h;
      p.heal(h);
    }
    // sigils heal slowly, up to half health (§5.2)
    if (this.onSigil(p.x, p.z)) p.heal(SHIFT.sigilHealPerSecond * dt, p.maxHealth * SHIFT.sigilHealCap);
    // the torch burns down (§9.4)
    if (this.inv.torch > 0) {
      const before = this.inv.torch;
      this.inv.torch = Math.max(0, this.inv.torch - dt);
      if (before > 30 && this.inv.torch <= 30) this.ui.toast('Your torch is burning low…');
      if (this.inv.torch === 0) this.ui.toast('Your torch went out! Find another one.');
    }
    this.audio.breathing = p.exhausted ? 2 : p.tired ? 1 : 0;
    this.audio.danger = p.health < 35 ? 1 - p.health / 35 : 0;
  }

  private onFootstep(sprint: boolean): void {
    this.audio.footstep(sprint);
    if (this.state !== 'play') return;
    this.makeNoise(sprint ? PLAYER.noiseSprint : PLAYER.noiseWalk);
  }

  private makeNoise(radius: number): void {
    const m = this.maze;
    const r = radius + (this.inv.runes > 0 ? 2 : 0);
    this.monsters.hear(this.playerDist, r, this.player.cellY * m.w + this.player.cellX, m);
  }

  private onKey(code: string): void {
    if (code === 'Space' || code === 'KeyF') this.attack();
    else if (code === 'KeyE') this.interact();
    else if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3') this.useSlot(Number(code.slice(-1)) - 1);
  }

  private updateObjective(): void {
    let text: string;
    const have = this.inv.runes;
    if (this.exit) text = '▼ Reach the stairway (green light)';
    else if (this.runesPlaced >= 3) text = 'Altar awake · the next Shift opens the way down';
    else if (have > 0) text = `◆ ${this.runesPlaced + have}/3 · Bring runes to the altar (gold on map)`;
    else text = `◆ ${this.runesPlaced}/3 · Find the Rune Stones (look in dead ends)`;
    this.ui.hud.setObjective(`Floor ${this.floorNo} · ${text}`);
  }

  private updateHud(dt: number): void {
    const hud = this.ui.hud;
    const p = this.player;
    hud.vitals(p.health, p.maxHealth, p.stamina, p.tired, p.exhausted, this.inv.torch);
    const phase = this.shiftPhase === 'moving' ? 'moving' : this.shiftTimer <= SHIFT.bellAt ? 'warn' : 'calm';
    hud.shiftTimer(this.shiftTimer, phase, this.shiftTimer <= SHIFT.fastAt);
    hud.inventory(this.inv);
    hud.attackReady(this.attackCooldown <= 0);
    hud.update(dt);
  }

  // ---------- lights ----------

  private updateLights(dt: number): void {
    const mask = this.mask;
    const view = this.view!;
    const maze = this.maze;
    const p = this.player;

    // slot 0: the player's torch, dimmer when low on fuel, embers when out
    const anchor = this.rig.blend > 0.5 ? this.tppTorch.flameAnchor : this.vmTorch.flameAnchor;
    anchor.getWorldPosition(this.tmpV);
    if (this.rig.blend > 0.5) {
      // in third person, lift the light above and behind the shoulder: it still lights the way
      // ahead, and also the hero's back that the camera sees (in front, the hero is a silhouette)
      this.tmpV.x += Math.sin(p.yaw) * 0.45;
      this.tmpV.z += Math.cos(p.yaw) * 0.45;
      this.tmpV.y += 0.5;
    }
    const torch = this.lights[0];
    torch.position.copy(this.tmpV);
    const fuel = this.inv.torch;
    const strength = fuel <= 0 ? 0.12 : fuel < 60 ? 0.55 + 0.45 * (fuel / 60) : 1;
    const flicker = 0.88 + Math.sin(this.time * 9.3) * 0.06 + Math.sin(this.time * 23.1) * 0.04 + (Math.random() - 0.5) * 0.04;
    torch.intensity = 6.5 * flicker * strength;
    torch.distance = TORCH_RADIUS * (0.5 + 0.5 * strength);
    mask.setLight(0, torch.position.x, torch.position.z, TORCH_RADIUS, true);

    // other slots: nearest wall sconces by path distance, re-picked when the player changes cell
    const cell = p.cellY * maze.w + p.cellX;
    if (cell !== this.lastPlayerCell && this.lights.length > 1) {
      this.lastPlayerCell = cell;
      bfs(maze, [cell], 7, this.sconceDist);
      const wanted = view.sconces
        .map((s, i) => ({ i, d: this.sconceDist[s.cell] }))
        .filter((s) => s.d >= 0)
        .sort((a, b) => a.d - b.d)
        .slice(0, this.lights.length - 1)
        .map((s) => s.i);
      for (let slot = 1; slot < this.lights.length; slot++) {
        if (this.slotSconce[slot] !== -1 && !wanted.includes(this.slotSconce[slot])) this.slotSconce[slot] = -1;
      }
      for (const sc of wanted) {
        if (this.slotSconce.includes(sc)) continue;
        const free = this.slotSconce.findIndex((v, slot) => slot > 0 && v === -1);
        if (free > 0) {
          this.slotSconce[free] = sc;
          const f = view.sconces[sc].flame;
          this.lights[free].position.copy(f);
          this.lights[free].intensity = 0;
        }
      }
      for (let slot = 1; slot < this.lights.length; slot++) {
        this.lightTarget[slot] = this.slotSconce[slot] === -1 ? 0 : 5;
        const sc = this.slotSconce[slot];
        if (sc === -1) mask.setLight(slot, 0, 0, 0, false);
        else mask.setLight(slot, view.sconces[sc].flame.x, view.sconces[sc].flame.z, SCONCE_RADIUS, true, true);
      }
    }
    for (let slot = 1; slot < this.lights.length; slot++) {
      const l = this.lights[slot];
      const target = this.lightTarget[slot] * (0.9 + Math.sin(this.time * 11 + slot * 2.3) * 0.07);
      l.intensity += (target - l.intensity) * Math.min(1, dt * 4);
    }
  }

  private trackPerformance(elapsed: number, dt: number, cap: number): void {
    this.statFrames++;
    this.statTime += dt;
    this.statMs += elapsed;
    if (this.adaptive.update(elapsed, 1000 / cap, dt)) this.needsResize = true;

    if (settings.quality === 'auto' && this.adaptive.starvedFor >= 4) {
      const lower = lowerPreset(this.preset.name);
      this.adaptive.starvedFor = 0;
      if (lower) {
        settings.autoQuality = lower;
        saveSettings();
        this.applyPreset(lower);
        this.ui.toast(`Graphics set to ${lower.toUpperCase()} for smooth play`);
      }
    }

    if (this.statTime >= 0.5) {
      if (settings.showStats) {
        const info = this.renderer.info.render;
        const size = this.renderer.getDrawingBufferSize(this.tmpV2);
        this.ui.stats.textContent =
          `${Math.round(this.statFrames / this.statTime)} fps · ${(this.statMs / this.statFrames).toFixed(1)} ms\n` +
          `${info.calls} calls · ${(info.triangles / 1000).toFixed(1)}k tris\n` +
          `${this.preset.name.toUpperCase()} · cap ${cap} · ${size.x}×${size.y}\n${this.gpuName}`;
      }
      this.statFrames = this.statTime = this.statMs = 0;
    }
  }

  /** Debug/test hooks. */
  get playerCell(): [number, number] {
    return [Math.floor(this.player.x / CELL), Math.floor(this.player.z / CELL)];
  }

  get debug() {
    return {
      monsters: this.monsters?.list.length ?? 0,
      alive: this.monsters?.aliveCount ?? 0,
      items: this.items?.list.length ?? 0,
      sigils: this.floor?.sigils.length ?? 0,
      shiftTimer: this.shiftTimer,
      shiftPhase: this.shiftPhase,
      runesPlaced: this.runesPlaced,
      exit: !!this.exit,
      openings: this.floor ? openings(this.floor.maze, this.player.cellX, this.player.cellY) : 0,
    };
  }

  /** Test hook: jump the Shift timer. */
  setShiftTimer(s: number): void {
    this.shiftTimer = s;
    if (s > SHIFT.rumbleAt) this.resetShiftFlags();
  }
}

/** Signed angle from the player's facing to a point (radians, left positive). */
function angleTo(p: { x: number; z: number; yaw: number }, x: number, z: number): number {
  const a = Math.atan2(-(x - p.x), -(z - p.z));
  let d = a - p.yaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function createGlow(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
