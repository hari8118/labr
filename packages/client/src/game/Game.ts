import * as THREE from 'three';
import {
  armorDamage,
  bfs,
  CELL,
  CHEST,
  COMPASS,
  crushDamage,
  DIFFICULTY,
  DROP_LOOT,
  FLARE,
  KITS,
  LORE,
  MAP_SCROLL,
  nearCells,
  PHOENIX,
  placeChests,
  placeLore,
  placeTraps,
  rollItem,
  trapCount,
  VISION,
  JUMP,
  RARE_DROP,
  rareDropChance,
  WARDEN,
  type DamageType,
  type Difficulty,
  type ItemTier,
  type KitName,
  DIRS,
  DX,
  DY,
  ELITE_LOOT,
  FIRE_STICK,
  FIRST_SHIFT_SECONDS,
  FLAG_SIGIL,
  FLAG_ROOM,
  FLAG_VAULT,
  floorSpec,
  generateFloor,
  GRENADE,
  grenadeDamage,
  hasWall,
  HEALS,
  HEAVY_ATTACK,
  inBounds,
  isLocked,
  ITEMS,
  meleeDamage,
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
  SECOND_WIND,
  setWall,
  SHIFT,
  staminaRegenFactor,
  swingKnockback,
  swingStamina,
  THROW,
  TORCH_BURN,
  unionMaze,
  WALL_H,
  WALL_T,
  WEAPONS,
  type Dir,
  type Floor,
  type FloorSpec,
  type ItemKind,
  type Maze,
  type MonsterKind,
  MONSTERS,
  gainXp,
  xpToNext,
  heroStats,
  killXp,
  killShards,
  addShards,
  KILL_SHARDS,
  newHero,
  migrateHero,
  raiseSkill,
  resetSkills,
  XP,
  type HeroState,
  type SkillId,
  pickMob,
  worldOf,
  type WorldDef,
  type WeaponKind,
} from '@ld/shared';
import { PRESETS, PRESET_ORDER, lowerPreset, raisePreset, type Preset } from '../render/presets';
import { PostFX } from '../render/PostFX';
import { fireTime } from '../render/fire';
import { createWorldTextures, disposeTextures, type WorldTextures } from '../render/textures';
import { LightMask } from '../render/lightMask';
import { AdaptiveResolution } from '../render/adaptiveRes';
import { Particles } from '../render/Particles';
import { Motes } from '../render/Motes';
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
import { Monsters, type HitInfo, type Monster, type MonsterSound } from './Monsters';
import { WorldItems, type WorldItem } from './WorldItems';
import { Inventory, type InventoryState } from './Inventory';
import { ViewModel } from './ViewModel';
import { Traps, type Trap, type TrapActor } from './Traps';
import { Chests, type Chest } from './Chests';
import { ChalkMarks } from './Marks';
import { Meta, type RunStats } from './Meta';
import type { Coop } from './Coop';
import type { Msg } from '../net/Net';

export interface GameUi {
  stats: HTMLElement;
  minimap: HTMLCanvasElement;
  cameraButton: HTMLElement;
  hud: Hud;
  toast(msg: string): void;
  /** You fell. `retries` = tries left (-1 unlimited, 0 = the run is over). */
  onDeath(info: { floor: number; retries: number; stats: RunStats; difficulty: Difficulty }): void;
  /** A floor is done: show the Rest Chamber before floor `next`. */
  onRest(next: number): void;
  /** Floor 6 cleared: the story is over. */
  onVictory(stats: RunStats): void;
  setFade(on: boolean): void;
  /** Co-op: the host started the run, moved everyone to a new floor, the whole team fell, or the game ended. */
  coopEvent?(e: 'start' | 'floor' | 'wipe' | 'end'): void;
}

type ShiftPhase = 'calm' | 'moving';

export type ThrowKind = 'grenade' | 'firestick' | 'flare';

/** Something in flight: a grenade (bounces, explodes when the fuse runs out) or a fire stick (lands and burns). */
interface Thrown {
  kind: ThrowKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Grenade: fuse left. Fire stick: time in the air. */
  fuse: number;
  /** Unsimulated time (physics runs in fixed steps, the same as the aim preview). */
  acc: number;
  landed: boolean;
  mesh: THREE.Object3D | null;
}

/**
 * Something burning on the floor: a thrown fire stick (5 s, sets monsters alight, §9.2) or a flare
 * (30 s of red light, §9.3). The newest one borrows a light slot from the wall sconces.
 */
interface FirePool {
  kind: 'fire' | 'flare';
  x: number;
  z: number;
  t: number;
  emit: number;
  light: number;
  glow: THREE.Sprite;
  mesh: THREE.Object3D | null;
}

const TORCH_RADIUS = 13;
const SCONCE_RADIUS = 11;
/**
 * Light falloff (v0.5): gentler than physical (2) so a flame lights the corridor in front of
 * you instead of a hot spot at your hand and black beyond it.
 */
const LIGHT_DECAY = 1.35;
const FOG_COLOR = 0x040507;
const SEEN_SHIFT_KEY = 'ld.seenShift';
/** Physics step for thrown things: the aim preview uses the same one, so the arc is exact. */
const THROW_STEP = 1 / 60;
const ARC_POINTS = 64;
const FIRE_POOL_COLOR = 0xff7a2a;
const FLARE_COLOR = 0xff3a2a;
const NV_FOG = new THREE.Color(0x03140a);
const DARK_FOG = new THREE.Color(FOG_COLOR);
const HEMI_SKY = new THREE.Color(0x4c5564);
const HEMI_NV = new THREE.Color(0x8aff9a);
const WHITE = new THREE.Color(0xffffff);
const TIPS_KEY = 'ld.tips';
/** Co-op: seconds a downed player waits for a teammate (§12). */
const COOP_DOWNED = 30;
const TIER_UP: Record<ItemTier, ItemTier> = { common: 'uncommon', uncommon: 'rare', rare: 'rare' };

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
  /** Melee damage multiplier from your level (§8.4). */
  dmgBonus = 1;
  /** Your level, experience and perks (§8.4). */
  hero: HeroState = newHero();
  private heroK = heroStats(this.hero);
  /** Abilities (v0.4): Stone Skin time left and cooldowns, in seconds. */
  stoneT = 0;
  stoneCd = 0;
  dashCd = 0;
  /** Seconds since you were last hurt (Vitality regeneration waits for a quiet moment). */
  private sinceHurt = 99;
  /** Melee combo: hits in a row, and time left to land the next one. */
  private combo = 0;
  private comboT = 0;
  private tmpProj = new THREE.Vector3();
  /** "?" (heard something) and "!" (spotted you) over monsters' heads. */
  private alerts = new Map<Monster, { s: THREE.Sprite; unaware: boolean; t: number; mark: '' | '?' | '!' }>();
  private alertTex: Record<'?' | '!', THREE.Texture> | null = null;
  spec!: FloorSpec;
  /** 'title' (attract mode), 'play', 'pause', 'dead', 'transition'. */
  state: 'title' | 'play' | 'pause' | 'dead' | 'transition' = 'title';
  loaded = false;

  private mask = new LightMask();
  private models: Models;
  private art!: ItemArt;
  private particles: Particles;
  private view: MazeView | null = null;
  private tex: WorldTextures | null = null;
  /** The world the textures were made for (they are remade when the next floor is another world). */
  private texWorld = '';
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
  /** The cinematic pass (bloom, grade); null until the models are loaded. */
  post: PostFX | null = null;
  /** Seconds of steady full-speed play on auto quality, to step quality up on strong devices. */
  private smoothFor = 0;
  private avgFrame = 16.7;
  private rng = new Rng(randomSeed());
  private time = 0;
  private lastFrame = 0;
  private statFrames = 0;
  private statTime = 0;
  private statMs = 0;
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector2();
  private glowTex: THREE.Texture;
  private hemiK = 1;
  // ---- horror (§15): random scares when things are quiet ----
  private horrorTimer = 50;
  /** The torch gutters (almost goes out) for this many seconds. */
  private gutter = 0;
  private phantom: THREE.Object3D | null = null;
  private phantomT = 0;
  private phantomAt = -1;
  private sconceColor = new THREE.Color(0xffe2cc);
  /** Dust, snow, ash or sparks drifting in the air around you (§6). */
  private motes!: Motes;

  // floor state
  private runesPlaced = 0;
  private checkpoint: InventoryState | null = null;
  private secondWind = true;
  private spawnTimer = 30;
  private playerDist = new Int32Array(1);
  private flowCell = -1;
  private flowDirty = true;
  private thrown: Thrown[] = [];
  private pools: FirePool[] = [];
  /** Healing over time (§9.6): Medkit 60 over 2 s, Herbs 20 over 5 s. */
  private heals: { left: number; rate: number }[] = [];
  /** Second Wind (§8.3): seconds left lying downed, 0 when standing. */
  private downed = 0;
  private downedShown = -1;
  /** 0..1: how far the camera has sunk (downed or dead). */
  private downView = 0;
  /** Sigil campers draw monsters during the warning (§5.4). */
  private campTimer = 0;
  /** First game ever: an arrow points to the nearest sigil during the first warning. */
  private tutorial = false;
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
  private swing: { t: number; hitAt: number; dur: number; done: boolean; weak: boolean; heavy: boolean; kind: WeaponKind } | null = null;
  private attackCooldown = 0;
  /** Attack held down (§14.1: tap = attack, hold 0.6 s = heavy attack) and for how long. */
  private attackDown = false;
  private chargeT = 0;
  /** A tap during a swing waits this long for the swing to end (input buffering). */
  private queued = 0;
  private queuedHeavy = false;
  /** Throw held down: aiming with the arc preview (§9.3). */
  private aiming: ThrowKind | null = null;
  private arc: THREE.Points;
  private arcRing: THREE.Mesh;
  /** The light slot a burning fire pool has borrowed from the wall sconces, or -1. */
  private poolSlot = -1;
  private shake = 0;
  private hitStop = 0;
  private flash = 0;
  private interaction: (() => void) | null = null;

  // run
  readonly meta = new Meta();
  difficulty: Difficulty = 'normal';
  kit: KitName = 'wanderer';
  /** Tries of a floor left (-1 = unlimited). */
  retries = -1;
  stats: RunStats = { kills: 0, shifts: 0, seconds: 0, chests: 0, traps: 0 };
  private floorTime = 0;
  // light and sight
  private visionFar: number = VISION.torch;
  private nv = 0;
  private lightRadius0 = 0;
  // items
  private selectedThrow: 'grenade' | 'flare' | null = null;
  private compassT = 0;
  private guideDist = new Int32Array(1);
  private guideKey = '';
  private traps!: Traps;
  private chests!: Chests;
  private marks = new ChalkMarks();
  private trapHurt = 0;
  private opening: Chest | null = null;
  // the Warden and cracked sigils
  private warden: Monster | null = null;
  private wardenSpawned = false;
  private cracked = new Set<number>();
  private crackedDark = false;
  private tips = new Set<string>();
  // ---- co-op (v0.6) ----
  coop: Coop | null = null;
  /** The seed of this floor: every phone in a co-op game builds the same labyrinth from it. */
  floorSeed = 0;
  private clipList: string[] = [];
  private mateSlot = -1;
  private wipeSent = false;
  private igniteSent = new Map<number, number>();
  private remoteHandlers: Monsters['remote'] = null;
  /** Co-op pings: a beacon where a teammate called out (20 s). */
  private pingMarks: { x: number; z: number; t: number; s: THREE.Sprite }[] = [];
  private mateCells = new Map<string, number>();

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
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = settings.brightness;
    this.scene.background = new THREE.Color(FOG_COLOR);
    this.scene.fog = new THREE.Fog(FOG_COLOR, 1.5, this.preset.viewDistance);
    this.hemi = new THREE.HemisphereLight(0x4c5564, 0x08090b, 0.35);
    this.scene.add(this.hemi, this.lightGroup, this.camera);

    this.rig = new CameraRig(this.camera, settings.camera);
    this.rig.headBob = settings.headBob;
    this.rig.fppFov = settings.fov;

    this.glowTex = createGlow();
    this.motes = new Motes(this.glowTex);
    this.scene.add(this.motes.points);
    this.vmTorch = new HandTorch(this.glowTex, { viewModel: true });
    this.tppTorch = new HandTorch(this.glowTex, { viewModel: false });
    this.particles = new Particles(this.glowTex);
    this.scene.add(this.particles.points);
    this.models = new Models(this.mask);

    // the throw preview: a dotted arc and a ring the size of the blast (§9.3)
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
    this.arc = new THREE.Points(
      arcGeo,
      new THREE.PointsMaterial({ map: this.glowTex, color: 0xffd7a0, size: 0.22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    this.arc.frustumCulled = false;
    this.arcRing = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffa050, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    this.arc.visible = this.arcRing.visible = false;
    this.scene.add(this.arc, this.arcRing);

    this.player.onFootstep = (sprint) => this.onFootstep(sprint);
    this.player.onLand = () => {
      this.audio.footstep(true, false);
      this.makeNoise(PLAYER.noiseWalk);
      this.rig.kick(-0.03);
    };
    try {
      (JSON.parse(localStorage.getItem(TIPS_KEY) ?? '[]') as string[]).forEach((t) => this.tips.add(t));
    } catch {
      /* no storage */
    }
    input.onCameraKey = () => this.toggleCamera();
    input.onKey = (code) => this.onKey(code, true);
    input.onKeyUp = (code) => this.onKey(code, false);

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
    this.post = new PostFX(this.renderer, this.scene, this.vm.scene, this.camera);
    this.post.setPreset(this.preset);
    this.post.setWorld(this.world.id);
    this.post.setExposure(settings.brightness);
    this.ui.hud.shaderFx = this.post.enabled;
    this.vmTorch.setBloom(this.post.enabled);
    this.tppTorch.setBloom(this.post.enabled);
    this.resize();
    this.avatar = new PlayerAvatar(this.models, this.art, this.tppTorch);
    this.scene.add(this.avatar.root);
    this.monsters = new Monsters(this.models, {
      attackPlayer: (m, dmg, info, target) => this.monsterHitsPlayer(m, dmg, info, target),
      sound: (kind, m) => this.monsterSound(kind, m),
      jumpscare: (m) => this.jumpscare(m),
      burst: (x, y, z, n, color) => this.particles.emit(x, y, z, n, color, { speed: 2.2, life: 0.7, gravity: -0.3 }),
      died: (m) => this.monsterDied(m),
      wardenDown: (m, killed) => this.wardenDown(m, killed),
    });
    this.clipList = [...this.models.clips.keys()].sort();
    this.items = new WorldItems(this.art);
    this.traps = new Traps(this.art, this.particles, this.mask);
    this.traps.setPreset(this.preset);
    this.chests = new Chests(this.art);
    this.scene.add(this.monsters.group, this.items.group, this.traps.group, this.chests.group, this.marks.group);
    this.loaded = true;
    this.newGame();
    this.state = 'title';
  }

  // ---------- setup ----------

  applyPreset(name: PresetName, rebuildWorld = true): void {
    this.preset = PRESETS[name];
    const p = this.preset;
    if (this.tex) disposeTextures(this.tex);
    this.tex = createWorldTextures(this.world.id, p.textureSize, p.normalMaps, p.anisotropy);
    this.texWorld = this.world.id;
    (this.scene.fog as THREE.Fog).far = p.viewDistance;
    this.camera.far = p.viewDistance + 8;
    this.camera.updateProjectionMatrix();

    // fixed light pool: the count never changes during play (no shader recompiles, §20.3.3)
    this.lights.forEach((l) => l.removeFromParent());
    this.lights = [];
    for (let i = 0; i < p.lights; i++) {
      const torch = i === 0;
      const l = new THREE.PointLight(torch ? 0xfff0e4 : 0xffe2cc, 0, torch ? TORCH_RADIUS : SCONCE_RADIUS, LIGHT_DECAY);
      this.lightGroup.add(l);
      this.lights.push(l);
    }
    this.lightTarget = new Array(p.lights).fill(0);
    this.slotSconce = new Array(p.lights).fill(-1);
    this.adaptive.reset();
    this.smoothFor = 0;
    this.motes.density = p.motes;
    if (this.post) {
      this.post.setPreset(p);
      this.ui.hud.shaderFx = this.post.enabled;
      this.vmTorch.setBloom(this.post.enabled);
      this.tppTorch.setBloom(this.post.enabled);
    }
    if (this.loaded) this.needsResize = true;
    else this.resize();
    if (this.loaded) {
      this.models.setPreset(p);
      this.art.setPreset(p);
      this.traps.setPreset(p);
      // traps and chests are rebuilt with the new materials
      const trapSpecs = this.traps.list.map((t) => t.spec);
      this.traps.build(trapSpecs, this.floor.maze);
      const chestState = this.chests.list.map((c) => ({ cell: c.cell, opened: c.opened }));
      this.chests.build(chestState.map((c) => c.cell), this.floor.maze);
      this.chests.list.forEach((c, i) => {
        c.opened = chestState[i].opened;
        c.open = c.opened ? 0.99 : 0;
      });
      // items keep their old materials otherwise
      const keep = this.items.list.map((i) => ({ kind: i.kind, x: i.x, z: i.z, count: i.count, durability: i.durability, charge: i.charge, touched: i.touched }));
      this.items.clear();
      keep.forEach((k) => this.items.add(k.kind, k.x, k.z, k));
      const w = this.inv.weapon;
      this.avatar.setWeapon('fists');
      this.avatar.setWeapon(w);
    }
    if (rebuildWorld && this.floor) this.buildWorld();
    if (this.loaded && this.floor) this.warmUp();
  }

  /** A whole new run from floor 1 (or 6 for the stress test), with a difficulty and a starting kit (§17). */
  newGame(difficulty: Difficulty = this.difficulty, kit: KitName = this.kit, floor = settings.mazeSize === 'stress' ? 6 : 1, seed = randomSeed()): void {
    this.difficulty = difficulty;
    this.kit = this.meta.kitUnlocked(kit) ? kit : 'wanderer';
    this.inv.reset();
    for (const it of KITS[this.kit].items) {
      if (ITEMS[it.kind].slot === 'weapon') this.inv.equip(it.kind as WeaponKind);
      else this.inv.addToPack(it.kind, it.count ?? ITEMS[it.kind].uses);
    }
    const retries = DIFFICULTY[difficulty].retries;
    this.retries = Number.isFinite(retries) ? retries : -1;
    this.stats = { kills: 0, shifts: 0, seconds: 0, chests: 0, traps: 0 };
    this.selectedThrow = null;
    this.hero = newHero();
    this.applyHero();
    this.player.health = this.player.maxHealth;
    this.player.stamina = this.player.staminaMax;
    this.player.crouching = false;
    this.startFloor(floor, seed);
  }

  /** Pick up a saved run (Continue): the floor it was on, with what you had when you entered it. */
  continueRun(): boolean {
    const r = this.meta.run;
    if (!r) return false;
    this.difficulty = r.difficulty;
    this.kit = r.kit;
    this.retries = r.retries;
    this.stats = { ...r.stats };
    this.inv.load(r.inv);
    this.hero = migrateHero(r.hero);
    this.applyHero();
    this.player.health = Math.min(r.health, this.player.maxHealth);
    this.player.stamina = this.player.staminaMax;
    this.player.crouching = false;
    this.startFloor(r.floor);
    return true;
  }

  /** Floor numbers past 6 (Endless): the Floor 6 layout with a shorter timer and more monsters. */
  private specFor(n: number): FloorSpec {
    const base = floorSpec(n);
    const d = DIFFICULTY[this.difficulty];
    const extra = Math.max(0, n - 6);
    return {
      ...base,
      shiftSeconds: Math.max(150, Math.round((base.shiftSeconds - extra * 15) * d.shift)),
      // co-op: more of the dead for more players (§12)
      mobCap: Math.min(30, Math.round((base.mobCap + extra * 2) * (1 + 0.5 * (this.players - 1)))),
      items: Math.round(base.items * d.items),
    };
  }

  /** Build floor n. Inventory carries over; runes never do. */
  startFloor(n: number, seed = randomSeed()): void {
    this.floorNo = n;
    this.floorSeed = seed;
    for (const pm of [...this.pingMarks]) this.removePing(pm);
    this.mateCells.clear();
    this.wipeSent = false;
    this.spec = this.specFor(n);
    this.floor = generateFloor({ ...this.spec, seed, sconceDensity: 3 });
    this.rng = new Rng(seed ^ 0xa11ce);
    this.inv.takeRunes();
    this.inv.shieldSlot = this.inv.gogglesSlot = -1;
    this.checkpoint = this.inv.save();
    this.secondWind = true;
    this.player.y = this.player.vy = 0;
    this.downed = 0;
    this.downView = 0;
    this.runesPlaced = 0;
    this.clearThrown();
    this.cancelInput();
    this.swing = null;
    this.attackCooldown = 0;
    this.heals = [];
    if (this.phantom) this.phantom.visible = false;
    this.phantomAt = -1;
    this.campTimer = 0;
    this.compassT = 0;
    this.opening = null;
    this.trapHurt = 0;
    this.floorTime = 0;
    this.warden = null;
    this.wardenSpawned = false;
    this.cracked.clear();
    this.crackedDark = false;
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
    this.tutorial = n === 1 && first;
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
    this.warmUp();
    // the checkpoint (§17): Continue picks up here
    if (this.loaded && this.state !== 'title' && !this.inCoop) this.saveRun();
  }

  /** Save the run as it was when this floor began. */
  saveRun(): void {
    this.meta.saveRun({
      version: 2,
      difficulty: this.difficulty,
      kit: this.kit,
      floor: this.floorNo,
      inv: this.checkpoint ?? this.inv.save(),
      health: this.player.health,
      retries: this.retries,
      stats: { ...this.stats },
      hero: { ...this.hero, skills: { ...this.hero.skills } },
    });
  }

  // ---------- levels and perks (§8.4) ----------

  /** Apply level and perks to the player's numbers. */
  applyHero(): void {
    const k = heroStats(this.hero);
    this.heroK = k;
    const p = this.player;
    const gain = k.maxHealth - p.maxHealth;
    p.maxHealth = k.maxHealth;
    // a level-up or a Tough perk adds the new health on top
    p.health = Math.min(p.maxHealth, p.health + Math.max(0, gain));
    p.staminaMax = k.maxStamina;
    p.stamina = Math.min(p.stamina, p.staminaMax);
    p.speedBonus = k.speed;
    this.dmgBonus = k.damage;
    if (!k.stoneSkin) this.stoneT = 0;
  }

  /** Experience for something you did; a level-up is announced and makes you stronger at once. */
  private xp(amount: number, why?: string): void {
    if (amount <= 0) return;
    const ups = gainXp(this.hero, amount);
    if (why) this.ui.hud.xpPop(`+${amount} XP · ${why}`);
    if (!ups) return;
    this.applyHero();
    this.player.heal(25);
    this.player.stamina = this.player.staminaMax;
    this.audio.levelUp();
    this.glowBoost = 0.8;
    this.flashScreen('#ffd36b', 0.3);
    this.particles.emit(this.player.x, 1, this.player.z, 40, 0xffd36b, { speed: 2.5, up: 2, life: 1.2, gravity: -1 });
    const pts = this.hero.points;
    this.ui.hud.showBanner(`LEVEL ${this.hero.level}`, `Stronger, tougher, more breath · ${pts} skill point${pts === 1 ? '' : 's'}: tap LV to spend`, 3.5);
    vibrate([40, 40, 80]);
  }

  /** Spend a skill point (Hero screen). */
  raiseSkill(id: SkillId): boolean {
    if (!raiseSkill(this.hero, id)) return false;
    this.applyHero();
    this.audio.pickup();
    this.saveRun();
    return true;
  }

  /** Take back every skill point (Rest Chamber). */
  resetSkills(): number {
    const n = resetSkills(this.hero);
    this.applyHero();
    this.saveRun();
    return n;
  }

  // ---------- abilities (v0.4) ----------

  /** Dash (Agility): a quick dodge in the direction you move (backwards if standing still); you cannot be hit during it. */
  dash(): void {
    const p = this.player;
    const cd = this.heroK.dash;
    if (!cd || this.dashCd > 0 || this.state !== 'play' || !p.alive || this.downed > 0) return;
    if (p.stamina < 10) {
      this.ui.toast('Too tired to dash');
      return;
    }
    const mv = this.input.movement();
    let fx = mv.x;
    let fy = mv.y;
    if (Math.hypot(fx, fy) < 0.2) {
      fx = 0;
      fy = -1;
    }
    const l = Math.hypot(fx, fy);
    fx /= l;
    fy /= l;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    // forward is -Z turned by yaw, right is +X turned by yaw (as the player moves)
    const dx = fx * cos - fy * sin;
    const dz = -fx * sin - fy * cos;
    // knock velocity decays at 7/s, so 22 m/s carries about 3 m
    p.knock(dx * 22, dz * 22);
    p.invulnerable = Math.max(p.invulnerable, 0.35);
    p.stamina = Math.max(0, p.stamina - 10);
    this.dashCd = cd;
    this.audio.whoosh(0, 0.6);
    this.rig.kick(0.08);
    this.particles.emit(p.x, 0.4, p.z, 10, 0x9fd0ff, { speed: 1.5, life: 0.4 });
    vibrate(20);
  }

  /** Stone Skin (Invincibility): nothing hurts you for a few seconds (moving walls still crush). */
  stoneSkin(): void {
    const s = this.heroK.stoneSkin;
    if (!s || this.stoneCd > 0 || this.state !== 'play' || !this.player.alive) return;
    this.stoneT = s.duration;
    this.stoneCd = s.cooldown;
    this.audio.thud(0, 0.8);
    this.flashScreen('#9fd0ff', 0.35);
    this.glowBoost = 0.5;
    this.particles.emit(this.player.x, 1, this.player.z, 30, 0xbfd8f0, { speed: 2, up: 1.5, life: 0.8 });
    vibrate([30, 30, 60]);
  }

  private updateAbilities(dt: number): void {
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.stoneCd = Math.max(0, this.stoneCd - dt);
    if (this.stoneT > 0) this.stoneT = Math.max(0, this.stoneT - dt);
    this.comboT = Math.max(0, this.comboT - dt);
    if (this.comboT <= 0) this.combo = 0;
    // Vitality: heal slowly once nothing has hurt you for 8 s
    this.sinceHurt += dt;
    const p = this.player;
    if (this.heroK.regen > 0 && this.sinceHurt > 8 && p.alive && this.downed <= 0 && this.state === 'play') p.heal(this.heroK.regen * dt);
    const k = this.heroK;
    this.ui.hud.ability('dash', !!k.dash, k.dash ? this.dashCd / k.dash : 0, false);
    this.ui.hud.ability('stone', !!k.stoneSkin, k.stoneSkin ? this.stoneCd / k.stoneSkin.cooldown : 0, this.stoneT > 0);
  }

  private markTexture(ch: '?' | '!', color: string): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.font = 'bold 52px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = color;
    g.shadowBlur = 12;
    g.lineWidth = 6;
    g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.strokeText(ch, 32, 34);
    g.fillStyle = color;
    g.fillText(ch, 32, 34);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private updateAlerts(dt: number): void {
    if (!this.alertTex) this.alertTex = { '?': this.markTexture('?', '#ffd36b'), '!': this.markTexture('!', '#ff4a3a') };
    const p = this.player;
    for (const m of this.monsters.list) {
      let a = this.alerts.get(m);
      if (!a) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.alertTex['?'], transparent: true, depthWrite: false, fog: false }));
        s.visible = false;
        s.renderOrder = 6;
        this.scene.add(s);
        a = { s, unaware: true, t: 0, mark: '' };
        this.alerts.set(m, a);
      }
      const unaware = this.monsters.unaware(m);
      if (a.unaware && !unaware && m.alive && m.state !== 'flee' && m.state !== 'stagger' && m.kind !== 'warden') {
        a.t = 1.3;
      }
      a.unaware = unaware;
      a.t = Math.max(0, a.t - dt);
      const mark: '' | '?' | '!' = !m.alive || m.state === 'lurk' ? '' : a.t > 0 ? '!' : m.state === 'investigate' ? '?' : '';
      const near = Math.hypot(m.x - p.x, m.z - p.z) < 20;
      a.s.visible = !!mark && near && this.state !== 'title';
      if (!a.s.visible) {
        a.mark = mark;
        continue;
      }
      if (mark !== a.mark) {
        (a.s.material as THREE.SpriteMaterial).map = this.alertTex[mark as '?' | '!'];
        (a.s.material as THREE.SpriteMaterial).needsUpdate = true;
        a.mark = mark;
      }
      const pop = mark === '!' ? 1 + Math.max(0, a.t - 1.0) * 2.5 : 1 + Math.sin(this.time * 4) * 0.06;
      a.s.scale.setScalar(0.55 * pop * Math.max(1, m.size * 0.7));
      a.s.position.set(m.x, m.height * 1.12 + 0.35 + (m.state === 'lurk' ? -99 : 0), m.z);
    }
    // forget monsters that are gone
    for (const [m, a] of this.alerts) {
      if (this.monsters.list.includes(m)) continue;
      a.s.removeFromParent();
      (a.s.material as THREE.SpriteMaterial).dispose();
      this.alerts.delete(m);
    }
  }

  /** Floating combat text above a point in the world. */
  private floatAt(x: number, y: number, z: number, text: string, cls = '', big = false): void {
    const v = this.tmpProj.set(x, y, z).project(this.camera);
    if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) return;
    this.ui.hud.floatText(((v.x + 1) / 2) * window.innerWidth, ((1 - v.y) / 2) * window.innerHeight, text, cls, big);
  }

  /**
   * Shader warm-up (§20.3.4): compile every material the floor can show before play, so nothing
   * stutters the first time a monster rises, an item drops or the stairway opens. Hidden objects,
   * every monster kind, every item and both view-model weapons are shown for one compile.
   */
  private warmUp(): void {
    const hidden: THREE.Object3D[] = [];
    const unhide = (root: THREE.Object3D) =>
      root.traverse((o) => {
        if (!o.visible) {
          hidden.push(o);
          o.visible = true;
        }
      });
    const m = this.floor.maze;
    const cell = this.floor.spawn.y * m.w + this.floor.spawn.x;
    const temp = new THREE.Group();
    const stand: Monster[] = (Object.keys(MONSTERS) as MonsterKind[]).map((k) => this.monsters.spawn(k, cell, m, { size: 1 }));
    const items = (Object.keys(ITEMS) as ItemKind[]).map((k) => this.art.mesh(k));
    items.forEach((o) => temp.add(o));
    const vmItems = (['bat', 'sword', 'firestick', 'grenade', 'shield'] as ItemKind[]).map((k) => this.art.mesh(k, true));
    vmItems.forEach((o) => this.vm.scene.add(o));
    const stair = new ExitStair(cell, m.w, this.preset, this.mask);
    temp.add(stair.group);
    const pool = this.art.glow(FIRE_POOL_COLOR, 1);
    temp.add(pool);
    const chest = this.art.chest();
    temp.add(chest, ...this.traps.warmUpObjects());
    this.scene.add(temp);
    unhide(this.scene);
    unhide(this.vm.scene);
    this.scene.updateMatrixWorld(true);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.compile(this.vm.scene, this.camera);
    hidden.forEach((o) => (o.visible = false));
    stand.forEach((x) => this.monsters.discard(x));
    temp.removeFromParent();
    items.forEach((o) => this.art.release(o));
    this.art.release(chest);
    vmItems.forEach((o) => {
      o.removeFromParent();
      this.art.release(o);
    });
    stair.dispose();
    pool.material.dispose();
  }

  private buildWorld(): void {
    const world = this.world;
    if (this.texWorld !== world.id) {
      const p = this.preset;
      if (this.tex) disposeTextures(this.tex);
      this.tex = createWorldTextures(world.id, p.textureSize, p.normalMaps, p.anisotropy);
      this.texWorld = world.id;
    }
    // the world's own dark, ambient light and flame colour (§6)
    DARK_FOG.setHex(world.fog);
    HEMI_SKY.setHex(world.ambient);
    this.hemiK = world.ambientK;
    this.sconceColor.setHex(world.flame).lerp(WHITE, 0.5);
    this.audio.setWorld(world.id);
    this.motes.setWorld(world);
    this.post?.setWorld(world.id);
    this.view?.dispose();
    this.altar?.dispose();
    this.exit?.dispose();
    this.exit = null;
    this.mask.setMaze(this.floor.maze);
    this.view = new MazeView(this.floor, this.preset, this.tex!, this.mask, world);
    this.scene.add(this.view.group);
    this.minimap = new Minimap(this.ui.minimap, this.floor);
    this.marks.clear();
    const { altar } = this.floor;
    this.altar = new Altar(altar.x, altar.y, this.preset, this.mask, this.art);
    this.altar.place(this.runesPlaced, undefined, true);
    this.altar.onArrive = (_slot, x, y, z) => this.runeSeated(x, y, z);
    this.altar.onFinale = () => this.altarAwakens();
    this.scene.add(this.altar.group);
    this.sconceDist = new Int32Array(this.floor.maze.w * this.floor.maze.h);
    this.playerDist = new Int32Array(this.floor.maze.w * this.floor.maze.h);
    this.guideKey = '';
    this.slotSconce.fill(-1);
    this.poolSlot = -1;
    this.lastPlayerCell = -1;
    this.flowDirty = true;
  }

  /** Runes, loose items and the first monsters. */
  private populate(seed: number): void {
    const f = this.floor;
    const m = f.maze;
    this.items.clear();
    this.monsters.clear();
    const guest = this.isGuest;
    if (!guest) for (const v of f.vaults) this.items.addAtCell('rune', v.y * m.w + v.x, m, true);
    const taken = new Set<number>();
    const roll = { rare: DIFFICULTY[this.difficulty].rare, boost: this.world.items };
    // a co-op guest works the item cells out too (the chests depend on them) but the host sends the items
    for (const it of placeItems(f, seed ^ 0x1735, this.spec.items, taken, roll)) if (!guest) this.items.addAtCell(it.kind, it.cell, m);
    // Cache Nook chests and the floor's Lore Stone (§4.3)
    this.chests.build(placeChests(f, seed ^ 0xc4e57, this.floorNo, taken), m);
    if (guest) {
      const start = f.spawn.y * m.w + f.spawn.x;
      this.traps.build(placeTraps(m, seed ^ 0x7a9, trapCount(this.floorNo), this.floorNo, nearCells(m, start, 3)), m);
      return;
    }
    const lore = this.floorNo <= LORE.length && !this.meta.records.lore.includes(this.floorNo) ? placeLore(f, seed ^ 0x10e, taken) : -1;
    if (lore >= 0) this.items.addAtCell('lore', lore, m, true);
    // traps, kept away from the start
    const start = f.spawn.y * m.w + f.spawn.x;
    this.traps.build(placeTraps(m, seed ^ 0x7a9, trapCount(this.floorNo), this.floorNo, nearCells(m, start, 3)), m);

    // co-op: a pair of night goggles near the start for every extra player
    if (this.players > 1) {
      const near = [...nearCells(m, start, 2)].filter((c) => c !== start && !taken.has(c));
      for (let i = 1; i < this.players && near.length; i++) this.items.addAtCell('goggles', near.splice(this.rng.int(near.length), 1)[0], m);
    }
    // one Rune Vault has an elite guard (§4.3)
    const guardKind: MonsterKind = this.world.guard;
    const v = this.rng.pick(f.vaults);
    const vc = v.y * m.w + v.x;
    const out = DIRS.find((d) => !hasWall(m, v.x, v.y, d)) ?? N;
    const g = this.monsters.spawn(guardKind, vc, m, { elite: true, guard: true, yaw: [0, -Math.PI / 2, Math.PI, Math.PI / 2][out] });
    g.x += DX[out] * 1.1;
    g.z += DY[out] * 1.1;

    const fromSpawn = bfs(m, [f.spawn.y * m.w + f.spawn.x]);
    for (let i = 1; i < this.spec.startMobs; i++) {
      const cell = this.pickSpawnCell(fromSpawn, 8);
      if (cell >= 0) this.spawnMob(pickMob(this.floorNo, this.rng.next()), cell, m, false);
    }
    // the first floor shows off a spider on the ceiling and a rabbit pack early on
    if (this.floorNo === 1) {
      const a = this.pickSpawnCell(fromSpawn, 5);
      if (a >= 0) this.spawnMob('spider', a, m, false);
    }
  }

  /**
   * One spawn of a kind (§11.4): rabbits come as a pack of 3–4, spiders often wait on the
   * ceiling for you to walk under them.
   */
  private spawnMob(kind: MonsterKind, cell: number, maze: Maze, rise: boolean): void {
    if (kind === 'rabbit') {
      const pack = this.monsters.newPack();
      const n = 3 + this.rng.int(2);
      for (let i = 0; i < n; i++) {
        const r = this.monsters.spawn('rabbit', cell, maze, { rise, pack, size: i === 0 && this.rng.next() < 0.3 ? 2 + this.rng.next() * 0.5 : undefined });
        r.x += (this.rng.next() - 0.5) * 1.6;
        r.z += (this.rng.next() - 0.5) * 1.6;
      }
      return;
    }
    const lurk = kind === 'spider' && this.rng.next() < 0.65;
    this.monsters.spawn(kind, cell, maze, { rise: rise && !lurk, lurk });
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
    this.post?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setBrightness(v: number): void {
    this.renderer.toneMappingExposure = v;
    this.post?.setExposure(v);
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
    // steady the step: small jitter in frame timestamps would make motion shimmer
    this.avgFrame += (elapsed - this.avgFrame) * 0.1;
    const steady = Math.abs(elapsed - this.avgFrame) < this.avgFrame * 0.25 ? this.avgFrame : elapsed;
    const dt = Math.min(0.1, steady / 1000);
    if (this.loaded) this.update(dt);
    // resizing clears the canvas, so only do it right before drawing a frame (no black flashes at a 30 fps cap)
    if (this.needsResize) this.resize();
    const viewModel = this.loaded && this.rig.blend < 0.5 && this.state !== 'title';
    this.renderer.info.reset();
    if (this.post?.enabled) {
      const p = this.player;
      this.post.update(dt, p.health / p.maxHealth, this.ui.hud.hurtValue, this.glowBoost);
      this.post.render(dt, viewModel);
    } else {
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      if (viewModel) {
        this.renderer.clearDepth();
        this.renderer.render(this.vm.scene, this.camera);
      }
    }
    this.trackPerformance(elapsed, dt, cap);
  };

  private update(dt: number): void {
    this.time += dt;
    this.glowBoost = Math.max(0, this.glowBoost - dt * 1.5);
    fireTime.value = this.time;
    const p = this.player;
    const playing = this.state === 'play';
    // a tiny freeze on solid hits makes them feel heavy
    const simDt = this.hitStop > 0 ? dt * 0.15 : dt;
    if (this.hitStop > 0) this.hitStop -= dt;

    // heavier weapons slow stamina recovery (§8.1)
    p.regenFactor = staminaRegenFactor(this.inv.weapon) * this.heroK.staminaRegen;
    if (playing) {
      const look = this.input.consumeLook();
      const k = 0.0042 * settings.sensitivity;
      p.yaw -= look.dx * k;
      p.pitch -= look.dy * k * (settings.invertY ? -1 : 1);
      p.update(simDt, this.downed > 0 ? { x: 0, y: 0, sprint: false } : this.input.movement(), this.maze);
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

    // in co-op the world never pauses: the others are still playing
    if (playing || this.state === 'dead' || (this.inCoop && this.state === 'pause')) {
      this.updateShift(simDt);
      if (this.isGuest) this.monsters.updatePuppets(simDt, this.monsterWorld());
      else {
        this.monsters.update(simDt, this.monsterWorld(), this.rng);
        this.updateSpawning(simDt);
      }
      this.updateTraps(simDt);
    }
    // a guest's monsters are puppets: hits on them go to the host
    this.monsters.remote = this.isGuest ? this.remoteHandlers : null;
    if (this.inCoop) this.updateCoop(dt);
    if (playing) {
      this.floorTime += dt;
      this.stats.seconds += dt;
      this.updateCombat(simDt);
      this.updateAim();
      this.updateInteraction();
      this.updateOpening(dt);
      this.updateSurvival(dt);
      this.updateDowned(dt);
      this.updateCampers(dt);
      this.updateHorror(dt);
      this.updateAbilities(dt);
      this.updateAlerts(dt);
      this.updateItemsInUse(dt);
      this.updateTips();
    }
    this.updateThrown(simDt);
    this.updatePools(simDt);

    // camera, bodies, view model
    this.rig.update(dt, p, this.maze);
    // downed or dead: the view sinks to the floor and tilts
    const down = this.downed > 0 || this.state === 'dead' ? 1 : 0;
    this.downView += (down - this.downView) * Math.min(1, dt * 3);
    if (this.downView > 0.01) {
      this.camera.position.y -= this.downView * (this.rig.blend > 0.5 ? 0.4 : 1.15);
      this.camera.rotateZ(this.downView * 0.35);
    }
    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.12;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.12;
      this.shake = Math.max(0, this.shake - dt * 2.2);
    }
    this.avatar.setWeapon(this.inv.weapon);
    this.avatar.update(simDt, p.x, p.z, p.yaw, p.speed, p.sprinting, p.backwards, p.crouching, p.y);
    const tpp = this.rig.blend > 0.5;
    this.avatar.root.visible = tpp && this.rig.armLength > 0.7 && !this.spectating;
    this.vm.setWeapon(this.inv.weapon);
    const fuel = this.inv.torch;
    this.vmTorch.level = this.tppTorch.level = fuel <= 0 ? 0 : Math.min(1, fuel / 60);
    this.vmTorch.update(this.time);
    this.tppTorch.update(this.time);
    const torchOn = this.inv.torchLit;
    // the torch is put away while the shield is raised or the goggles are on
    const torchInHand = !this.inv.shield && !this.inv.goggles && this.inv.torchUp;
    this.vmTorch.group.visible = this.tppTorch.group.visible = torchInHand;
    this.vm.setShield(!!this.inv.shield);
    this.avatar.setShield(!!this.inv.shield);
    this.vm.root.visible = this.downed <= 0;
    this.vm.charge = this.attackDown && this.attackCooldown <= 0 ? chargeLevel(this.chargeT) : 0;
    this.scene.updateMatrixWorld();
    this.vm.update(dt, this.camera, p.bob, Math.min(1, p.speed / 3.5), torchOn || this.inv.weapon === 'firestick' ? 1 : 0.15);

    this.updateLights(dt);
    this.updateVision(dt);
    this.view!.update(this.time, this.camera.position, this.preset.viewDistance, dt);
    this.chests.update(dt, this.camera.position.x, this.camera.position.z, this.preset.viewDistance);
    this.view!.setAlert(this.alertLevel, this.time);
    this.altar?.update(this.time, dt);
    this.exit?.update(this.time, this.camera.position.x, this.camera.position.z);
    this.items.update(this.time, this.camera.position.x, this.camera.position.z, this.preset.viewDistance);
    this.particles.update(simDt);
    this.minimap!.alert = this.alertLevel > 0;
    this.minimap!.exitCell = this.exit ? this.exit.cell : -1;
    this.minimap!.update(dt, p.x, p.z, p.yaw);
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 4);
    }
    this.hemi.intensity = 0.55 * this.hemiK * this.heroK.ambient + this.nv * 1.5 + this.flash * 2.5;
    this.motes.update(simDt, this.camera.position);
    this.audio.update(dt);
    this.updateHud(dt);
  }

  /** 1 normally; low and shaky while the torch gutters (a horror beat). */
  private gutterK(): number {
    if (this.gutter <= 0) return 1;
    return 0.15 + 0.5 * Math.abs(Math.sin(this.time * 23) * Math.sin(this.time * 7.3));
  }

  /**
   * Horror beats (§15) when nothing is hunting you: the torch gutters and a tall figure stands
   * at the end of the corridor, then is gone; steps behind you; knocks inside the wall; whispers.
   * Harmless, never during a Shift, at most one every 45–100 s.
   */
  private updateHorror(dt: number): void {
    const p = this.player;
    // tension: monsters hunting nearby, darkness, the Shift warning
    let hunting = 0;
    for (const m of this.monsters.list) if (m.alive && (m.state === 'chase' || m.state === 'aim') && Math.hypot(m.x - p.x, m.z - p.z) < 16) hunting++;
    const tension = Math.min(1, hunting * 0.3 + (this.inv.torchLit || this.inv.weapon === 'firestick' ? 0 : 0.3) + (this.alertLevel > 0 ? 0.25 : 0));
    this.audio.tension += (tension - this.audio.tension) * Math.min(1, dt * 0.8);
    if (this.gutter > 0) this.gutter -= dt;
    if (this.phantom) {
      this.phantomT += dt;
      if (this.phantomAt >= 0 && this.phantomT >= this.phantomAt) {
        this.phantom.visible = true;
        this.phantomAt = -1;
      }
      if (this.phantom.visible) {
        // it vanishes when you look at it too long, or come closer
        const d = Math.hypot(this.phantom.position.x - p.x, this.phantom.position.z - p.z);
        if (this.phantomT > 1.25 || d < 4) {
          this.phantom.visible = false;
          this.particles.emit(this.phantom.position.x, 1.2, this.phantom.position.z, 18, 0x101010, { speed: 1.2, life: 0.8, gravity: 0.2 });
          this.phantomT = 99;
        }
      }
    }
    if (this.state !== 'play' || this.shiftPhase !== 'calm' || this.downed > 0 || hunting > 0) return;
    this.horrorTimer -= dt;
    if (this.horrorTimer > 0) return;
    this.horrorTimer = 45 + this.rng.next() * 55;
    const r = this.rng.next();
    if (r < 0.4 && this.showPhantom()) return;
    if (r < 0.65) {
      this.audio.fakeSteps(this.rng.next() < 0.5 ? -0.35 : 0.35);
      this.audio.whisper(0, 0.3);
      this.tip('behind', 'Did you hear that? Not everything in the dark is real… not everything is fake, either.');
    } else if (r < 0.82) {
      this.audio.knocks(this.rng.next() * 1.4 - 0.7);
      this.particles.emit(p.x + Math.sin(p.yaw) * 1.5, WALL_H - 0.2, p.z + Math.cos(p.yaw) * 1.5, 20, 0x8a8478, { speed: 0.3, life: 1.6, gravity: -2 });
    } else {
      this.gutter = 2.2;
      this.audio.whisper(this.rng.next() * 1.6 - 0.8, 0.35);
    }
  }

  /** The torch gutters, and a tall dark figure stands at the far end of the corridor. */
  private showPhantom(): boolean {
    const p = this.player;
    const dx = -Math.sin(p.yaw);
    const dz = -Math.cos(p.yaw);
    const free = raycastWalls(this.maze, p.x, p.z, dx, dz, 14);
    if (free < 7) return false;
    if (!this.phantom) {
      const model = this.models.character('skel_rogue', 0xffffff);
      model.scale.multiplyScalar(1.9);
      this.models.tint(model, 0x050505);
      this.phantom = new THREE.Group();
      this.phantom.add(model);
      this.scene.add(this.phantom);
    }
    const d = Math.min(free - 0.8, 10);
    this.phantom.position.set(p.x + dx * d, 0, p.z + dz * d);
    this.phantom.rotation.y = p.yaw;
    this.phantom.visible = false;
    this.phantomT = 0;
    this.phantomAt = 0.6;
    this.gutter = 2;
    window.setTimeout(() => this.audio.whisper(0, 0.45), 600);
    return true;
  }

  /** This floor's world (§6): its look, its light and its monsters. */
  get world(): WorldDef {
    return worldOf(this.floorNo);
  }

  private get alertLevel(): number {
    if (this.shiftPhase === 'moving') return 2;
    if (this.shiftTimer <= SHIFT.fastAt) return 2;
    if (this.shiftTimer <= SHIFT.bellAt) return 1;
    return 0;
  }

  private monsterWorld() {
    const p = this.player;
    const lit = this.inv.torchLit || this.inv.weapon === 'firestick';
    const fires = this.pools.map((f) => ({ x: f.x, z: f.z, r: f.kind === 'flare' ? 3 : FIRE_STICK.pool.radius }));
    if (this.inv.weapon === 'firestick') fires.push({ x: p.x, z: p.z, r: 1.6 });
    return {
      fires,
      maze: this.maze,
      playerDist: this.playerDist,
      px: p.x,
      pz: p.z,
      playerAlive: p.alive && this.state === 'play',
      seeRange: (lit ? PLAYER.seenLit : PLAYER.seenDark) * (p.crouching ? PLAYER.crouchSeen : 1),
      time: this.time,
      camX: this.camera.position.x,
      camZ: this.camera.position.z,
      viewDistance: this.preset.viewDistance,
      // co-op host: the monsters hunt whichever player is nearest
      targets:
        this.isHost && this.coop!.mates.size
          ? [
              {
                id: '',
                x: p.x,
                z: p.z,
                alive: p.alive && this.state === 'play' && this.downed <= 0,
                seeRange: (lit ? PLAYER.seenLit : PLAYER.seenDark) * (p.crouching ? PLAYER.crouchSeen : 1),
                dist: this.playerDist,
              },
              ...this.coop!.targets(),
            ]
          : undefined,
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
    for (const o of this.altar?.solids ?? []) {
      const dx = p.x - o.x;
      const dz = p.z - o.z;
      const d = Math.hypot(dx, dz);
      const r = o.r + PLAYER_RADIUS;
      if (d < r && d > 1e-4) {
        p.x = o.x + (dx / d) * r;
        p.z = o.z + (dz / d) * r;
      }
    }
    // chests are solid
    for (const c of this.chests?.list ?? []) {
      const dx = p.x - c.x;
      const dz = p.z - c.z;
      const d = Math.hypot(dx, dz);
      const r = 0.6 + PLAYER_RADIUS;
      if (d < r && d > 1e-4) {
        p.x = c.x + (dx / d) * r;
        p.z = c.z + (dz / d) * r;
      }
    }
    // monsters are solid
    for (const m of this.monsters?.list ?? []) {
      if (!m.alive) continue;
      const dx = p.x - m.x;
      const dz = p.z - m.z;
      const d = Math.hypot(dx, dz);
      if (m.state === 'lurk' || m.state === 'drop') continue;
      const r = m.radius + PLAYER_RADIUS;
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
        for (let k = 0; k < 4; k++) this.particles.emit(this.player.x + (Math.random() - 0.5) * 6, WALL_H - 0.2, this.player.z + (Math.random() - 0.5) * 6, 6, 0x66686b, { speed: 0.6, up: -0.2, life: 1.4, gravity: 3, spread: 2 });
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
      // cracked sigils (Floor 3+, §5.2): 20% flicker now and go dark at T − 10 s
      this.cracked.clear();
      if (this.floorNo >= 3 && !this.isGuest) {
        const spawnCell = this.floor.spawn.y * this.floor.maze.w + this.floor.spawn.x;
        const pool = this.floor.sigils.filter((c) => c !== spawnCell);
        const n = Math.round(this.floor.sigils.length * 0.2);
        for (const c of this.rng.shuffle(pool.slice()).slice(0, n)) this.cracked.add(c);
      }
      this.ui.hud.showBanner(
        'THE BELL TOLLS',
        this.cracked.size ? 'Get to a steady blue sigil: the flickering ones will go dark' : 'Get to a glowing blue sigil before the walls move',
        3.5,
      );
      // work out the new layout now, not in the middle of the animation
      this.shiftNext = relayout(this.floor, this.shiftIndex + 1);
    }
    if (this.cracked.size) {
      const dark = T <= SHIFT.fastAt;
      if (dark && !this.crackedDark) this.ui.toast('The cracked sigils went dark!');
      this.crackedDark = dark;
      this.view!.setCracked(this.cracked, dark, this.time);
    }
    if (T <= SHIFT.fastAt) {
      const sec = Math.ceil(T);
      if (sec !== this.shiftFlags.lastTick && sec >= 1) {
        this.shiftFlags.lastTick = sec;
        this.audio.tick(sec <= 5);
        if (sec <= 5) vibrate(60);
      }
    }
    // a co-op guest waits for the host's word that the walls move
    if (T <= 0 && !this.isGuest) this.beginShift();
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
    if (this.isHost) {
      this.coop!.shiftBegan(this.shiftIndex + 1);
      this.coop!.mazeChanged();
    }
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
      if (inBounds(m, cx, cy) && m.flags[cy * m.w + cx] & FLAG_SIGIL && !(this.crackedDark && this.cracked.has(cy * m.w + cx))) return true;
    }
    return false;
  }

  private shiftDamage(): void {
    const p = this.player;
    // the exit window ends now; anyone already on the stairs goes down (§5.5)
    if (this.exit && !this.isGuest) {
      const ex = this.exit;
      const onStairs = (x: number, z: number) => Math.hypot(x - ex.x, z - ex.z) < 1.8;
      const mateThere = this.isHost && [...this.coop!.mates.values()].some((m) => !m.dead && !m.down && onStairs(m.x, m.z));
      if ((onStairs(p.x, p.z) && p.alive) || mateThere) {
        if (this.isHost) this.teamDescend();
        else this.descend();
        return;
      }
      this.exit.dispose();
      this.exit = null;
    }
    if (!this.onSigil(p.x, p.z) && this.state === 'play') {
      const rule = DIFFICULTY[this.difficulty].crush;
      this.ui.toast('Crushed by the moving walls!');
      if (this.downed > 0 || rule === 'death') {
        // crushed while downed (§8.3), or on Hardcore: no getting up from that
        this.die();
      } else if (p.alive) {
        this.hurtPlayer(rule === 'downed' ? p.health : crushDamage(p.maxHealth, rule), null, true);
      }
    } else if (this.state === 'play') this.stats.shifts++;
    const killed = this.isGuest ? 0 : this.monsters.crush(this.floor.maze);
    if (killed) {
      this.ui.toast(killed === 1 ? 'A skeleton was crushed' : `${killed} skeletons were crushed`);
      this.meta.bump('crushedByShift', killed);
      this.stats.kills += killed;
    }
  }

  private endShift(): void {
    const to = this.shiftTo!;
    this.floor.maze = to;
    this.shiftIndex++;
    this.view!.endShift(to);
    // the labyrinth relights its sconces when the walls settle
    this.view!.relightSconces();
    this.lastPlayerCell = -1;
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
    this.guideKey = '';
    this.guideKey = '';
    this.tutorial = false;
    this.updateFlow();
    if (!this.isGuest) this.moveItems(to);
    // chalk marks are erased, cracked sigils mend, and the traps are set somewhere new
    if (this.marks.count) this.ui.toast('The Shift erased your chalk marks');
    this.marks.clear();
    this.cracked.clear();
    this.crackedDark = false;
    this.view!.setCracked(this.cracked, false, this.time);
    const here = this.player.cellY * to.w + this.player.cellX;
    // co-op: every phone sets the same traps (seeded by the floor and the Shift)
    const trapSeed = this.inCoop ? (this.floorSeed * 31 + this.shiftIndex) | 0 : this.rng.int(1 << 30);
    this.traps.build(placeTraps(to, trapSeed, trapCount(this.floorNo), this.floorNo, this.inCoop ? nearCells(to, this.floor.spawn.y * to.w + this.floor.spawn.x, 1) : nearCells(to, here, 2)), to);
    this.meta.bump('shiftsSurvived');
    if (this.player.alive) this.xp(XP.shift, 'survived the Shift');
    if (this.isHost) this.coop!.mazeChanged();
    if (this.isGuest) {
      // the host decides what comes out of the walls and where the stairway opens
      if (this.runesPlaced < 3) this.ui.hud.showBanner('THE LABYRINTH HAS SHIFTED', 'Your map is gone. New paths, new dangers.', 3);
      return;
    }
    // the Warden wakes from the 2nd Shift on Floors 3–5 (§11.3)
    if (!this.wardenSpawned && this.floorNo >= WARDEN.fromFloor && this.floorNo < WARDEN.finalFloor && this.shiftIndex >= WARDEN.fromShift) {
      const cell = this.pickSpawnCell(this.playerDist, 10);
      if (cell >= 0) this.spawnWarden(cell, false);
    }

    // shift-spawn: the world's heavy hitters step out of the walls (§11.4)
    const knights = this.floorNo <= 2 ? 1 : this.floorNo <= 4 ? 2 : 3;
    for (let i = 0; i < knights && this.monsters.aliveCount < this.spec.mobCap + 2; i++) {
      const cell = this.pickSpawnCell(this.playerDist, 4);
      if (cell >= 0) this.monsters.spawn(this.world.shiftMob, cell, to, { rise: true });
    }
    // and something new crawls out of the dark
    const extra = this.pickSpawnCell(this.playerDist, 6);
    if (extra >= 0 && this.monsters.aliveCount < this.spec.mobCap + 2) this.spawnMob(pickMob(this.floorNo, this.rng.next()), extra, to, true);
    // the labyrinth gives: a few new items (§9.7)
    if (this.items.list.length < this.spec.items + 6) {
      const taken = this.items.occupiedCells(to.w);
      for (const it of scatterItems(to, this.rng, 4 + this.rng.int(3), taken, undefined, { boost: this.world.items })) this.items.addAtCell(it.kind, it.cell, to);
    }
    if (this.runesPlaced >= 3) this.openExit();
    else this.ui.hud.showBanner('THE LABYRINTH HAS SHIFTED', 'Your map is gone. New paths, new dangers.', 3);
  }

  /**
   * "The labyrinth gives and takes" (§9.7): at each Shift, 30% of the items lying around that the
   * player has not dropped and is not standing near are carried somewhere else. Runes stay put.
   */
  private moveItems(to: Maze): void {
    const p = this.player;
    const movable = this.items.list.filter((it) => it.kind !== 'rune' && !it.touched && Math.hypot(it.x - p.x, it.z - p.z) > 8);
    const count = Math.round(movable.length * SHIFT.itemMoveFraction);
    if (!count) return;
    const taken = this.items.occupiedCells(to.w);
    const cells = scatterItems(to, this.rng, count, taken).map((x) => x.cell);
    for (let i = 0; i < cells.length; i++) {
      const k = this.rng.int(movable.length);
      const [it] = movable.splice(k, 1);
      this.items.moveToCell(it, cells[i], to);
    }
  }

  private openExit(): void {
    const m = this.floor.maze;
    const here = this.player.cellY * m.w + this.player.cellX;
    const altarCell = this.floor.altar.y * m.w + this.floor.altar.x;
    const cands = this.floor.sigils.filter((s) => s !== here && s !== altarCell && this.playerDist[s] >= 0);
    if (!cands.length) return;
    const max = Math.max(...cands.map((s) => this.playerDist[s]));
    const far = cands.filter((s) => this.playerDist[s] >= max * 0.6);
    this.openExitAt(this.rng.pick(far));
  }

  /** The stairway appears at this cell (on a guest's phone: where the host's opened). */
  private openExitAt(cell: number): void {
    const m = this.floor.maze;
    this.exit?.dispose();
    this.exit = new ExitStair(cell, m.w, this.preset, this.mask);
    this.scene.add(this.exit.group);
    this.audio.rune();
    if (this.floorNo === WARDEN.finalFloor && !this.isGuest && (!this.warden || !this.warden.alive)) {
      // the showdown (§11.3): the Warden guards the last stairway, and this time it can die
      const cx = cell % m.w;
      const cy = Math.floor(cell / m.w);
      const d = DIRS.find((k) => !hasWall(m, cx, cy, k)) ?? N;
      this.spawnWarden(cell + DY[d] * m.w + DX[d], true);
      this.ui.hud.showBanner('THE WARDEN GUARDS THE WAY OUT', 'Defeat it, or get past it to the stairway before the next Shift', 4.5);
    } else this.ui.hud.showBanner('THE WAY DOWN IS OPEN', 'Follow the green light to the stairway before the next Shift', 4);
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
    this.spawnMob(pickMob(this.floorNo, this.rng.next()), cell, this.floor.maze, true);
  }

  // ---------- the Warden (§11.3) ----------

  private spawnWarden(cell: number, final: boolean): void {
    const m = this.floor.maze;
    const w = this.monsters.spawn('warden', cell, m, { rise: true, guard: final });
    w.canDie = final;
    if (final) {
      w.set('rise');
      w.home = cell;
    }
    this.warden = w;
    this.wardenSpawned = true;
    this.audio.growl(0, 1.4);
    this.shake = Math.max(this.shake, 0.8);
    vibrate([200, 100, 300]);
    if (!final) {
      this.ui.hud.showBanner('THE WARDEN HAS WOKEN', 'It hunts by sound. Walk, crouch, and keep fire close.', 4.5);
      this.tip('warden', 'The Warden cannot die before Floor 6. Beat it down to stun it for 15 s, a grenade stuns it, fire makes it back off. A roar means a charge: step aside.');
    }
  }

  private wardenDown(m: Monster, killed: boolean): void {
    if (killed) {
      this.meta.bump('wardenKills');
      this.ui.hud.showBanner('THE WARDEN FALLS', 'The way out is yours', 4);
      this.items.add('phoenix', m.x, m.z);
      vibrate([100, 50, 100, 50, 300]);
    } else {
      this.meta.bump('wardenStuns');
      this.ui.hud.showBanner('THE WARDEN IS STUNNED', 'It will be back. Move!', 3);
    }
  }

  // ---------- traps ----------

  private trapActors: TrapActor[] = [];

  private updateTraps(dt: number): void {
    const p = this.player;
    const actors = this.trapActors;
    actors.length = 0;
    // in the air you sail over plates and vents
    if (p.alive && this.state === 'play' && p.y < 0.3) actors.push({ x: p.x, z: p.z, key: p });
    if (!this.isGuest) for (const m of this.monsters.list) if (m.alive && m.state !== 'rise' && m.kind !== 'warden') actors.push({ x: m.x, z: m.z, key: m });
    this.traps.update(
      dt,
      actors,
      {
        hit: (t, a, dmg, type) => this.trapHit(t, a, dmg, type),
        sound: (kind, t) => this.trapSound(kind, t),
      },
      this.camera.position.x,
      this.camera.position.z,
      this.preset.viewDistance,
    );
    // fire damage comes in small amounts every frame: apply it in chunks
    if (this.trapHurt >= 4) {
      this.hurtPlayer(this.trapHurt, null);
      this.trapHurt = 0;
    }
  }

  private trapHit(t: Trap, a: TrapActor, dmg: number, type: DamageType): void {
    if (a.key === this.player) {
      if (t.kind === 'fire') {
        this.trapHurt += dmg;
        return;
      }
      this.stats.traps++;
      this.meta.bump('trapsTriggered');
      this.hurtPlayer(dmg, null);
      this.tip('trap-hit', `${t.def.name}! Watch the floor: plates are darker, cracked ceilings drop dust.`);
      return;
    }
    const m = a.key as Monster;
    if (m.alive) this.monsters.damage(m, dmg * (type === 'fire' ? 1 : 1.5), type, t.x, t.z, t.kind === 'rocks' ? 0 : 1);
  }

  private trapSound(kind: 'click' | 'spikes' | 'darts' | 'rumble' | 'rocks' | 'hiss' | 'fire', t: Trap): void {
    const d = Math.hypot(t.x - this.player.x, t.z - this.player.z);
    if (d > 28) return;
    const pan = this.pan(t.x, t.z);
    switch (kind) {
      case 'click':
        this.audio.tick(false);
        break;
      case 'spikes':
        this.audio.hit(pan, true);
        break;
      case 'darts':
        this.audio.swing(false);
        break;
      case 'rumble':
        this.audio.rattle(pan, 0.8, 6);
        break;
      case 'rocks':
        this.audio.slam();
        if (d < 10) this.shake = Math.max(this.shake, 0.6 * (1 - d / 10));
        break;
      case 'hiss':
        if (d < 12) this.audio.rattle(pan, 0.4, 2);
        break;
      case 'fire':
        if (d < 16) this.audio.swing(true);
        break;
    }
  }

  // ---------- combat ----------

  /** Attack button or key pressed: a tap attacks, holding 0.6 s charges a heavy attack (§14.1). */
  attackPress(): void {
    if (this.state !== 'play' || this.downed > 0 || this.aiming) return;
    this.attackDown = true;
    this.chargeT = 0;
  }

  attackRelease(): void {
    if (!this.attackDown) return;
    this.attackDown = false;
    // attack now, or as soon as the current swing ends: a tap is a normal attack, and a full
    // charge that could not come out during the last swing is still a heavy one
    this.queuedHeavy = this.chargeT >= HEAVY_ATTACK.holdSeconds;
    this.queued = 0.45;
  }

  /** Drop any half-done input (pause, app in background, death). */
  cancelInput(): void {
    this.attackDown = false;
    this.chargeT = 0;
    this.queued = 0;
    this.aimCancel();
  }

  private attack(heavy = false): void {
    if (this.state !== 'play' || !this.player.alive || this.downed > 0 || this.attackCooldown > 0) return;
    const kind = this.inv.weapon;
    const w = WEAPONS[kind];
    const avail = this.player.spendStamina(swingStamina(kind, heavy));
    const weak = avail < 1;
    const dur = (1 / w.rate) * (weak ? 1.5 : 1) * (heavy ? HEAVY_ATTACK.slower : 1);
    const hitAt = (kind === 'fists' ? 0.1 : 0.2) * (weak ? 1.4 : 1) * (heavy ? 1.5 : 1);
    this.swing = { t: 0, hitAt, dur, done: false, weak, heavy, kind };
    this.attackCooldown = dur;
    this.audio.swing(heavy || kind === 'sword' || kind === 'bat');
    this.avatar.attack(kind, dur, heavy);
    if (this.coop) {
      this.coop.atkSeq++;
      this.coop.heavy = heavy;
    }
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
    this.makeNoise(heavy ? PLAYER.noiseHeavy : PLAYER.noiseMelee);
  }

  private updateCombat(dt: number): void {
    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    if (this.attackDown) {
      this.chargeT += dt;
      // fully charged: the heavy attack comes out on its own (press again for the next one)
      if (this.chargeT >= HEAVY_ATTACK.holdSeconds && this.attackCooldown <= 0) {
        this.attackDown = false;
        this.attack(true);
      }
    }
    if (this.queued > 0) {
      this.queued -= dt;
      if (this.attackCooldown <= 0) {
        this.queued = 0;
        this.attack(this.queuedHeavy);
      }
    }
    const s = this.swing;
    if (!s) return;
    s.t += dt;
    if (!s.done && s.t >= s.hitAt) {
      s.done = true;
      this.meleeHit(s.kind, s.weak, s.heavy);
    }
    if (s.t >= s.dur) this.swing = null;
  }

  private meleeHit(kind: WeaponKind, weak: boolean, heavy: boolean): void {
    const p = this.player;
    const w = WEAPONS[kind];
    const half = ((w.arc / 2) * Math.PI) / 180;
    const targets = this.monsters.list
      .filter((m) => m.alive)
      .map((m) => ({ m, d: Math.hypot(m.x - p.x, m.z - p.z) }))
      .filter(({ m }) => m.state !== 'lurk')
      .filter(({ m, d }) => d <= w.reach + m.radius && (d < 0.8 || Math.abs(angleTo(p, m.x, m.z)) <= half))
      .filter(({ m, d }) => raycastWalls(this.maze, p.x, p.z, (m.x - p.x) / d, (m.z - p.z) / d, d) >= d - 0.3)
      .sort((a, b) => a.d - b.d)
      .slice(0, w.maxTargets);
    if (!targets.length) return;
    let killed = false;
    // combo: three hits in a row, each within 1.2 s, end in a finisher
    this.combo++;
    this.comboT = 1.2;
    const finisher = this.combo >= 3;
    if (finisher) this.combo = 0;
    const base = meleeDamage(kind, { heavy, weak }) * this.dmgBonus * (finisher ? 1.5 : 1);
    const knock = swingKnockback(kind, heavy) * this.heroK.knockback * (finisher ? 1.6 : 1);
    for (const { m } of targets) {
      // backstab: an unaware monster hit from behind
      const back = this.monsters.unaware(m) && Math.abs(angleTo(m, p.x, p.z)) > 1.75 && m.kind !== 'warden';
      const dmg = base * (back ? this.heroK.backstab : 1);
      m.killer = '';
      const dead = this.monsters.damage(m, dmg, w.type, p.x, p.z, knock);
      killed = dead || killed;
      const top = m.height * 1.05;
      if (back) this.floatAt(m.x, top + 0.35, m.z, 'BACKSTAB!', 'back', true);
      else if (finisher) this.floatAt(m.x, top + 0.35, m.z, 'FINISHER', 'back');
      this.floatAt(m.x, top, m.z, `${Math.round(m.lastDmg)}`, back || finisher || heavy ? 'crit' : '', back);
      if (back) this.tip('backstab', 'Backstab! Monsters that have not noticed you take far more damage from behind. Crouch to sneak up.');
      if (w.burn && m.alive) this.monsters.ignite(m, w.burn.dps, w.burn.seconds);
      const color = kind === 'firestick' ? 0xff7a2a : 0xd8d0c0;
      this.particles.emit(m.x, m.height * 0.6, m.z, heavy ? 18 : 10, color, { speed: heavy ? 3.5 : 2.5, life: 0.5 });
      this.audio.hit(this.pan(m.x, m.z), heavy || kind === 'bat' || kind === 'sword');
    }
    this.hitStop = heavy ? 0.09 : 0.05;
    this.shake = Math.max(this.shake, heavy ? 0.45 : 0.25);
    vibrate(heavy ? 60 : 30);
    if (this.rng.next() < this.heroK.wear && this.inv.wear()) {
      this.ui.toast(`Your ${w.name} broke!`);
      this.audio.hit(0, true);
    }
    if (killed) vibrate(60);
  }

  private monsterHitsPlayer(m: Monster, dmg: number, info?: HitInfo, target?: string): void {
    // co-op host: the blow landed on a teammate; their phone works out the damage
    if (target && this.isHost) {
      this.coop!.sendHurt(target, dmg, m.x, m.z, info, m.def.name);
      return;
    }
    this.takeMonsterHit(dmg, m, m.def.name, info);
  }

  private takeMonsterHit(dmg: number, m: { x: number; z: number }, name: string, info?: HitInfo): void {
    const p = this.player;
    // a raised shield stops bolts, webs and curses from the front
    if (info?.projectile && this.inv.shield && info.from && Math.abs(angleTo(p, info.from.x, info.from.z)) < Math.PI / 3) {
      this.hurtPlayer(dmg * 0.3 * DIFFICULTY[this.difficulty].monsterDamage, info.from);
      this.ui.toast('Blocked by your shield');
      return;
    }
    const before = p.health;
    this.hurtPlayer(dmg * DIFFICULTY[this.difficulty].monsterDamage, info?.from ?? m);
    if (p.health >= before || !p.alive) return;
    if (info?.slow) {
      p.slow(info.slow.k, info.slow.seconds);
      this.ui.toast(info.projectile === 'web' ? 'Webbed! You can barely move' : `The ${name.toLowerCase()} holds you!`);
    }
    if (info?.drain) {
      p.stamina = Math.max(0, p.stamina - info.drain);
      this.flashScreen('#7a3aff', 0.35);
      this.tip('curse', "The witch's curse drains your stamina. Rush her while she casts; she vanishes when you get close.");
    }
    if (info?.projectile === 'bolt') this.tip('archer', 'Archers show a red line before they shoot: step out of it, or raise a shield.');
  }

  /** Something leapt at you from the dark: a stinger, a flash, a shake (§15 horror). */
  private jumpscare(m: Monster): void {
    if (this.state !== 'play') return;
    this.audio.stinger();
    this.flashScreen('#ffffff', 0.25);
    this.shake = Math.max(this.shake, 0.9);
    vibrate([60, 40, 160]);
    if (m.kind === 'spider') this.tip('spider', 'Cave spiders hide on the ceiling. Fire scares them, and they break easily.');
  }

  private hurtPlayer(amount: number, from: Monster | { x: number; z: number } | null, crush = false): void {
    const p = this.player;
    if (!p.alive || this.state !== 'play') return;
    if (p.invulnerable > 0 && !crush) return;
    if (this.stoneT > 0 && !crush) {
      this.floatAt(p.x - Math.sin(p.yaw) * 1.5, 1.6, p.z - Math.cos(p.yaw) * 1.5, 'IMMUNE', 'immune');
      this.audio.hit(0, true);
      return;
    }
    if (!crush) {
      // Leather Vest and a raised Wooden Shield (§9.5): the shield only covers the front, and not mid-swing
      const shield = this.inv.shield;
      const frontal = !!from && Math.abs(angleTo(p, from.x, from.z)) < Math.PI / 3 && !this.swing;
      const r = armorDamage(amount, { vest: this.inv.armor, shield: shield?.charge ?? 0, frontal });
      amount = r.taken;
      this.inv.armor = Math.max(0, this.inv.armor - r.vestUsed);
      if (r.vestUsed > 0 && this.inv.armor === 0) this.ui.toast('Your vest is torn to shreds');
      if (shield && r.shieldUsed > 0) {
        shield.charge = Math.max(0, (shield.charge ?? 0) - r.shieldUsed);
        this.audio.hit(0, true);
        if (shield.charge <= 0) {
          this.inv.clearSlot(this.inv.pack.indexOf(shield));
          this.ui.toast('Your shield splintered!');
        }
      }
    }
    if (!crush) amount *= this.heroK.taken;
    p.health -= amount;
    this.sinceHurt = 0;
    // Invincibility: a short safe window after each hit
    if (!crush && this.heroK.hitGrace > 0) p.invulnerable = Math.max(p.invulnerable, 0.2 + this.heroK.hitGrace);
    this.ui.hud.damage(amount, from ? angleTo(p, from.x, from.z) : null);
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
    p.health = 0;
    if (this.secondWind || (this.inCoop && this.coop!.anyMateAlive && this.downed <= 0)) this.goDown();
    else this.die();
  }

  /**
   * Second Wind (§8.3), once per floor: at 0 HP you are downed for 10 s and can heal yourself with
   * a Medkit or Herbs. With nothing to heal with, it ends after a short moment.
   */
  private goDown(): void {
    const p = this.player;
    this.secondWind = false;
    this.cancelInput();
    this.swing = null;
    this.heals = [];
    const canHeal = this.inv.pack.some((s) => s?.kind === 'medkit' || s?.kind === 'herbs');
    const team = this.inCoop && this.coop!.anyMateAlive;
    this.downed = team ? COOP_DOWNED : canHeal ? SECOND_WIND.downedSeconds : 2.5;
    this.downedShown = -1;
    this.avatar.die();
    this.audio.setRumble(0);
    vibrate([200, 80, 200]);
    // the monsters around you back off and lose interest while you lie still
    for (const m of this.monsters.list) {
      const d = Math.hypot(m.x - p.x, m.z - p.z);
      if (m.alive && d < 5) this.monsters.damage(m, 0, 'blunt', p.x, p.z, 3);
    }
    if (team) {
      this.coop!.say('I am down! Revive me!', 'ping');
      this.ui.hud.showBanner('DOWNED', 'A teammate can revive you · or use a Medkit or Herbs', 3);
    } else if (!canHeal) this.ui.hud.showBanner('DOWNED', 'Nothing to heal with…', 2.5);
  }

  private updateDowned(dt: number): void {
    if (this.downed <= 0) return;
    this.downed -= dt;
    const left = Math.max(0, Math.ceil(this.downed));
    if (left !== this.downedShown && this.inCoop) {
      this.downedShown = left;
      this.ui.hud.showBanner('DOWNED', `Waiting for a teammate to revive you · ${left}`, 1.2);
    } else if (left !== this.downedShown && this.inv.pack.some((s) => s?.kind === 'medkit' || s?.kind === 'herbs')) {
      this.downedShown = left;
      this.ui.hud.showBanner('DOWNED', `Tap a Medkit or Herbs slot to get up · ${left}`, 1.2);
    }
    if (this.downed <= 0) {
      this.downed = 0;
      this.die();
    }
  }

  /** Get back up from Second Wind with this much health. */
  private getUp(health: number): void {
    const p = this.player;
    this.downed = 0;
    p.health = health;
    p.invulnerable = SECOND_WIND.invulnerable;
    p.stamina = Math.max(p.stamina, 50);
    p.exhausted = false;
    this.avatar.revive();
    this.avatar.setWeapon(this.inv.weapon);
    this.ui.hud.showBanner('SECOND WIND', 'You get back up. Next time there is no mercy.', 3);
    vibrate(80);
  }

  private die(): void {
    const p = this.player;
    if (this.state !== 'play') return;
    // the Phoenix Feather (solo): an automatic revive, once
    const feather = this.inv.find('phoenix');
    if (feather >= 0) {
      this.inv.takeOne(feather);
      this.downed = 0;
      p.health = PHOENIX.health;
      p.invulnerable = PHOENIX.invulnerable;
      p.stamina = p.staminaMax;
      p.exhausted = false;
      this.avatar.revive();
      this.avatar.setWeapon(this.inv.weapon);
      this.particles.emit(p.x, 1, p.z, 40, 0xff8a3a, { speed: 3, up: 3, life: 1.2, gravity: -1 });
      this.ui.hud.showBanner('THE PHOENIX FEATHER BURNS', 'You rise again', 3);
      this.audio.rune();
      vibrate([80, 40, 160]);
      return;
    }
    p.health = 0;
    this.downed = 0;
    this.state = 'dead';
    this.cancelInput();
    this.avatar.die();
    this.audio.setRumble(0);
    if (this.inCoop) {
      // co-op: watch your team; everyone is back on the next floor (or the team tries again)
      this.ui.hud.showBanner('YOU HAVE FALLEN', this.coop!.anyMateAlive ? 'Your team fights on. Reach the stairs together and you rise again.' : 'The whole team has fallen…', 4);
      return;
    }
    const retries = this.retries;
    if (retries === 0) {
      this.meta.clearRun();
      this.meta.bump('runs');
    }
    window.setTimeout(() => this.ui.onDeath({ floor: this.floorNo, retries, stats: { ...this.stats }, difficulty: this.difficulty }), 1600);
  }

  private monsterDied(m: Monster): void {
    if (m.killer && this.isHost) {
      // a teammate landed the killing blow: the experience and kill shards are theirs
      this.coop!.sendKill(m.killer, m);
      this.stats.kills++;
    } else this.killReward(m.kind, m.size, m.elite, m.title);
    this.monsterLoot(m);
  }

  /** Experience and skill points for a kill (yours, or reported by the co-op host). */
  killReward(kind: MonsterKind, size: number, elite: boolean, title = MONSTERS[kind].name): void {
    this.stats.kills++;
    this.meta.records.kills++;
    this.xp(killXp(kind, size, elite), title);
    // skill points come from fighting too (v0.6)
    const pts = addShards(this.hero, killShards(kind, size, elite));
    if (pts) {
      this.audio.levelUp();
      this.floatAt(this.player.x, 2.2, this.player.z, `+${pts} SKILL POINT`, 'skill', true);
      this.ui.hud.showBanner('SKILL POINT', 'Tap your hero portrait to spend it', 2.2);
    }
    this.ui.hud.shards(this.hero.shards ?? 0, KILL_SHARDS, this.hero.points);
  }

  private monsterLoot(m: Monster): void {
    // and sometimes something rare (v0.6)
    if (m.kind !== 'warden' && this.rng.next() < rareDropChance(m.size, m.elite) * this.heroK.drops) {
      const kind = this.rng.pick(RARE_DROP);
      this.items.add(kind, m.x + 0.4, m.z);
      this.floatAt(m.x, 1.6, m.z, `RARE: ${ITEMS[kind].name}`, 'rare', true);
      this.particles.emit(m.x, 0.8, m.z, 24, 0xc58bff, { speed: 2, up: 2, life: 1 });
    }
    if (m.kind === 'warden') return;
    if (m.elite) {
      // the guard of a Rune Vault always drops something good (§4.3)
      this.items.add(this.rng.pick(ELITE_LOOT), m.x, m.z);
      return;
    }
    // the rest sometimes drop something useful
    if (this.rng.next() < 0.22 * this.heroK.drops) this.items.add(this.rng.pick(DROP_LOOT), m.x, m.z);
  }

  /** During the warning, a player waiting on a sigil draws the monsters in (§5.4). */
  private updateCampers(dt: number): void {
    if (this.shiftPhase !== 'calm' || this.shiftTimer > SHIFT.bellAt) {
      this.campTimer = 0;
      return;
    }
    this.campTimer -= dt;
    if (this.campTimer > 0) return;
    this.campTimer = SHIFT.campCallEvery;
    const p = this.player;
    if (!p.alive || !this.onSigil(p.x, p.z)) return;
    const m = this.maze;
    this.monsters.hear(this.playerDist, SHIFT.campCallRadius, p.cellY * m.w + p.cellX, m);
  }

  private pan(x: number, z: number): number {
    return Math.max(-1, Math.min(1, angleTo(this.player, x, z) / -1.2));
  }

  private monsterSound(kind: MonsterSound, m: Monster): void {
    if (this.isHost) this.coop!.queueSound(kind, m.id);
    const d = Math.hypot(m.x - this.player.x, m.z - this.player.z);
    const steps = this.playerDist[m.cellY * this.floor.maze.w + m.cellX];
    // sound travels along corridors: use the path distance when it is longer
    const far = Math.max(d, steps >= 0 ? steps * CELL * 0.8 : d * 2);
    const vol = Math.max(0, 1 - far / 30);
    const pan = this.pan(m.x, m.z);
    if (kind === 'roar') {
      this.audio.growl(pan, Math.max(0.6, vol) * 1.8);
      this.shake = Math.max(this.shake, 0.5 * vol);
      vibrate(120);
    } else if (kind === 'growl') this.audio.growl(pan, vol * (m.kind === 'knight' || m.kind === 'warden' || m.size >= 1.7 ? 1.3 : 1));
    else if (kind === 'rattle') {
      if (m.def.model === 'spider') this.audio.hiss(pan, vol * 0.25);
      else if (m.def.model.startsWith('skel')) this.audio.rattle(pan, vol * 0.7, 2);
      else this.audio.footstep(false, true);
    } else if (kind === 'swing') this.audio.swing(m.kind === 'knight' || m.kind === 'brute' || m.size >= 1.7);
    else if (kind === 'hiss') this.audio.hiss(pan, vol);
    else if (kind === 'cackle') this.audio.cackle(pan, vol);
    else if (kind === 'moan') this.audio.moan(pan, vol);
    else if (kind === 'twang') this.audio.twang(pan, Math.max(vol, 0.3));
    else if (kind === 'squeal') this.audio.squeal(pan, vol);
    else if (kind === 'cast') this.audio.cast(pan, vol);
    else if (kind === 'blink') this.audio.whoosh(pan, vol);
    else if (kind === 'thud') {
      this.audio.thud(pan, vol * Math.min(1.5, m.size));
      if (m.size >= 1.7 && vol > 0.4) this.shake = Math.max(this.shake, 0.15 * vol);
    } else if (kind === 'pant') this.audio.pant(pan, vol);
    else {
      this.audio.rattle(pan, vol, 8);
      this.particles.emit(m.x, 0.8, m.z, 14, 0xc8c0b0, { speed: 2, life: 0.7 });
    }
  }

  // ---------- throwing (§9.3): hold Throw to aim with an arc preview, release to throw ----------

  /**
   * What the Throw button throws: the grenade or flare you picked by tapping its slot, else a
   * grenade, else a flare, else the fire stick in your hand.
   */
  get throwable(): ThrowKind | null {
    if (this.selectedThrow && this.inv.has(this.selectedThrow)) return this.selectedThrow;
    if (this.inv.has('grenade')) return 'grenade';
    if (this.inv.has('flare')) return 'flare';
    if (this.inv.weapon === 'firestick') return 'firestick';
    return null;
  }

  get isAiming(): boolean {
    return this.aiming !== null;
  }

  aimStart(): void {
    if (this.state !== 'play' || this.downed > 0 || !this.player.alive) return;
    const kind = this.throwable;
    if (!kind) {
      this.ui.toast('Nothing to throw: find a Grenade, a Flare or a Fire Stick');
      return;
    }
    this.attackDown = false;
    this.aiming = kind;
  }

  aimRelease(): void {
    const kind = this.aiming;
    this.aimCancel();
    if (!kind || this.state !== 'play' || this.downed > 0 || kind !== this.throwable) return;
    if (kind === 'grenade' || kind === 'flare') {
      const slot = this.inv.find(kind);
      if (slot < 0) return;
      this.inv.takeOne(slot);
    } else {
      // the fire stick leaves your hand for good (§9.2: "throw once")
      this.inv.unequip();
      this.avatar.setWeapon('fists');
      this.vm.setWeapon('fists');
    }
    this.launch(kind);
  }

  aimCancel(): void {
    this.aiming = null;
    this.arc.visible = this.arcRing.visible = false;
  }

  /** Start position and velocity of a throw, with a 10° aim assist toward monsters (§10). */
  private throwStart(): Thrown {
    const p = this.player;
    const dir = this.tmpV;
    this.camera.getWorldDirection(dir);
    let yaw = Math.atan2(dir.x, dir.z);
    const flat = Math.hypot(dir.x, dir.z) || 1;
    let best = ((THROW.aimAssistDeg * Math.PI) / 180) as number;
    let turn = 0;
    for (const m of this.monsters.list) {
      if (!m.alive) continue;
      const dx = m.x - p.x;
      const dz = m.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > THROW.aimAssistRange || d < 1) continue;
      let a = Math.atan2(dx, dz) - yaw;
      while (a > Math.PI) a -= Math.PI * 2;
      while (a < -Math.PI) a += Math.PI * 2;
      if (Math.abs(a) >= best) continue;
      if (raycastWalls(this.maze, p.x, p.z, dx / d, dz / d, d) < d - 0.3) continue;
      best = Math.abs(a);
      turn = a;
    }
    yaw += turn;
    const sx = Math.sin(yaw) * flat;
    const sz = Math.cos(yaw) * flat;
    return {
      kind: 'grenade',
      x: p.x + sx * 0.6,
      y: 1.5,
      z: p.z + sz * 0.6,
      vx: sx * GRENADE.throwSpeed + p.vx * 0.5,
      vy: dir.y * GRENADE.throwSpeed + 3.5,
      vz: sz * GRENADE.throwSpeed + p.vz * 0.5,
      fuse: GRENADE.fuse,
      acc: 0,
      landed: false,
      mesh: null,
    };
  }

  /** One fixed physics step for something thrown: gravity, wall and floor bounces. */
  private stepThrown(t: Thrown): void {
    const h = THROW_STEP;
    t.vy -= 16 * h;
    t.x += t.vx * h;
    t.y += t.vy * h;
    t.z += t.vz * h;
    const pos = { x: t.x, z: t.z };
    if (resolveCircle(this.maze, pos, 0.12)) {
      // bounce off the wall we were pushed out of
      const nx = pos.x - t.x;
      const nz = pos.z - t.z;
      const nl = Math.hypot(nx, nz) || 1;
      const vn = (t.vx * nx + t.vz * nz) / nl;
      if (vn < 0) {
        t.vx -= (1.6 * vn * nx) / nl;
        t.vz -= (1.6 * vn * nz) / nl;
      }
      t.x = pos.x;
      t.z = pos.z;
    }
    if (t.y < 0.1) {
      t.y = 0.1;
      t.landed = true;
      t.vy = Math.abs(t.vy) * 0.35;
      t.vx *= 0.7;
      t.vz *= 0.7;
    }
    if (t.y > WALL_H - 0.2) {
      t.y = WALL_H - 0.2;
      t.vy = -Math.abs(t.vy) * 0.4;
    }
  }

  /** Draw the arc the throw will follow, and a ring as big as its effect where it ends. */
  private updateAim(): void {
    if (!this.aiming) return;
    if (this.aiming !== this.throwable || this.downed > 0) {
      this.aimCancel();
      return;
    }
    const t = this.throwStart();
    const grenade = this.aiming === 'grenade';
    const flare = this.aiming === 'flare';
    const pos = this.arc.geometry.getAttribute('position') as THREE.BufferAttribute;
    const steps = Math.round((grenade ? GRENADE.fuse : 2.5) / THROW_STEP);
    const every = Math.ceil(steps / ARC_POINTS);
    let n = 0;
    for (let i = 0; i < steps; i++) {
      this.stepThrown(t);
      if (i >= 6 && i % every === 0 && n < ARC_POINTS) pos.setXYZ(n++, t.x, t.y, t.z);
      if (!grenade && t.landed) break;
    }
    if (n < ARC_POINTS) pos.setXYZ(n++, t.x, t.y, t.z);
    pos.needsUpdate = true;
    this.arc.geometry.setDrawRange(0, n);
    this.arc.visible = true;
    const r = grenade ? GRENADE.radius : flare ? 1.2 : FIRE_STICK.pool.radius;
    this.arcRing.position.set(t.x, 0.06, t.z);
    this.arcRing.scale.setScalar(r);
    (this.arcRing.material as THREE.MeshBasicMaterial).color.setHex(grenade ? 0xffa050 : flare ? FLARE_COLOR : FIRE_POOL_COLOR);
    this.arcRing.visible = true;
  }

  private launch(kind: ThrowKind): void {
    const t = this.throwStart();
    t.kind = kind;
    t.fuse = kind === 'grenade' ? GRENADE.fuse : 0;
    t.mesh = this.art.mesh(kind);
    t.mesh.position.set(t.x, t.y, t.z);
    this.scene.add(t.mesh);
    this.thrown.push(t);
    this.avatar.oneShot('throw', 0.5);
    this.audio.swing(false);
  }

  private updateThrown(dt: number): void {
    for (const t of this.thrown) {
      t.acc += dt;
      while (t.acc >= THROW_STEP && !t.mesh?.userData.gone) {
        t.acc -= THROW_STEP;
        this.stepThrown(t);
        if (t.kind === 'grenade') {
          t.fuse -= THROW_STEP;
          if (t.fuse <= 0) this.explode(t);
        } else {
          t.fuse += THROW_STEP;
          // a flare rolls a little before it settles; a fire stick lights up where it lands
          if ((t.landed && (t.kind !== 'flare' || Math.hypot(t.vx, t.vz) < 1.5)) || t.fuse > 4) this.ignite(t);
        }
      }
      if (t.mesh && !t.mesh.userData.gone) {
        t.mesh.position.set(t.x, t.y, t.z);
        t.mesh.rotation.x += dt * 8;
      }
    }
    this.thrown = this.thrown.filter((t) => t.mesh && !t.mesh.userData.gone);
  }

  private removeThrown(t: Thrown): void {
    if (!t.mesh) return;
    t.mesh.userData.gone = true;
    t.mesh.removeFromParent();
    this.art.release(t.mesh);
  }

  private removePool(f: FirePool): void {
    f.glow.removeFromParent();
    f.glow.material.dispose();
    if (f.mesh) {
      f.mesh.removeFromParent();
      this.art.release(f.mesh);
    }
  }

  private clearThrown(): void {
    this.thrown.forEach((t) => this.removeThrown(t));
    this.thrown = [];
    this.pools.forEach((f) => this.removePool(f));
    this.pools = [];
    this.poolSlot = -1;
  }

  /** A thrown fire stick lands and burns for 5 s (§9.2); a flare lies burning red for 30 s (§9.3). */
  private ignite(t: Thrown): void {
    this.removeThrown(t);
    const flare = t.kind === 'flare';
    const glow = this.art.glow(flare ? FLARE_COLOR : FIRE_POOL_COLOR, flare ? 1.8 : 2.6);
    glow.material.fog = false;
    glow.position.set(t.x, flare ? 0.3 : 0.5, t.z);
    this.scene.add(glow);
    let mesh: THREE.Object3D | null = null;
    if (flare) {
      mesh = this.art.mesh('flare');
      mesh.rotation.set(0, Math.random() * 6, Math.PI / 2);
      mesh.position.set(t.x, 0.04, t.z);
      this.scene.add(mesh);
    }
    this.pools.push({
      kind: flare ? 'flare' : 'fire',
      x: t.x,
      z: t.z,
      t: flare ? FLARE.seconds : FIRE_STICK.pool.seconds,
      emit: 0,
      light: flare ? FLARE.light : FIRE_STICK.pool.light,
      glow,
      mesh,
    });
    this.audio.hit(this.pan(t.x, t.z), false);
    this.lastPlayerCell = -1; // re-pick light slots: the fire takes one
  }

  private updatePools(dt: number): void {
    if (!this.pools.length) return;
    const burn = WEAPONS.firestick.burn!;
    for (const f of this.pools) {
      f.t -= dt;
      f.emit -= dt;
      const flare = f.kind === 'flare';
      if (f.emit <= 0) {
        f.emit = flare ? 0.05 : 0.07;
        if (flare) this.particles.emit(f.x, 0.12, f.z, 1, 0xff5a3a, { speed: 0.5, up: 1.6, life: 0.7, gravity: -0.5 });
        else {
          const r = FIRE_STICK.pool.radius * 0.6;
          this.particles.emit(f.x + (Math.random() - 0.5) * r, 0.15, f.z + (Math.random() - 0.5) * r, 2, 0xff8a2a, { speed: 0.6, up: 2.2, life: 0.6, gravity: -1.5 });
        }
      }
      const fade = Math.min(1, f.t / 0.8);
      f.glow.scale.setScalar(((flare ? 1.6 : 2.2) + Math.sin(this.time * (flare ? 21 : 13) + f.x) * 0.25) * fade);
      if (!flare) {
        for (const m of this.monsters.list) {
          if (m.alive && Math.hypot(m.x - f.x, m.z - f.z) < FIRE_STICK.pool.radius + m.radius) this.monsters.ignite(m, burn.dps, burn.seconds);
        }
      }
      if (f.t <= 0) this.removePool(f);
    }
    const before = this.pools.length;
    this.pools = this.pools.filter((f) => f.t > 0);
    if (this.pools.length !== before) this.lastPlayerCell = -1;
  }

  private explode(t: Thrown): void {
    this.removeThrown(t);
    this.audio.boom();
    this.glowBoost = 1.2;
    this.flash = 1;
    const p = this.player;
    const dp = Math.hypot(p.x - t.x, p.z - t.z);
    this.shake = Math.max(this.shake, Math.max(0.4, 1.6 - dp / 10));
    vibrate(200);
    this.particles.emit(t.x, t.y + 0.3, t.z, 40, 0xff8a2a, { speed: 6, life: 0.8, gravity: 4 });
    this.particles.emit(t.x, t.y + 0.3, t.z, 20, 0x6e7073, { speed: 3, life: 1.4, gravity: 1 });
    // damage falls off with distance, and walls block it (§9.3)
    const hits = (x: number, z: number) => {
      const d = Math.hypot(x - t.x, z - t.z);
      if (d > 0.2 && raycastWalls(this.maze, t.x, t.z, (x - t.x) / d, (z - t.z) / d, d) < d - 0.3) return 0;
      return grenadeDamage(d);
    };
    for (const m of this.monsters.list) {
      const dmg = hits(m.x, m.z);
      if (dmg > 0 && m.alive) this.monsters.damage(m, dmg, 'explosive', t.x, t.z, 2.5);
    }
    const self = hits(p.x, p.z);
    if (self > 0) this.hurtPlayer(self * 0.5, { x: t.x, z: t.z });
    // blow a hole in the nearest wall until the next Shift (§9.3), not while walls are moving
    if (this.shiftPhase === 'calm') this.breachWall(t.x, t.z);
    // everyone hears it
    const m = this.floor.maze;
    const cell = Math.floor(t.z / CELL) * m.w + Math.floor(t.x / CELL);
    const field = bfs(this.maze, [cell]);
    this.hear(field, PLAYER.noiseGrenade, cell);
  }

  /** Break the interior wall nearest the blast if its surface is within 1 m (§9.3). */
  private breachWall(x: number, z: number, fromNet = false): void {
    const m = this.floor.maze;
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(z / CELL);
    let best: { xx: number; yy: number; d: Dir; dist: number } | null = null;
    for (let yy = cy - 1; yy <= cy + 1; yy++) {
      for (let xx = cx - 1; xx <= cx + 1; xx++) {
        if (!inBounds(m, xx, yy)) continue;
        for (const d of [1, 2] as Dir[]) {
          if (!hasWall(m, xx, yy, d) || isLocked(m, this.floor.locks, xx, yy, d)) continue;
          if (!inBounds(m, xx + DX[d], yy + DY[d])) continue;
          // distance from the blast to the wall's surface (the wall is a WALL_T thick slab along one cell edge)
          const east = d === 1;
          const across = east ? Math.abs(x - (xx + 1) * CELL) : Math.abs(z - (yy + 1) * CELL);
          const along = east ? Math.abs(z - (yy + 0.5) * CELL) : Math.abs(x - (xx + 0.5) * CELL);
          const dist = Math.hypot(Math.max(0, across - WALL_T / 2), Math.max(0, along - CELL / 2));
          if (dist <= GRENADE.breachRadius && (!best || dist < best.dist)) best = { xx, yy, d, dist };
        }
      }
    }
    if (!best) return;
    const { xx, yy, d } = best;
    setWall(m, xx, yy, d, false);
    this.view!.breach(m, xx, yy, d);
    const wx = d === 1 ? (xx + 1) * CELL : (xx + 0.5) * CELL;
    const wz = d === 1 ? (yy + 0.5) * CELL : (yy + 1) * CELL;
    this.particles.emit(wx, 1.5, wz, 24, 0x86888b, { speed: 3, life: 1.2, gravity: 8, spread: 1.5 });
    this.mask.setMaze(m);
    this.monsters.mazeChanged(m);
    this.flowDirty = true;
    this.lastPlayerCell = -1;
    this.guideKey = '';
    this.minimap!.refresh();
    this.ui.toast('The blast broke through a wall!');
    if (this.isHost) this.coop!.mazeChanged();
    if (!fromNet && this.inCoop) this.coop!.breach(x, z);
  }

  // ---------- items, altar, exit ----------

  private updateInteraction(): void {
    const p = this.player;
    this.interaction = null;
    let label: string | null = null;
    if (this.downed > 0 || !p.alive) {
      this.ui.hud.action(null);
      return;
    }

    const mate = this.inCoop ? this.coop!.downedNear(p.x, p.z, 2) : null;
    if (mate) {
      label = `Revive ${mate.name} ✚`;
      this.interaction = () => {
        this.coop!.revive(mate.id);
        mate.down = false;
        this.avatar.oneShot('interact', 0.6);
        this.audio.rune();
        this.xp(15, 'revived a teammate');
        this.ui.toast(`You pulled ${mate.name} back up`);
      };
    } else if (this.exit && Math.hypot(p.x - this.exit.x, p.z - this.exit.z) < 1.8) {
      label = this.inCoop ? 'Descend with the team ▼' : 'Descend ▼';
      this.interaction = () => (this.isGuest ? this.coop!.descend() : this.isHost ? this.teamDescend() : this.descend());
    } else if (this.altar && Math.hypot(p.x - this.altar.x, p.z - this.altar.z) < 2.7 && this.inv.runes > 0) {
      label = `Place rune${this.inv.runes > 1 ? 's' : ''} ◆`;
      this.interaction = () => this.placeRunes();
    } else if (this.nearSconce() >= 0 && (this.inv.torch < TORCH_BURN * 0.6 || (this.inv.spareTorches < 1 && this.inv.hasRoom('torch')))) {
      const i = this.nearSconce();
      label = this.inv.torch < TORCH_BURN * 0.6 ? 'Take torch from wall' : 'Take spare torch';
      this.interaction = () => this.takeSconce(i);
      this.tip('sconce', 'Wall sconces hold torches. Take one when yours runs low; the wall relights after the next Shift.');
    } else if (this.opening) {
      label = `Opening… ${Math.round((this.opening.progress / CHEST.openSeconds) * 100)}%`;
      this.interaction = () => (this.opening = null);
    } else {
      const chest = this.chests.nearest(p.x, p.z, 1.9);
      const it = this.items.nearest(p.x, p.z, 1.5);
      if (chest && (!it || Math.hypot(chest.x - p.x, chest.z - p.z) < Math.hypot(it.x - p.x, it.z - p.z))) {
        label = 'Open chest';
        this.interaction = () => this.startOpening(chest);
        this.tip('chest', 'A stone chest: opening it takes 2 seconds and makes noise.');
      } else if (it) {
        const def = ITEMS[it.kind];
        if (def.slot === 'instant') {
          const why = this.instantBlocked(it.kind);
          if (!why) this.pickUp(it);
          else label = why;
        } else if (def.slot === 'weapon') {
          if (this.inv.weapon === 'fists') this.pickUp(it);
          else {
            label = this.inv.hasRoom(it.kind) ? `Take ${def.name}` : `Swap: ${def.name}`;
            this.interaction = () => this.pickUp(it);
          }
        } else if (this.inv.hasRoom(it.kind)) this.pickUp(it);
        else {
          label = `${def.icon} Backpack full`;
          this.interaction = () => this.ui.toast('Backpack full: hold a slot to drop something');
        }
      }
    }
    this.ui.hud.action(label);
  }

  /** A burning wall sconce within reach, or -1. */
  private nearSconce(): number {
    const p = this.player;
    const sc = this.view?.sconces ?? [];
    for (let i = 0; i < sc.length; i++) {
      if (!this.view!.isSconceLit(i)) continue;
      if (Math.hypot(sc[i].flame.x - p.x, sc[i].flame.z - p.z) < 1.9) return i;
    }
    return -1;
  }

  private takeSconce(i: number): void {
    const view = this.view!;
    if (this.inv.torch < TORCH_BURN * 0.6) {
      this.inv.torch = TORCH_BURN;
      this.inv.torchUp = true;
      this.ui.toast('🕯 You take the torch from the wall: 6 minutes of light');
    } else if (this.inv.addToPack('torch', 1)) this.ui.toast('🕯 Spare torch taken from the wall');
    else return;
    view.setSconceDark(i, true);
    this.lastPlayerCell = -1;
    const f = view.sconces[i].flame;
    this.particles.emit(f.x, f.y, f.z, 12, 0xffb060, { speed: 1.2, life: 0.5 });
    this.avatar.oneShot('interact', 0.5);
    this.audio.pickup();
  }

  /** Why an instant item is left lying (null = take it now). */
  private instantBlocked(kind: ItemKind): string | null {
    if (kind === 'satchel' && this.inv.satchel) return '🎒 You already have a satchel';
    if (kind === 'vest' && this.inv.armor >= 120) return '🧥 Your vest is still good';
    return null;
  }

  /** The Interact button or E key. */
  interact(): void {
    this.interaction?.();
  }

  private startOpening(c: Chest): void {
    this.opening = c;
    c.progress = 0;
    this.avatar.oneShot('interact', CHEST.openSeconds);
    // prying a stone lid makes noise (§4.3)
    this.makeNoise(CHEST.noise);
    this.audio.rattle(0, 0.6, 4);
  }

  private updateOpening(dt: number): void {
    const c = this.opening;
    if (!c) return;
    const p = this.player;
    if (Math.hypot(c.x - p.x, c.z - p.z) > 2.3 || this.downed > 0 || this.swing) {
      c.progress = 0;
      this.opening = null;
      return;
    }
    c.progress += dt;
    if (c.progress < CHEST.openSeconds) return;
    c.opened = true;
    this.opening = null;
    this.stats.chests++;
    this.xp(XP.chest, 'chest');
    this.meta.bump('chestsOpened');
    this.audio.pickup();
    this.ui.toast('The chest is open');
    // co-op guest: the host puts the loot down
    if (this.isGuest) this.coop!.toHost({ t: 'chest', cell: c.cell, x: p.x, z: p.z });
    else this.chestLoot(c, p.x, p.z);
  }

  /** 2 items of Uncommon tier or better, set down in front of the chest (facing whoever opened it). */
  private chestLoot(c: Chest, px: number, pz: number): void {
    const dx = px - c.x;
    const dz = pz - c.z;
    const d = Math.hypot(dx, dz) || 1;
    for (let i = 0; i < CHEST.items; i++) {
      const kind = rollItem(this.rng, { minTier: 'uncommon', rare: DIFFICULTY[this.difficulty].rare + 5, exclude: this.inv.satchel ? ['satchel'] : [] });
      const side = (i - 0.5) * 0.9;
      this.items.add(kind, c.x + (dx / d) * 0.9 - (dz / d) * side, c.z + (dz / d) * 0.9 + (dx / d) * side, { touched: true });
    }
    this.particles.emit(c.x, 0.8, c.z, 16, 0xe9c46a, { speed: 1.5, up: 1.5, life: 1, gravity: -0.5 });
  }

  private pickUp(it: WorldItem): void {
    // co-op guest: ask the host first (two players must not take the same item)
    if (this.isGuest) {
      this.coop!.requestItem(it.id, this.time);
      return;
    }
    if (this.takeItem(it)) this.items.remove(it);
  }

  /** Put a picked-up item where it belongs. False if there was no room after all. */
  private takeItem(it: { kind: ItemKind; count: number; durability?: number; charge?: number }): boolean {
    const def = ITEMS[it.kind];
    const p = this.player;
    if (def.slot === 'instant') {
      switch (it.kind) {
        case 'satchel':
          this.inv.addSatchel();
          this.ui.hud.showBanner('SATCHEL', 'Two more backpack slots for the rest of this run', 3);
          break;
        case 'vest':
          this.inv.wearVest();
          this.ui.toast('🧥 Leather Vest: −20% damage');
          break;
        case 'lore': {
          const text = LORE[Math.min(LORE.length, this.floorNo) - 1];
          this.meta.addLore(this.floorNo);
          this.ui.hud.showBanner('LORE STONE', text, 7);
          this.audio.rune();
          break;
        }
      }
    } else if (def.slot === 'weapon') {
      const dur = it.durability ?? WEAPONS[it.kind as WeaponKind].durability;
      if (this.inv.weapon !== 'fists' && this.inv.addToPack(it.kind, 1, dur)) {
        // a second weapon goes into the backpack: tap it there to switch
        this.ui.toast(`${def.name} stored in your backpack · tap it to switch weapons`);
        this.ui.hud.flashSlot(this.inv.pack.findIndex((s) => s?.kind === it.kind));
        this.tip('weapon-swap', 'Tap a weapon in your backpack to switch to it. Tap your weapon slot to put it away.');
      } else {
        const old = this.inv.equip(it.kind as WeaponKind, dur);
        if (old) this.dropWorld(old.kind as ItemKind, p.x + Math.sin(p.yaw) * 0.6, p.z + Math.cos(p.yaw) * 0.6, { durability: old.durability });
        this.ui.toast(`${def.icon} ${def.name} · ${def.hint}`);
        this.ui.hud.flashSlot(-1);
      }
    } else {
      if (!this.inv.addToPack(it.kind, it.count, it.charge)) return false;
      this.ui.hud.flashSlot(this.inv.pack.findIndex((s) => s?.kind === it.kind));
      if (it.kind === 'torch' && this.inv.torch <= 0) {
        this.inv.lightSpare();
        this.ui.toast('🕯 A torch! You light it at once');
      }
      if (it.kind === 'rune') {
        this.audio.rune();
        this.xp(XP.runeFound, 'Rune Stone');
        const total = this.inv.runes + this.runesPlaced;
        this.ui.hud.showBanner('RUNE STONE', `${total} of 3 found — bring ${total > 1 ? 'them' : 'it'} to the altar in the middle`, 3);
      } else this.ui.toast(`${def.icon} ${def.name} · ${def.hint}`);
    }
    if (it.kind !== 'rune' && it.kind !== 'lore') this.audio.pickup();
    this.avatar.oneShot('pickup', 0.45);
    this.updateObjective();
    return true;
  }

  /** Set an item down in the world (a co-op guest asks the host to). */
  private dropWorld(kind: ItemKind, x: number, z: number, o: { count?: number; durability?: number; charge?: number } = {}): void {
    if (this.isGuest) this.coop!.toHost({ t: 'drop', kind, x, z, c: o.count ?? 1, du: o.durability ?? -1, ch: o.charge ?? -1 });
    else this.items.add(kind, x, z, { ...o, touched: true });
  }

  private placeRunes(): void {
    const n = this.inv.takeRunes();
    if (!n) return;
    this.xp(XP.runesPlaced * n, 'runes placed');
    if (this.isGuest) {
      // the host counts the runes; the altar lights up when its word comes back
      this.coop!.toHost({ t: 'place', n });
      this.avatar.oneShot('interact', 0.6);
      return;
    }
    this.runesArrive(n);
  }

  /** Runes set into the altar (by you, or by a teammate in co-op). */
  private runesArrive(n: number): void {
    n = Math.min(n, 3 - this.runesPlaced);
    if (n <= 0) return;
    this.runesPlaced += n;
    // the runes fly from the hand of whoever stands at the altar (you, or a teammate)
    const altar = this.altar!;
    let from: { x: number; z: number } | null = null;
    let best = 5;
    const consider = (x: number, z: number) => {
      const d = Math.hypot(x - altar.x, z - altar.z);
      if (d < best) {
        best = d;
        from = { x, z };
      }
    };
    consider(this.player.x, this.player.z);
    if (this.inCoop) for (const m of this.coop!.mates.values()) consider(m.x, m.z);
    const f = from as { x: number; z: number } | null;
    altar.place(n, f ? new THREE.Vector3(f.x, 1.3, f.z) : undefined);
    this.audio.pickup();
    this.avatar.oneShot('interact', 0.6);
    if (this.runesPlaced >= 3) {
      // don't make the player wait long for that Shift
      if (this.shiftPhase === 'calm' && this.shiftTimer > RUNES_DONE_SHIFT_SECONDS && !this.isGuest) {
        this.shiftTimer = RUNES_DONE_SHIFT_SECONDS;
        this.resetShiftFlags();
      }
    } else this.ui.hud.showBanner(`${this.runesPlaced} OF 3 RUNES PLACED`, 'Find the rest in the dead ends of the labyrinth', 3);
    this.updateObjective();
  }

  /** A rune settled into its obelisk: a chime, a burst of blue sparks, a small jolt. */
  private runeSeated(x: number, y: number, z: number): void {
    this.audio.rune();
    this.particles.emit(x, y, z, 26, 0x8fb4ff, { speed: 2.4, life: 0.9, gravity: -0.6 });
    this.particles.emit(x, y, z, 10, 0xffffff, { speed: 1.2, life: 0.5 });
    if (Math.hypot(x - this.player.x, z - this.player.z) < 14) {
      this.shake = Math.max(this.shake, 0.22);
      vibrate(40);
    }
  }

  /** All three runes are in: the altar wakes (light, sound, a rumble through the floor). */
  private altarAwakens(): void {
    const a = this.altar!;
    this.audio.levelUp();
    window.setTimeout(() => this.audio.slam(), 900);
    const near = Math.hypot(a.x - this.player.x, a.z - this.player.z) < 20;
    if (near) {
      this.flashScreen('#9fc0ff', 0.35);
      this.shake = Math.max(this.shake, 0.6);
      window.setTimeout(() => (this.shake = Math.max(this.shake, 1)), 900);
    }
    this.particles.emit(a.x, 2.2, a.z, 60, 0x9fc0ff, { speed: 4, up: 3, life: 1.6, gravity: -0.4 });
    window.setTimeout(() => this.particles.emit(a.x, 0.3, a.z, 50, 0xbcd4ff, { speed: 6, up: 0.5, life: 1.2, gravity: 1, spread: 1 }), 900);
    vibrate([100, 60, 100, 60, 300]);
    this.ui.hud.showBanner('THE ALTAR AWAKENS', 'The next Shift will open the way down', 4.5);
  }

  /** Tap a backpack slot: use it. */
  useSlot(index: number): void {
    if (this.state !== 'play') return;
    const s = this.inv.pack[index];
    if (!s) return;
    const p = this.player;
    if (this.downed > 0 && s.kind !== 'medkit' && s.kind !== 'herbs') {
      this.ui.toast('You are down: only a Medkit or Herbs can help now');
      return;
    }
    if (ITEMS[s.kind].slot === 'weapon') {
      if (this.swing) return;
      this.inv.equipFromPack(index);
      this.ui.toast(`${WEAPONS[this.inv.weapon].name} in hand`);
      this.ui.hud.flashSlot(-1);
      this.audio.hit(0, false);
      return;
    }
    switch (s.kind) {
      case 'torch':
        if (this.inv.torch >= TORCH_BURN * 0.85 && this.inv.torchUp) {
          this.ui.toast('Your torch is still burning well. The spare lights itself when it goes out.');
          return;
        }
        this.inv.lightSpare();
        this.particles.emit(p.x, 1.2, p.z, 10, 0xffb060, { speed: 1.5, life: 0.4 });
        this.ui.toast('🕯 Fresh torch lit: 6 minutes of light');
        this.audio.hit(0, false);
        break;
      case 'medkit':
      case 'herbs': {
        const heal = HEALS[s.kind];
        if (this.downed > 0) {
          // Second Wind: get up with what the item gives (§8.3)
          this.inv.takeOne(index);
          this.getUp(heal.amount);
          this.audio.pickup();
          break;
        }
        if (p.health >= p.maxHealth) {
          this.ui.toast('Already at full health');
          return;
        }
        this.inv.takeOne(index);
        // healing works over time (§9.6): Medkit 60 over 2 s, Herbs 20 over 5 s
        const amount = heal.amount * this.heroK.heal;
        this.heals.push({ left: amount, rate: amount / heal.seconds });
        this.avatar.oneShot('use', 0.6);
        this.audio.pickup();
        break;
      }
      case 'grenade':
      case 'flare':
        // the first tap readies it for the Throw button; tapping the ready one throws it straight ahead
        if (this.throwable !== s.kind) {
          this.selectedThrow = s.kind;
          this.ui.toast(`${ITEMS[s.kind].icon} ${ITEMS[s.kind].name} ready: hold the throw button to aim, or tap again to throw`);
        } else {
          this.inv.takeOne(index);
          this.launch(s.kind);
        }
        break;
      case 'flint':
        if (this.inv.torch >= TORCH_BURN - 1) {
          this.ui.toast('Your torch is burning fine');
          return;
        }
        this.inv.takeOne(index);
        this.inv.torch = TORCH_BURN;
        this.particles.emit(p.x, 1.2, p.z, 14, 0xffd080, { speed: 2, life: 0.4 });
        this.audio.hit(0, false);
        this.ui.toast('✨ Torch relit with flint');
        break;
      case 'goggles':
        if (this.inv.gogglesSlot === index) {
          this.inv.gogglesSlot = -1;
          this.ui.toast('Goggles off: torch back in hand');
        } else {
          this.inv.gogglesSlot = index;
          this.ui.toast(`🥽 Night vision on · ${Math.ceil(s.charge ?? 0)} s of battery · the torch is put away`);
          this.tip('goggles', 'With the torch put away, monsters spot you from much closer.');
        }
        this.audio.tick(false);
        break;
      case 'shield':
        if (this.inv.shieldSlot === index) {
          this.inv.shieldSlot = -1;
          this.ui.toast('Shield lowered: torch back in hand');
        } else {
          this.inv.shieldSlot = index;
          this.ui.toast('🛡 Shield raised: blocks 70% from the front · the torch is put away');
        }
        this.audio.hit(0, false);
        break;
      case 'chalk':
        this.drawChalk(index);
        break;
      case 'compass':
        this.inv.takeOne(index);
        this.compassT = COMPASS.seconds;
        this.guideKey = '';
        this.ui.toast(`🧭 The needle swings toward ${this.compassTarget().name}`);
        this.audio.tick(false);
        break;
      case 'mapscroll': {
        this.inv.takeOne(index);
        const m = this.floor.maze;
        this.minimap!.reveal(p.cellX, p.cellY, MAP_SCROLL.radius);
        this.minimap!.markers = this.mapMarkers();
        this.minimap!.refresh();
        this.ui.toast('📜 The map around you is revealed (until the next Shift)');
        this.audio.pickup();
        void m;
        break;
      }
      case 'phoenix':
        this.ui.toast('🕊 The Phoenix Feather brings you back once when you fall. Just keep it.');
        break;
      case 'rune':
        this.ui.toast('Bring Rune Stones to the altar in the middle of the floor');
        break;
      default:
        break;
    }
  }

  /** Chalk (§9.6): an X on the wall in front of you, or an arrow on the floor if no wall is close. */
  private drawChalk(index: number): void {
    const p = this.player;
    const dx = -Math.sin(p.yaw);
    const dz = -Math.cos(p.yaw);
    const hit = raycastWalls(this.maze, p.x, p.z, dx, dz, 2.6);
    if (hit < 2.5) {
      // walls are axis-aligned: the face normal points back along the main axis of the look
      const ax = Math.abs(dx) > Math.abs(dz);
      const nx = ax ? -Math.sign(dx) : 0;
      const nz = ax ? 0 : -Math.sign(dz);
      this.marks.addWall(p.x + dx * hit, 1.5, p.z + dz * hit, nx, nz);
    } else this.marks.addFloor(p.x + dx * 0.8, p.z + dz * 0.8, p.yaw);
    this.inv.takeOne(index);
    this.audio.footstep(false);
  }

  /** Where the compass points (§9.6): the nearest rune, else the altar once all are found, else the open exit. */
  private compassTarget(): { name: string; cells: number[] } {
    const m = this.floor.maze;
    const cellOf = (x: number, z: number) => Math.floor(z / CELL) * m.w + Math.floor(x / CELL);
    if (this.exit) return { name: 'the stairway', cells: [this.exit.cell] };
    const runes = this.items.list.filter((i) => i.kind === 'rune').map((i) => cellOf(i.x, i.z));
    if (this.inv.runes > 0 && (runes.length === 0 || this.inv.runes + this.runesPlaced >= 3)) return { name: 'the altar', cells: [this.floor.altar.y * m.w + this.floor.altar.x] };
    if (runes.length) return { name: 'the nearest Rune Stone', cells: runes };
    return { name: 'the altar', cells: [this.floor.altar.y * m.w + this.floor.altar.x] };
  }

  /** Map Scroll markers: runes and unopened chests. */
  private mapMarkers(): { cell: number; color: string }[] {
    const m = this.floor.maze;
    const out = this.items.list.filter((i) => i.kind === 'rune').map((i) => ({ cell: Math.floor(i.z / CELL) * m.w + Math.floor(i.x / CELL), color: '#5b86ff' }));
    for (const c of this.chests.list) if (!c.opened) out.push({ cell: c.cell, color: '#e9c46a' });
    return out;
  }

  /** Goggle batteries drain while worn; the compass needle fades. */
  private updateItemsInUse(dt: number): void {
    const g = this.inv.goggles;
    if (g) {
      g.charge = Math.max(0, (g.charge ?? 0) - dt);
      if (g.charge <= 0) {
        this.inv.clearSlot(this.inv.gogglesSlot);
        this.ui.toast('🥽 The goggles\' battery is dead');
      } else if (g.charge < 10 && g.charge + dt >= 10) this.ui.toast('🥽 Goggle battery low');
    }
    if (this.compassT > 0) this.compassT = Math.max(0, this.compassT - dt);

  }

  /** Hold a backpack slot: drop it. */
  dropSlot(index: number): void {
    if (this.state !== 'play' || this.downed > 0) return;
    const s = this.inv.pack[index];
    if (!s) return;
    const p = this.player;
    // co-op: holding a slot next to a teammate hands the item over
    const mate = this.giveTarget;
    if (mate) {
      this.inv.clearSlot(index);
      this.coop!.give(mate.id, s.kind, s.count, s.charge ?? -1);
      this.avatar.oneShot('interact', 0.4);
      this.audio.pickup();
      this.ui.toast(`You gave ${ITEMS[s.kind].name} to ${mate.name}`);
      this.updateObjective();
      return;
    }
    this.inv.clearSlot(index);
    this.dropWorld(s.kind, p.x - Math.sin(p.yaw) * 0.9, p.z - Math.cos(p.yaw) * 0.9, { count: s.count, charge: s.charge });
    this.ui.toast(`Dropped ${ITEMS[s.kind].name}`);
  }

  /** Hold the weapon slot next to a teammate: hand them the weapon in your hand. */
  giveWeapon(): boolean {
    const mate = this.giveTarget;
    if (!mate || this.state !== 'play' || this.inv.weapon === 'fists' || this.swing) return false;
    const kind = this.inv.weapon;
    const dur = this.inv.durability;
    this.inv.equip('fists');
    this.coop!.give(mate.id, kind, 1, Number.isFinite(dur) ? dur : -1);
    this.audio.pickup();
    this.ui.toast(`You gave your ${WEAPONS[kind].name} to ${mate.name}`);
    return true;
  }

  /** Tap the weapon slot: put the weapon away into the backpack (fists ready). */
  stowWeapon(): void {
    if (this.state !== 'play' || this.swing) return;
    if (this.inv.weapon === 'fists') {
      const i = this.inv.pack.findIndex((s) => !!s && ITEMS[s.kind].slot === 'weapon');
      if (i >= 0) this.useSlot(i);
      else this.ui.toast('Bare fists. Pick up a weapon to fight better.');
      return;
    }
    const name = WEAPONS[this.inv.weapon].name;
    if (this.inv.stowWeapon()) {
      this.ui.toast(`${name} put in your backpack · tap it to take it out`);
      this.audio.hit(0, false);
    } else this.ui.toast('No room in your backpack. Hold a slot to drop something');
  }

  /** The off-hand slot: raise or lower the torch (lowered: darker, but monsters spot you from closer). */
  toggleTorch(): void {
    if (this.state !== 'play') return;
    if (this.inv.torch <= 0) {
      if (this.inv.lightSpare()) this.ui.toast('🕯 You light a spare torch');
      else this.ui.toast('No torch. Take one from a burning wall sconce (stand close and tap the button)');
      return;
    }
    if (this.inv.shield || this.inv.goggles) {
      this.inv.shieldSlot = -1;
      this.inv.gogglesSlot = -1;
      this.inv.torchUp = true;
      this.ui.toast('Torch back in hand');
      return;
    }
    this.inv.torchUp = !this.inv.torchUp;
    this.ui.toast(this.inv.torchUp ? '🕯 Torch raised' : 'Torch lowered: you see less, but monsters spot you from closer');
    this.audio.tick(false);
  }

  /** Jump (v0.5): over spike plates, dart plates and fire vents. Costs a little stamina. */
  jump(): void {
    const p = this.player;
    if (this.state !== 'play' || this.downed > 0) return;
    if (p.crouching) {
      this.toggleCrouch();
      return;
    }
    if (!p.airborne && p.stamina < JUMP.stamina) {
      this.ui.toast('Too tired to jump');
      return;
    }
    if (!p.jump(JUMP.speed, JUMP.stamina)) return;
    this.avatar.jump((2 * JUMP.speed) / JUMP.gravity);
    this.audio.whoosh(0, 0.35);
    this.tip('jump', 'Jump over spike plates, dart plates and fire vents: traps cannot catch you in the air.');
  }

  /** Crouch toggle (§8.1): slow, quiet, harder to spot. */
  toggleCrouch(): void {
    if (this.state !== 'play') return;
    this.player.crouching = !this.player.crouching;
    this.ui.hud.crouch(this.player.crouching);
  }

  // ---------- tips (§14.4: contextual, once each) ----------

  private tip(id: string, text: string): void {
    if (this.tips.has(id)) return;
    this.tips.add(id);
    try {
      localStorage.setItem(TIPS_KEY, JSON.stringify([...this.tips]));
    } catch {
      /* no storage */
    }
    this.ui.hud.tip(text);
  }

  private updateTips(): void {
    const p = this.player;
    if (this.inv.torch > 0 && this.inv.torch < 40) this.tip('torch-low', 'Your torch is dying. Take a new one from a burning wall sconce, find a 🕯 spare, or use ✨ Flint.');
    if (p.tired) this.tip('tired', 'Low stamina slows you down. Stop sprinting for a moment to recover.');
    for (const t of this.traps.list) {
      if (t.seen && t.phase !== 'spent') {
        this.tip('trap-seen', 'A trap! Darker floor plates set off spikes or darts. Step around them, or lure skeletons onto them.');
        break;
      }
    }
    if (this.inv.runes > 0) this.tip('rune', 'Carrying runes makes you louder. Bring them to the altar (gold on the map).');
    if (this.monsters.list.some((m) => m.alive && m.state === 'chase')) this.tip('chase', 'Hold ⚔ for a heavy blow. Blunt weapons and fire break skeletons fastest.');
  }

  private descend(): void {
    if (this.state !== 'play' && !(this.inCoop && (this.state === 'dead' || this.state === 'pause'))) return;
    this.state = 'transition';
    this.audio.descend();
    this.audio.setRumble(0);
    this.ui.setFade(true);
    this.ui.hud.action(null);
    this.cancelInput();
    const done = this.floorNo;
    this.xp(XP.floor + done * 20, 'floor cleared');
    this.meta.bump('floorsCleared');
    const fast = this.meta.records.fastestFloor;
    if (!fast || this.floorTime < fast) {
      this.meta.records.fastestFloor = Math.round(this.floorTime);
      this.meta.saveRecords();
    }
    const unlocked = this.meta.reachFloor(done + 1);
    if (unlocked.length) window.setTimeout(() => this.ui.toast(`New starting kit: ${unlocked.join(', ')}`), 1800);
    window.setTimeout(() => {
      if (done === WARDEN.finalFloor && !this.endless) {
        this.meta.bump('wins');
        this.meta.bump('runs');
        this.meta.clearRun();
        this.ui.onVictory({ ...this.stats });
      } else this.ui.onRest(done + 1);
    }, 1200);
  }

  /** Past Floor 6 the run goes on as Endless (§2). */
  endless = false;

  /**
   * The Rest Chamber (§17) between floors: health back by difficulty, then the next floor.
   * Called by the UI when the player leaves the chamber.
   */
  leaveRest(next: number, seed = randomSeed()): void {
    const p = this.player;
    const heal = DIFFICULTY[this.difficulty].restHeal;
    p.health = Number.isFinite(heal) ? Math.min(p.maxHealth, p.health + heal) : p.maxHealth;
    // fallen in co-op: back on your feet for the new floor
    if (p.health <= 0) p.health = p.maxHealth * 0.5;
    if (this.isHost) this.coop!.floor(next, seed);
    this.startFloor(next, seed);
    if (!this.inCoop) this.saveRun();
    this.state = 'play';
    this.ui.setFade(false);
    this.ui.hud.showBanner(this.world.name.toUpperCase(), `Floor ${next} · ${next > WARDEN.finalFloor ? 'Endless: deeper, faster, more of the dead.' : this.world.tagline}`, 4.5);
  }

  /**
   * Swap Shrine (§17): give 2 backpack items, get 1 random item of a higher tier.
   * Returns the new item, or null if it could not be done.
   */
  swapShrine(slots: number[]): ItemKind | null {
    if (slots.length !== 2) return null;
    const kinds = slots.map((i) => this.inv.pack[i]?.kind);
    if (kinds.some((k) => !k || k === 'rune')) return null;
    const order: ItemTier[] = ['common', 'uncommon', 'rare'];
    const best = kinds.reduce<ItemTier>((t, k) => (order.indexOf(ITEMS[k!].tier) > order.indexOf(t) ? ITEMS[k!].tier : t), 'common');
    slots.forEach((i) => this.inv.clearSlot(i));
    const kind = rollItem(this.rng, { minTier: TIER_UP[best], rare: 25, exclude: this.inv.satchel ? ['satchel'] : [] });
    const def = ITEMS[kind];
    if (def.slot === 'weapon') {
      if (!this.inv.addToPack(kind, 1)) {
        const old = this.inv.equip(kind as WeaponKind);
        if (old) this.inv.addToPack(old.kind as ItemKind, 1, old.durability);
      }
    } else if (def.slot === 'instant') {
      if (kind === 'satchel') this.inv.addSatchel();
      else if (kind === 'vest') this.inv.wearVest();
    } else this.inv.addToPack(kind, def.uses);
    this.checkpoint = this.inv.save();
    return kind;
  }

  /** Try the same floor again with a new layout and the inventory you entered it with. */
  retry(): boolean {
    if (this.retries === 0) return false;
    if (this.retries > 0) this.retries--;
    if (this.checkpoint) this.inv.load(this.checkpoint);
    this.player.health = this.player.maxHealth;
    this.player.stamina = this.player.staminaMax;
    this.player.crouching = false;
    const seed = randomSeed();
    if (this.isHost) this.coop!.floor(this.floorNo, seed);
    this.startFloor(this.floorNo, seed);
    this.state = 'play';
    return true;
  }

  private updateSurvival(dt: number): void {
    const p = this.player;
    if (this.downed > 0) return;
    // healing items work over time (§9.6)
    for (const h of this.heals) {
      const n = Math.min(h.left, h.rate * dt);
      h.left -= n;
      p.heal(n);
    }
    if (this.heals.length) this.heals = this.heals.filter((h) => h.left > 0.01);
    // sigils heal slowly, up to half health (§5.2)
    if (p.alive && this.onSigil(p.x, p.z)) p.heal(SHIFT.sigilHealPerSecond * dt, p.maxHealth * SHIFT.sigilHealCap);
    // the torch burns down (§9.4)
    if (this.inv.torch > 0) {
      const before = this.inv.torch;
      this.inv.torch = Math.max(0, this.inv.torch - dt / this.heroK.torch);
      if (before > 30 && this.inv.torch <= 30) this.ui.toast(this.inv.spareTorches ? 'Your torch is burning low… (a spare is ready)' : 'Your torch is burning low… take one from a wall sconce');
      if (this.inv.torch === 0) {
        if (this.inv.lightSpare()) {
          this.ui.toast('🕯 You light a spare torch');
          this.audio.hit(0, false);
        } else this.ui.toast('Your torch went out! Take one from a burning wall sconce, or find a 🕯 spare.');
      }
    }
    this.audio.breathing = p.exhausted ? 2 : p.tired ? 1 : 0;
    this.audio.danger = p.health < 35 ? 1 - p.health / 35 : 0;
  }

  private onFootstep(sprint: boolean): void {
    this.audio.footstep(sprint, this.player.crouching);
    if (this.state !== 'play') return;
    this.makeNoise(sprint ? PLAYER.noiseSprint : this.player.crouching ? PLAYER.noiseCrouch : PLAYER.noiseWalk);
  }

  private makeNoise(radius: number): void {
    const m = this.maze;
    const r = (radius + (this.inv.runes > 0 ? PLAYER.noiseRunes : 0)) * this.heroK.noise;
    this.hear(this.playerDist, r, this.player.cellY * m.w + this.player.cellX);
  }

  /** Monsters within `radius` (along paths) of `cell` hear it; a co-op guest tells the host. */
  private hear(field: Int32Array, radius: number, cell: number): void {
    if (this.isGuest) this.coop!.toHost({ t: 'noise', cell, r: Math.round(radius * 10) / 10 });
    else this.monsters.hear(field, radius, cell, this.maze);
  }

  private onKey(code: string, down: boolean): void {
    if (code === 'Space') {
      if (down) this.jump();
    } else if (code === 'KeyF') {
      if (down) this.attackPress();
      else this.attackRelease();
    } else if (code === 'KeyG') {
      if (down) this.aimStart();
      else this.aimRelease();
    } else if (!down) return;
    else if (code === 'KeyE') this.interact();
    else if (code === 'KeyQ' && down) this.dash();
    else if (code === 'KeyV' && down) this.stoneSkin();
    else if (code === 'KeyX' || code === 'ControlLeft') this.toggleCrouch();
    else if (/^Digit[1-5]$/.test(code)) this.useSlot(Number(code.slice(-1)) - 1);
  }

  private updateObjective(): void {
    let text: string;
    const have = this.inv.runes;
    if (this.exit && this.warden?.alive && this.warden.canDie) text = '▼ The Warden guards the stairway (green light)';
    else if (this.exit) text = '▼ Reach the stairway (green light)';
    else if (this.runesPlaced >= 3) text = 'Altar awake · the next Shift opens the way down';
    else if (have > 0) text = `◆ ${this.runesPlaced + have}/3 · Bring runes to the altar (gold on map)`;
    else text = `◆ ${this.runesPlaced}/3 · Find the Rune Stones (look in dead ends)`;
    this.ui.hud.setObjective(`Floor ${this.floorNo} · ${text}`);
  }

  private updateHud(dt: number): void {
    const hud = this.ui.hud;
    const p = this.player;
    hud.xp(this.hero.level, this.hero.xp / xpToNext(this.hero.level), this.hero.points);
    hud.shards(this.hero.shards ?? 0, KILL_SHARDS, this.hero.points);
    hud.vitals(p.health, p.maxHealth, (p.stamina / p.staminaMax) * 100, p.tired, p.exhausted, this.inv.torchLit || this.inv.torch <= 0 ? this.inv.torch : -1);
    hud.armor(this.inv.armor);
    const w = this.warden;
    // the Warden's bar shows while it hunts you, or whenever it is close
    const wd = w ? Math.hypot(w.x - p.x, w.z - p.z) : Infinity;
    const hunting = !!w && (w.state === 'chase' || w.state === 'attack' || w.state === 'roar' || w.state === 'charge' || w.state === 'stunned' || w.state === 'retreat');
    const bossNear = !!w && w.alive && w.state !== 'rise' && ((hunting && wd < 24) || wd < 10);
    hud.boss(bossNear ? w!.hp / w!.maxHp : null, w?.state === 'stunned');
    this.minimap!.traps = this.traps.list.filter((t) => t.seen && t.phase !== 'spent').map((t) => t.spec.cell);
    // burning flares show through walls (§9.3)
    const mw = this.floor.maze.w;
    this.minimap!.flares = this.pools.filter((f) => f.kind === 'flare').map((f) => Math.floor(f.z / CELL) * mw + Math.floor(f.x / CELL));
    hud.slotsUsed(this.inv.shieldSlot, this.inv.gogglesSlot, this.selectedThrow ? this.inv.find(this.selectedThrow) : -1);
    const phase = this.shiftPhase === 'moving' ? 'moving' : this.shiftTimer <= SHIFT.bellAt ? 'warn' : 'calm';
    hud.shiftTimer(this.shiftTimer, phase, this.shiftTimer <= SHIFT.fastAt);
    hud.inventory(this.inv);
    hud.attackReady(this.attackCooldown <= 0);
    hud.attackCharge(this.attackDown ? chargeLevel(this.chargeT) : 0);
    hud.throwable(this.downed > 0 ? null : this.throwable, !!this.aiming);
    const g = this.guideAngle();
    hud.guide(g ? g.angle : null, g?.label);
    hud.update(dt);
  }

  /**
   * The guide arrow: during the first game's first warning it points along the path to the nearest
   * sigil (§14.4 tutorial); while a Compass is active it points to its target (§9.6).
   * Returns the arrow's angle (radians, left positive) and its label, or null.
   */
  private guideAngle(): { angle: number; label: string } | null {
    const p = this.player;
    if (!p.alive || this.downed > 0) return null;
    const m = this.floor.maze;
    let cells: number[];
    let label: string;
    let key: string;
    if (this.tutorial && this.shiftPhase === 'calm' && this.shiftTimer <= SHIFT.bellAt) {
      if (this.onSigil(p.x, p.z)) return null;
      cells = this.floor.sigils;
      label = 'Nearest sigil';
      key = 'sigils';
    } else if (this.compassT > 0) {
      const t = this.compassTarget();
      cells = t.cells;
      label = `🧭 ${t.name.replace(/^the /, '')} · ${Math.ceil(this.compassT)}`;
      key = `c:${cells.join(',')}`;
    } else return null;
    const here = p.cellY * m.w + p.cellX;
    if (cells.includes(here)) return null;
    if (this.guideDist.length !== m.w * m.h) this.guideDist = new Int32Array(m.w * m.h);
    if (key + here !== this.guideKey) {
      this.guideKey = key + here;
      bfs(m, cells, Infinity, this.guideDist);
    }
    // walk a few steps down the distance field and point at that cell
    let c = here;
    for (let k = 0; k < 2; k++) {
      const x = c % m.w;
      const y = Math.floor(c / m.w);
      let next = -1;
      for (const d of DIRS) {
        if (hasWall(m, x, y, d)) continue;
        const nx = x + DX[d];
        const ny = y + DY[d];
        if (!inBounds(m, nx, ny)) continue;
        const nc = ny * m.w + nx;
        if (this.guideDist[nc] >= 0 && this.guideDist[nc] < this.guideDist[c]) next = nc;
      }
      if (next < 0) break;
      c = next;
    }
    if (c === here) return null;
    return { angle: angleTo(p, ((c % m.w) + 0.5) * CELL, (Math.floor(c / m.w) + 0.5) * CELL), label };
  }

  // ---------- sight ----------

  /**
   * How far you can see depends on your light (play-test request): nothing (3.5 m), a dying torch,
   * a torch (9 m), the fire stick (14 m) or night goggles (18 m, green). The dark beyond is fog
   * the colour of the void. Standing in the light of a sconce, flare or fire helps too.
   */
  private visionTarget(): number {
    if (this.state === 'title') return VISION.torch;
    if (this.inv.goggles) return VISION.goggles;
    let v: number = VISION.dark;
    if (this.inv.weapon === 'firestick') v = Math.max(v, VISION.firestick);
    else if (this.inv.torchLit) v = Math.max(v, this.inv.torch >= 60 ? VISION.torch : VISION.embers + (VISION.torch - VISION.embers) * (this.inv.torch / 60));
    else if (this.inv.torch <= 0 && !this.inv.shield) v = VISION.dark + 0.5;
    // Night Sight works best with no light in hand
    const lit = this.inv.weapon === 'firestick' || this.inv.torchLit;
    v += this.heroK.vision * (lit ? 0.5 : 1);
    // other lights nearby
    const p = this.player;
    for (let slot = 1; slot < this.lights.length; slot++) {
      const l = this.lights[slot];
      if (l.intensity < 1) continue;
      const d = Math.hypot(l.position.x - p.x, l.position.z - p.z);
      if (d < l.distance * 0.7) v = Math.max(v, Math.min(VISION.torch + 1, l.distance));
    }
    return v;
  }

  private updateVision(dt: number): void {
    const target = this.visionTarget();
    // widen fast (you light something), close in more slowly (your eyes adjust)
    const k = target > this.visionFar ? 3 : 1.2;
    this.visionFar += (target - this.visionFar) * Math.min(1, dt * k);
    const fog = this.scene.fog as THREE.Fog;
    // the fire stick lights 6 blocks around you on every quality level
    const cap = this.inv.weapon === 'firestick' ? Math.max(this.preset.viewDistance, VISION.firestick) : this.preset.viewDistance;
    fog.far = Math.min(cap, this.visionFar);
    fog.near = Math.min(fog.far * 0.3, 2.5);
    // night vision: green, bright ambient light, no colour
    const nvOn = this.inv.goggles && this.state !== 'title' ? 1 : 0;
    this.nv += (nvOn - this.nv) * Math.min(1, dt * 5);
    fog.color.copy(DARK_FOG).lerp(NV_FOG, this.nv);
    (this.scene.background as THREE.Color).copy(fog.color);
    this.hemi.color.copy(HEMI_SKY).lerp(HEMI_NV, this.nv);
    this.ui.hud.nightVision(this.nv > 0.5);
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
    // the torch is dark while put away (shield raised, goggles on) and dim when low on fuel
    const strength = !this.inv.torchLit ? 0 : fuel < 60 ? 0.55 + 0.45 * (fuel / 60) : 1;
    const flicker = 0.88 + Math.sin(this.time * 9.3) * 0.06 + Math.sin(this.time * 23.1) * 0.04 + (Math.random() - 0.5) * 0.04;
    torch.intensity = 3.6 * flicker * strength * this.gutterK();
    torch.distance = TORCH_RADIUS * (0.5 + 0.5 * strength);
    if (fuel <= 0 && !this.inv.shield && !this.inv.goggles) {
      // embers: a faint red glow
      torch.intensity = 0.8 * flicker;
      torch.distance = 3;
    }
    torch.decay = LIGHT_DECAY;
    torch.color.setHex(this.inv.weapon === 'firestick' ? 0xffc690 : 0xfff0e4);
    if (this.inv.weapon === 'firestick') {
      // the burning stick lights 6 blocks (24 m) around you (play-test request): a gentler falloff
      // keeps the far end of that radius lit
      torch.decay = 1;
      torch.intensity = 5.5 * flicker;
      torch.distance = FIRE_STICK.light;
    }
    const radius = Math.max(3, torch.distance);
    mask.setLight(0, torch.position.x, torch.position.z, radius, true, radius !== this.lightRadius0);
    this.lightRadius0 = radius;

    // a burning fire pool borrows the last light slot from the sconces while it burns
    const pool = this.pools.length ? this.pools[this.pools.length - 1] : null;
    const poolSlot = pool && this.lights.length > 1 ? this.lights.length - 1 : -1;
    if (poolSlot !== this.poolSlot) {
      if (this.poolSlot > 0) {
        this.lights[this.poolSlot].intensity = 0;
        this.lights[this.poolSlot].color.copy(this.sconceColor);
        this.lightTarget[this.poolSlot] = 0;
      }
      this.poolSlot = poolSlot;
      this.lastPlayerCell = -1;
    }
    if (pool && poolSlot > 0) {
      const l = this.lights[poolSlot];
      this.slotSconce[poolSlot] = -1;
      l.position.set(pool.x, 0.7, pool.z);
      l.distance = pool.light;
      l.color.setHex(pool.kind === 'flare' ? 0xff5040 : 0xffd9bc);
      l.intensity = (pool.kind === 'flare' ? 3.6 : 3) * flicker * Math.min(1, pool.t / 0.8);
      mask.setLight(poolSlot, pool.x, pool.z, pool.light, true);
    }

    // co-op: the nearest teammate's torch borrows a slot too, so their light reaches you
    let mateLight: { x: number; y: number; z: number } | null = null;
    if (this.inCoop && this.lights.length > 2) {
      let best = 30;
      for (const l of this.coop!.lights()) {
        const d = Math.hypot(l.x - p.x, l.z - p.z);
        if (d < best) {
          best = d;
          mateLight = l;
        }
      }
    }
    const mateSlot = mateLight ? this.lights.length - 2 : -1;
    if (mateSlot !== this.mateSlot) {
      if (this.mateSlot > 0) {
        this.lights[this.mateSlot].intensity = 0;
        this.lights[this.mateSlot].color.copy(this.sconceColor);
        this.lightTarget[this.mateSlot] = 0;
      }
      this.mateSlot = mateSlot;
      this.lastPlayerCell = -1;
    }
    if (mateLight && mateSlot > 0) {
      const l = this.lights[mateSlot];
      this.slotSconce[mateSlot] = -1;
      l.position.set(mateLight.x, mateLight.y, mateLight.z);
      l.distance = TORCH_RADIUS;
      l.decay = LIGHT_DECAY;
      l.color.setHex(0xfff0e4);
      l.intensity = 3 * flicker;
      mask.setLight(mateSlot, mateLight.x, mateLight.z, TORCH_RADIUS, true, true);
    }

    // other slots: nearest wall sconces by path distance, re-picked when the player changes cell
    const cell = p.cellY * maze.w + p.cellX;
    if (cell !== this.lastPlayerCell && this.lights.length > 1) {
      this.lastPlayerCell = cell;
      bfs(maze, [cell], 7, this.sconceDist);
      const sconceSlots = this.lights.length - 1 - (this.poolSlot > 0 ? 1 : 0) - (this.mateSlot > 0 ? 1 : 0);
      const wanted = view.sconces
        .map((s, i) => ({ i, d: this.sconceDist[s.cell] }))
        .filter((s) => s.d >= 0 && view.isSconceLit(s.i))
        .sort((a, b) => a.d - b.d)
        .slice(0, sconceSlots)
        .map((s) => s.i);
      for (let slot = 1; slot < this.lights.length; slot++) {
        if (this.slotSconce[slot] !== -1 && !wanted.includes(this.slotSconce[slot])) this.slotSconce[slot] = -1;
      }
      for (const sc of wanted) {
        if (this.slotSconce.includes(sc)) continue;
        const free = this.slotSconce.findIndex((v, slot) => slot > 0 && slot !== this.poolSlot && slot !== this.mateSlot && v === -1);
        if (free > 0) {
          this.slotSconce[free] = sc;
          const f = view.sconces[sc].flame;
          this.lights[free].position.copy(f);
          this.lights[free].color.copy(this.sconceColor);
          this.lights[free].intensity = 0;
        }
      }
      for (let slot = 1; slot < this.lights.length; slot++) {
        if (slot === this.poolSlot || slot === this.mateSlot) continue;
        this.lightTarget[slot] = this.slotSconce[slot] === -1 ? 0 : 3;
        const sc = this.slotSconce[slot];
        if (sc === -1) mask.setLight(slot, 0, 0, 0, false);
        else mask.setLight(slot, view.sconces[sc].flame.x, view.sconces[sc].flame.z, SCONCE_RADIUS, true, true);
      }
    }
    for (let slot = 1; slot < this.lights.length; slot++) {
      if (slot === this.poolSlot || slot === this.mateSlot) continue;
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

    // strong devices: after 25 s of steady full-speed play at full resolution, try one level higher
    if (settings.quality === 'auto' && this.state === 'play') {
      const steady = elapsed < (1000 / cap) * 1.12 && this.adaptive.scale >= 1;
      this.smoothFor = steady ? this.smoothFor + dt : Math.max(0, this.smoothFor - dt * 4);
      const higher = raisePreset(this.preset.name);
      const ceiling = settings.autoCeiling;
      if (this.smoothFor > 25 && higher && (!ceiling || PRESET_ORDER.indexOf(higher) <= PRESET_ORDER.indexOf(ceiling))) {
        this.smoothFor = 0;
        settings.autoQuality = higher;
        saveSettings();
        this.applyPreset(higher);
        this.ui.toast(`Your device runs smoothly: graphics raised to ${higher.toUpperCase()}`);
      }
    }

    if (settings.quality === 'auto' && this.adaptive.starvedFor >= 4) {
      const lower = lowerPreset(this.preset.name);
      this.adaptive.starvedFor = 0;
      if (lower) {
        settings.autoCeiling = lower;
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

  /** Extra bloom for a moment (explosions, level up); fades by itself. */
  private glowBoost = 0;

  /** A full-screen colour flash: in the shader when the cinematic pass is on, else a page overlay. */
  private flashScreen(color: string, strength: number): void {
    if (this.post?.enabled) this.post.flash(new THREE.Color(color).getHex(), strength * 0.9);
    else this.ui.hud.flashColor(color, strength);
  }

  /** Seconds spent on the current (or just finished) floor. */
  get floorSeconds(): number {
    return this.floorTime;
  }

  /**
   * Main menu from the death screen: that costs the retry, as Try again would (§2),
   * so Continue starts the floor again at full health with one try fewer.
   */
  abandonAfterDeath(): void {
    if (this.state !== 'dead' || this.retries === 0) return;
    if (this.retries > 0) this.retries--;
    this.player.health = this.player.maxHealth;
    this.saveRun();
  }

  /** Debug/test hooks. */
  // ---------- co-op (v0.6, §12) ----------

  get inCoop(): boolean {
    return !!this.coop?.started && this.coop.net.active;
  }

  get isHost(): boolean {
    return this.inCoop && this.coop!.role === 'host';
  }

  get isGuest(): boolean {
    return this.inCoop && this.coop!.role === 'client';
  }

  /** Players in this game (1 solo). */
  get players(): number {
    return this.inCoop ? this.coop!.count : 1;
  }

  /** Dead in co-op with a teammate still standing: the camera follows them. */
  get spectating(): boolean {
    return this.inCoop && this.state === 'dead' && !!this.coop!.spectateTarget();
  }

  /** Join the co-op layer: the network, and puppets for the monsters on a guest's phone. */
  attachCoop(coop: Coop): void {
    this.coop = coop;
    coop.attach(this, this.clipList);
    this.remoteHandlers = {
      hit: (m, amount, type, fx, fz, kb) => coop.toHost({ t: 'hit', id: m.id, a: Math.round(amount * 10) / 10, ty: type, fx, fz, kb }),
      ignite: (m, dps, seconds) => {
        // fire pools touch a monster every frame: tell the host at most twice a second
        const last = this.igniteSent.get(m.id) ?? -1;
        if (this.time - last < 0.5) return;
        this.igniteSent.set(m.id, this.time);
        coop.toHost({ t: 'ignite', id: m.id, dps, s: seconds });
      },
    };
  }

  private updateCoop(dt: number): void {
    const coop = this.coop!;
    coop.update(dt);
    this.updateTeamMap(dt);
    if (this.state === 'dead') {
      // watch a teammate who is still standing
      const t = coop.spectateTarget();
      if (t) {
        const p = this.player;
        p.x += (t.sx - p.x) * Math.min(1, dt * 4);
        p.z += (t.sz - p.z) * Math.min(1, dt * 4);
        let dy = t.syaw - p.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        p.yaw += dy * Math.min(1, dt * 3);
      }
      if (this.isHost && !this.wipeSent && coop.checkWipe(true)) {
        this.wipeSent = true;
        this.teamWiped();
      }
    }
  }

  selfSnapshot() {
    const p = this.player;
    return {
      x: p.x,
      z: p.z,
      y: p.y,
      yaw: p.yaw,
      speed: p.speed,
      sprint: p.sprinting,
      back: p.backwards,
      crouch: p.crouching,
      torch: this.inv.torchLit && !this.inv.shield && !this.inv.goggles && this.inv.torchUp,
      down: this.downed > 0,
      dead: this.state === 'dead' || (!p.alive && this.downed <= 0),
      weapon: this.inv.weapon,
      hp: p.health,
      max: p.maxHealth,
    };
  }

  makeTeammate(): { avatar: PlayerAvatar; torch: HandTorch } {
    const torch = new HandTorch(this.glowTex, { viewModel: false });
    torch.setBloom(!!this.post?.enabled);
    const avatar = new PlayerAvatar(this.models, this.art, torch);
    return { avatar, torch };
  }

  // host side

  worldSnapshot(clips: string[]): Msg {
    return {
      t: 'snap',
      f: this.floorNo,
      tm: Math.round(this.shiftTimer * 10) / 10,
      ph: this.shiftPhase === 'moving' ? 1 : 0,
      si: this.shiftIndex,
      rp: this.runesPlaced,
      ex: this.exit ? this.exit.cell : -1,
      cr: [...this.cracked],
      cd: this.crackedDark ? 1 : 0,
      m: this.monsters.snapshot(clips),
    };
  }

  monsterById(id: number): Monster | undefined {
    return this.monsters.list.find((m) => m.id === id && m.alive);
  }

  hitMonster(m: Monster, amount: number, type: DamageType, fx: number, fz: number, kb: number, by: string): void {
    if (!Number.isFinite(amount) || amount < 0) return;
    m.killer = by;
    this.monsters.damage(m, Math.min(amount, 400), type, fx, fz, Math.min(Math.max(0, kb), 6));
    if (!m.alive) return;
    this.particles.emit(m.x, m.height * 0.6, m.z, 8, 0xd8d0c0, { speed: 2.5, life: 0.5 });
  }

  igniteMonster(m: Monster, dps: number, seconds: number, by: string): void {
    m.killer = by;
    this.monsters.ignite(m, Math.min(dps, 40), Math.min(seconds, 10));
  }

  takeItemFor(id: number): Msg | null {
    const it = this.items.list.find((i) => i.id === id);
    if (!it) return null;
    const msg = { t: 'got', id, kind: it.kind, count: it.count, du: it.durability ?? -1, ch: it.charge ?? -1 };
    this.items.remove(it);
    return msg;
  }

  dropItem(kind: ItemKind, x: number, z: number, count: number, durability: number, charge: number): void {
    if (!ITEMS[kind] || !Number.isFinite(x) || !Number.isFinite(z)) return;
    this.items.add(kind, x, z, { count: Math.max(1, count | 0), durability: durability >= 0 ? durability : undefined, charge: charge >= 0 ? charge : undefined, touched: true });
  }

  itemRows(): (number | string)[][] {
    return this.items.rows();
  }

  itemVersion(): number {
    return this.items.version;
  }

  openedChests(): number[] {
    return this.chests.list.filter((c) => c.opened).map((c) => c.cell);
  }

  openChestFor(cell: number, x: number, z: number): void {
    const c = this.chests.list.find((o) => o.cell === cell);
    if (!c || c.opened) return;
    c.opened = true;
    if (this.opening === c) this.opening = null;
    this.chestLoot(c, x, z);
  }

  placeRunesFor(n: number): void {
    this.runesArrive(n);
  }

  /** Everyone goes down the stairs together. */
  teamDescend(): void {
    if (this.state === 'transition' || this.state === 'title') return;
    this.coop?.descend();
    this.descend();
  }

  noiseAt(cell: number, radius: number): void {
    const m = this.maze;
    if (!(cell >= 0 && cell < m.w * m.h) || !Number.isFinite(radius)) return;
    this.monsters.hear(bfs(m, [cell]), Math.min(radius, 40), cell, m);
  }

  breach(x: number, z: number): void {
    if (Number.isFinite(x) && Number.isFinite(z)) this.breachWall(x, z, true);
  }

  /** The teammate an item would go to if you held a slot now (within 3 m), or null. */
  get giveTarget() {
    if (!this.inCoop || this.state !== 'play' || this.downed > 0) return null;
    const p = this.player;
    let best: ReturnType<Coop['spectateTarget']> = null;
    let bd = 3;
    for (const m of this.coop!.mates.values()) {
      if (m.dead) continue;
      const d = Math.hypot(m.x - p.x, m.z - p.z);
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    return best;
  }

  /** A teammate handed you something. */
  receiveGift(from: string, kind: ItemKind, count: number, charge: number): void {
    const def = ITEMS[kind];
    if (!def) return;
    const it = {
      kind,
      count: Math.max(1, count | 0),
      durability: def.slot === 'weapon' && charge >= 0 ? charge : undefined,
      charge: def.slot !== 'weapon' && charge >= 0 ? charge : undefined,
    };
    // a medkit or herbs from a teammate while you are down: you use it at once and get up
    if (this.downed > 0 && (kind === 'medkit' || kind === 'herbs') && this.inv.addToPack(kind, it.count, it.charge)) {
      this.ui.toast(`${from} gave you ${def.name}!`);
      this.useSlot(this.inv.pack.findIndex((s) => s?.kind === kind));
      return;
    }
    if (this.takeItem(it)) this.ui.toast(`${from} gave you ${def.name}`);
    else {
      this.dropWorld(kind, this.player.x, this.player.z, it);
      this.ui.toast(`${from} gave you ${def.name}: no room, it is at your feet`);
    }
  }

  /** A teammate's quick message, marked where they stood: on the map and as a beacon. */
  addPing(x: number, z: number, _who: string, _text: string): void {
    const s = this.art.glow(0xffd36b, 1.6);
    s.material.depthTest = false;
    s.material.fog = false;
    s.renderOrder = 7;
    s.position.set(x, 2.4, z);
    this.scene.add(s);
    this.pingMarks.push({ x, z, t: 20, s });
    while (this.pingMarks.length > 4) this.removePing(this.pingMarks[0]);
  }

  private removePing(pm: { s: THREE.Sprite }): void {
    pm.s.removeFromParent();
    pm.s.material.dispose();
    this.pingMarks = this.pingMarks.filter((o) => o !== pm);
  }

  /** Teammates on your map, the map filling in where they walk, and pings fading. */
  private updateTeamMap(dt: number): void {
    const mm = this.minimap;
    if (!mm) return;
    const m = this.floor.maze;
    mm.mates = [];
    for (const mt of this.coop!.mates.values()) {
      if (mt.dead) continue;
      mm.mates.push({ x: mt.sx, z: mt.sz, down: mt.down });
      const cx = Math.floor(mt.x / CELL);
      const cy = Math.floor(mt.z / CELL);
      const cell = cy * m.w + cx;
      if (this.mateCells.get(mt.id) !== cell && inBounds(m, cx, cy)) {
        this.mateCells.set(mt.id, cell);
        mm.reveal(cx, cy, 1);
      }
    }
    for (const pm of [...this.pingMarks]) {
      pm.t -= dt;
      pm.s.material.opacity = Math.min(1, pm.t / 3) * (0.7 + Math.sin(this.time * 6) * 0.3);
      pm.s.position.y = 2.4 + Math.sin(this.time * 2) * 0.15;
      if (pm.t <= 0) this.removePing(pm);
    }
    mm.pings = this.pingMarks.map((pm) => ({ x: pm.x, z: pm.z, t: pm.t }));
  }

  revived(): void {
    if (this.downed <= 0 || this.state !== 'play') return;
    this.getUp(this.player.maxHealth * 0.4);
    this.ui.hud.showBanner('REVIVED', 'A teammate pulled you back up', 2.5);
  }

  // guest side

  applyWorld(msg: Msg, clips: string[]): void {
    if (msg.f !== this.floorNo || this.state === 'transition') return;
    this.monsters.applySnapshot(msg.m, clips, this.maze);
    if (this.shiftPhase === 'calm' && !msg.ph) {
      // the host's clock rules; a jump up means a new countdown began
      if (msg.tm > this.shiftTimer + 5) this.resetShiftFlags();
      if (Math.abs(msg.tm - this.shiftTimer) > 0.6) this.shiftTimer = msg.tm;
    }
    if (msg.rp > this.runesPlaced) this.runesArrive(msg.rp - this.runesPlaced);
    if (msg.ex >= 0 && (!this.exit || this.exit.cell !== msg.ex)) this.openExitAt(msg.ex);
    else if (msg.ex < 0 && this.exit && this.shiftPhase === 'calm') {
      this.exit.dispose();
      this.exit = null;
    }
    if (this.shiftFlags.bell) {
      const cr = msg.cr as number[];
      if (cr.length !== this.cracked.size || cr.some((c) => !this.cracked.has(c))) {
        this.cracked = new Set(cr);
      }
    }
  }

  applyItems(rows: (number | string)[][]): void {
    this.items.applyRows(rows);
    this.updateObjective();
  }

  applyChests(cells: number[]): void {
    for (const c of this.chests.list) if (cells.includes(c.cell)) c.opened = true;
  }

  gotItem(msg: Msg): void {
    const local = this.items.list.find((i) => i.id === msg.id);
    if (local) this.items.remove(local);
    const it = { kind: msg.kind as ItemKind, count: +msg.count || 1, durability: msg.du >= 0 ? +msg.du : undefined, charge: msg.ch >= 0 ? +msg.ch : undefined };
    if (!ITEMS[it.kind]) return;
    // no room any more: put it back down
    if (!this.takeItem(it)) this.dropWorld(it.kind, this.player.x, this.player.z, it);
  }

  hurtByHost(dmg: number, x: number, z: number, info: HitInfo | undefined, name: string): void {
    if (!Number.isFinite(dmg)) return;
    this.takeMonsterHit(Math.min(dmg, 200), { x, z }, name || 'monster', info);
  }

  hostShift(index: number): void {
    if (this.shiftPhase === 'moving' || this.state === 'transition') return;
    if (index !== this.shiftIndex + 1) this.shiftNext = null;
    this.shiftIndex = index - 1;
    this.shiftTimer = 0;
    this.beginShift();
  }

  hostDescend(): void {
    this.descend();
  }

  playMonsterSound(kind: MonsterSound, id: number): void {
    const m = this.monsters.list.find((o) => o.id === id);
    if (m) this.monsterSound(kind, m);
  }

  // both

  startCoopRun(difficulty: Difficulty, kit: KitName, floor: number, seed: number): void {
    this.newGame(difficulty, kit, floor, seed);
    this.state = 'play';
    this.ui.coopEvent?.('start');
  }

  coopFloor(n: number, seed: number): void {
    if (this.state === 'dead') {
      // the team tries the floor again: back to what you entered it with
      if (this.checkpoint) this.inv.load(this.checkpoint);
      this.player.health = this.player.maxHealth;
      this.player.stamina = this.player.staminaMax;
      this.startFloor(n, seed);
    } else this.leaveRest(n, seed);
    this.state = 'play';
    this.ui.setFade(false);
    this.ui.coopEvent?.('floor');
  }

  teamWiped(): void {
    this.ui.coopEvent?.('wipe');
    window.setTimeout(() => this.ui.onDeath({ floor: this.floorNo, retries: this.retries, stats: { ...this.stats }, difficulty: this.difficulty }), 1200);
  }

  runEnded(): void {
    this.ui.coopEvent?.('end');
  }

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
      downed: this.downed,
      secondWind: this.secondWind,
      thrown: this.thrown.length,
      pools: this.pools.length,
      aiming: this.aiming,
      health: this.player.health,
    };
  }

  /** Test hook: jump the Shift timer. */
  setShiftTimer(s: number): void {
    this.shiftTimer = s;
    if (s > SHIFT.rumbleAt) this.resetShiftFlags();
  }
}

/** How charged a held attack looks (0..1): nothing for a quick tap, full at the heavy-attack threshold. */
function chargeLevel(t: number): number {
  return Math.max(0, Math.min(1, (t - 0.12) / (HEAVY_ATTACK.holdSeconds - 0.12)));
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
