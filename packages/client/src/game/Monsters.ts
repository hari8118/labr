import * as THREE from 'three';
import {
  afterWeakness,
  bfs,
  CELL,
  DIRS,
  DX,
  DY,
  FLAG_ROOM,
  FLAG_SIGIL,
  hasWall,
  MONSTER_RULES,
  MONSTERS,
  raycastWalls,
  resolveCircle,
  rollMonsterSize,
  sizeStats,
  type DamageType,
  type Maze,
  type MonsterDef,
  type MonsterKind,
  type RangedDef,
  WALL_H,
  WARDEN,
  type Rng,
} from '@ld/shared';
import { Avatar, type Body, type PlayOptions } from '../entities/Avatar';
import { PROC_HEIGHT, RabbitBody, SpiderBody } from '../entities/ProcBody';
import { HEIGHT, Models, type PropName } from '../assets/Models';

type State =
  | 'rise'
  | 'guard'
  | 'idle'
  | 'wander'
  | 'investigate'
  | 'chase'
  | 'attack'
  | 'stagger'
  | 'flee'
  | 'roar'
  | 'charge'
  | 'stunned'
  | 'retreat'
  | 'dead'
  // the new monsters (§11.5)
  | 'lurk'
  | 'drop'
  | 'aim'
  | 'blink'
  | 'summon'
  | 'tired'
  | 'kite';

/** Fixed orders for co-op snapshots (indices go over the network). */
const STATE_ORDER: State[] = ['rise', 'guard', 'idle', 'wander', 'investigate', 'chase', 'attack', 'stagger', 'flee', 'roar', 'charge', 'stunned', 'retreat', 'dead', 'lurk', 'drop', 'aim', 'blink', 'summon', 'tired', 'kite'];
const KIND_ORDER: MonsterKind[] = ['crawler', 'stalker', 'knight', 'warden', 'spider', 'witch', 'mummy', 'brute', 'archer', 'rabbit'];

/** A fire monsters may fear: a burning pool, a flare, the fire stick in the player's hand. */
export interface FireSpot {
  x: number;
  z: number;
  r: number;
}

/** A player monsters can hunt (co-op, v0.6): the local hero or a teammate. */
export interface MonsterTarget {
  id: string;
  x: number;
  z: number;
  alive: boolean;
  seeRange: number;
  /** Steps from this player's cell to every cell. */
  dist: Int32Array;
}

export interface MonsterWorld {
  /** Every player (co-op). Each monster hunts the nearest; px/pz/playerDist are then per monster. */
  targets?: MonsterTarget[];
  maze: Maze;
  /** Steps from the player's cell to every cell (the chase flow field, §19.6). */
  playerDist: Int32Array;
  px: number;
  pz: number;
  playerAlive: boolean;
  /** How far monsters can see the player (torch lit or not, §8.2). */
  seeRange: number;
  time: number;
  camX: number;
  camZ: number;
  viewDistance: number;
  fires: FireSpot[];
}

export type MonsterSound =
  | 'growl'
  | 'rattle'
  | 'swing'
  | 'collapse'
  | 'roar'
  | 'hiss'
  | 'cackle'
  | 'moan'
  | 'twang'
  | 'squeal'
  | 'cast'
  | 'blink'
  | 'thud'
  | 'pant';

export interface HitInfo {
  /** Slow the player: speed factor and seconds (web, the mummy's grip). */
  slow?: { k: number; seconds: number };
  /** Stamina drained (the witch's curse). */
  drain?: number;
  /** A projectile, flying from here (the shield blocks it from the front). */
  from?: { x: number; z: number };
  projectile?: 'bolt' | 'curse' | 'web';
}

export interface MonsterEvents {
  /** `target`: which player (co-op); empty = the local one. */
  attackPlayer(m: Monster, damage: number, info?: HitInfo, target?: string): void;
  sound(kind: MonsterSound, m: Monster): void;
  died(m: Monster): void;
  /** The Warden was beaten down (stunned) or killed. */
  wardenDown?(m: Monster, killed: boolean): void;
  /** Something leaps out at the player up close (a spider drops from the ceiling…). */
  jumpscare?(m: Monster): void;
  /** Puffs of smoke, sparks: x, y, z, count, colour. */
  burst?(x: number, y: number, z: number, n: number, color: number): void;
}

const ATTACK_CLIP: Record<MonsterKind, string> = {
  crawler: 'chop',
  stalker: 'slice',
  knight: 'heavyChop',
  warden: 'heavyChop',
  spider: 'chop',
  witch: 'slice',
  mummy: 'punch',
  brute: 'heavyChop',
  archer: 'chop',
  rabbit: 'chop',
};
const WEAPON: Partial<Record<MonsterKind, PropName>> = {
  crawler: 'skelBlade',
  stalker: 'skelBlade',
  knight: 'skelAxe',
  warden: 'skelAxe',
  archer: 'crossbow',
};
/** Run clip per kind (big bodies walk fast instead of running). */
const RUN: Partial<Record<MonsterKind, string>> = { witch: 'runB', mummy: 'shamble', brute: 'run', knight: 'walk', warden: 'walk' };

/** A crossbow bolt, a curse orb or a gob of web in flight. */
interface Projectile {
  kind: 'bolt' | 'curse' | 'web';
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  life: number;
  owner: Monster;
  def: RangedDef;
  damage: number;
  obj: THREE.Object3D;
}

export class Monster {
  readonly def: MonsterDef;
  readonly avatar: Body;
  x: number;
  z: number;
  yaw = 0;
  hp: number;
  maxHp: number;
  state: State = 'idle';
  stateTime = 0;
  elite = false;
  /** Random size (§11.5): 1 … 2.5. */
  size = 1;
  /** Height in meters (for hit effects and the ceiling). */
  height = 1.8;
  radius: number;
  reach: number;
  damageK = 1;
  speedK = 1;
  heavy: boolean;
  /** Target for wander / investigate, with its own small flow field. */
  goal = -1;
  goalDist: Int32Array;
  lastSeen = -99;
  /** Damage actually taken from the last player hit (after weaknesses), for the floating numbers. */
  lastDmg = 0;
  cooldown = 0;
  hitDone = false;
  burn = 0;
  burnDps = 0;
  /** Seconds since fire last touched it (the mummy heals only away from fire). */
  sinceFire = 99;
  kx = 0;
  kz = 0;
  thinkTimer = Math.random() * 0.2;
  growlTimer = 2 + Math.random() * 4;
  stepTimer = 0;
  removeAt = -1;
  sinking = 0;
  /** Current walking speed (drives the animation). */
  moveSpeed = 0;
  /** Co-op: the player this monster hunts, and who landed the killing blow. */
  targetId = '';
  killer = '';
  /** The clip it plays, for co-op guests (sent in snapshots). */
  clip = '';
  clipOnce = false;
  clipTs = 1;
  clipSeq = 0;
  /** Co-op guest: a puppet moved by the host's snapshots. */
  puppet = false;
  tx = 0;
  tz = 0;
  tyaw = 0;
  /** Seconds spent far from the player, out of sight (recycled after a while, §11.4). */
  farFor = 0;
  recycled = false;
  /** Rune Vault guards go back to their post when they lose you (§11.2 Return). */
  home = -1;
  homeYaw = 0;
  /** Running from fire or from you: away from this point. */
  fleeX = 0;
  fleeZ = 0;
  fleeFor = 0;
  /** Has run away from you once at low health (it comes back after). */
  fled = false;
  // the Warden and the Rage Brute charge (§11.3)
  canDie = true;
  chargeCooldown = 4;
  chargeX = 0;
  chargeZ = 0;
  chargeHit = false;
  stunFor = 0;
  retreatAfter = false;
  // the new monsters
  rangedCd = 2 + Math.random() * 2;
  aimX = 0;
  aimZ = 0;
  blinkCd = 0;
  summoned = false;
  berserk = false;
  /** Rabbits of one pack share a number; alone, a rabbit loses its nerve. */
  pack = 0;
  /** Seconds the aim line / cast glow has been shown (for the warning visuals). */
  telegraph: THREE.Object3D | null = null;

  constructor(
    readonly id: number,
    readonly kind: MonsterKind,
    models: Models,
    x: number,
    z: number,
    cells: number,
  ) {
    this.def = MONSTERS[kind];
    const d = this.def;
    if (d.model === 'spider' || d.model === 'rabbit') {
      const body = d.model === 'spider' ? new SpiderBody(d.eyes) : new RabbitBody(d.eyes);
      models.adopt(body.model);
      this.avatar = body;
      this.height = PROC_HEIGHT[d.model] * d.scale;
    } else {
      const model = models.character(d.model, d.eyes);
      model.scale.multiplyScalar(d.scale);
      if (d.tint !== undefined) models.tint(model, d.tint, { bandages: kind === 'mummy' });
      if (d.model === 'mage' || d.model === 'barbarian' || d.model === 'rogue') models.eyes(model, d.eyes, kind === 'mummy' ? 0.18 : 0.2);
      this.avatar = new Avatar(model, models.clips);
      const weapon = WEAPON[kind];
      const hand = Models.bone(model, 'handslotr');
      if (hand && weapon) hand.add(models.prop(weapon));
      this.height = HEIGHT[d.model] * d.scale * (d.model === 'mage' ? 0.85 : 1);
    }
    this.x = x;
    this.z = z;
    this.hp = this.maxHp = d.health;
    this.radius = d.radius;
    this.reach = d.reach;
    this.heavy = d.heavy;
    this.goalDist = new Int32Array(cells);
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  get cellX(): number {
    return Math.floor(this.x / CELL);
  }

  get cellY(): number {
    return Math.floor(this.z / CELL);
  }

  get damage(): number {
    return this.def.damage * this.damageK * (this.berserk ? 1.3 : 1) * (this.elite ? 1.3 : 1);
  }

  get chaseSpeed(): number {
    return this.def.chaseSpeed * this.speedK * (this.berserk ? 1.35 : 1);
  }

  get wanderSpeed(): number {
    return this.def.wanderSpeed * this.speedK;
  }

  /** "Giant Mummy", "Mummy": the name the HUD shows. */
  get title(): string {
    return (this.size >= 1.7 ? 'Giant ' : '') + this.def.name;
  }

  set(state: State): void {
    this.state = state;
    this.stateTime = 0;
  }
}

/** All monsters on the floor: perception, state machine, steering and animation (§11). */
export class Monsters {
  readonly group = new THREE.Group();
  list: Monster[] = [];
  /** Glow texture for curse orbs and webs (set by the game). */
  glowTex: THREE.Texture | null = null;
  private nextId = 1;
  private nextPack = 1;
  private tmp = new THREE.Vector3();
  private shots: Projectile[] = [];
  /** How many chasers stand in each cell (flanking: the next one tries another way). */
  private crowd = new Map<number, number>();
  /** Co-op guest: where hits on puppets go (to the host). */
  remote: { hit(m: Monster, amount: number, type: DamageType, fx: number, fz: number, kb: number): void; ignite(m: Monster, dps: number, seconds: number): void } | null = null;

  constructor(
    private models: Models,
    private events: MonsterEvents,
  ) {}

  spawn(
    kind: MonsterKind,
    cell: number,
    maze: Maze,
    opts: { rise?: boolean; elite?: boolean; guard?: boolean; yaw?: number; size?: number; pack?: number; lurk?: boolean; id?: number } = {},
  ): Monster {
    const x = ((cell % maze.w) + 0.5) * CELL;
    const z = (Math.floor(cell / maze.w) + 0.5) * CELL;
    const m = new Monster(opts.id ?? this.nextId++, kind, this.models, x, z, maze.w * maze.h);
    this.record(m);
    m.yaw = opts.yaw ?? Math.random() * Math.PI * 2;
    // a random size (§11.5), kept under the ceiling
    const roll = opts.size ?? rollMonsterSize(kind, Math.random(), Math.random());
    const size = Math.max(1, Math.min(roll, (WALL_H - 0.3) / m.height));
    if (size > 1.001) this.resize(m, size);
    if (opts.elite) {
      m.elite = true;
      m.hp = m.maxHp = m.maxHp * 2;
      m.avatar.model.scale.multiplyScalar(1.08);
    }
    if (opts.pack) m.pack = opts.pack;
    if (opts.guard) {
      m.home = cell;
      m.homeYaw = m.yaw;
    }
    if (opts.lurk && kind === 'spider') {
      m.set('lurk');
      m.avatar.play('idle', { fade: 0 });
    } else if (opts.rise) {
      m.set('rise');
      m.avatar.play('rise', { once: true, fade: 0 });
    } else if (opts.guard) {
      m.set('guard');
      m.avatar.play('idleCombat', { fade: 0 });
    } else {
      m.set('idle');
      m.avatar.play('idle', { fade: 0 });
    }
    m.avatar.root.position.set(m.x, 0, m.z);
    m.avatar.root.rotation.y = m.yaw + Math.PI;
    this.placeBody(m);
    this.group.add(m.avatar.root);
    this.list.push(m);
    return m;
  }

  /** Remember the clip each monster plays so the host can send it to co-op guests. */
  private record(m: Monster): void {
    const body = m.avatar;
    const play = body.play.bind(body);
    body.play = (name: string, o: PlayOptions = {}) => {
      if (name !== body.current || o.restart) m.clipSeq = (m.clipSeq + 1) & 255;
      m.clip = name;
      m.clipOnce = !!o.once;
      m.clipTs = o.timeScale ?? 1;
      play(name, o);
    };
  }

  // ---------- co-op guests: puppets that follow the host's snapshots ----------

  /** Snapshot row: [id, kind, size×100, x×100, z×100, yaw×100, state, hp%, elite, clip, once, ts×100, seq]. */
  snapshot(clips: string[]): number[][] {
    const out: number[][] = [];
    for (const m of this.list) {
      out.push([
        m.id,
        KIND_ORDER.indexOf(m.kind),
        Math.round(m.size * 100),
        Math.round(m.x * 100),
        Math.round(m.z * 100),
        Math.round(m.yaw * 100),
        STATE_ORDER.indexOf(m.state),
        Math.round((Math.max(0, m.hp) / m.maxHp) * 100),
        m.elite ? 1 : 0,
        Math.max(0, clips.indexOf(m.clip)),
        m.clipOnce ? 1 : 0,
        Math.round(m.clipTs * 100),
        m.clipSeq,
      ]);
    }
    return out;
  }

  /** Make the puppets match a host snapshot. */
  applySnapshot(rows: number[][], clips: string[], maze: Maze): void {
    const seen = new Set<number>();
    for (const r of rows) {
      const [id, ki, size100, x100, z100, yaw100, si, hp, elite, ci, once, ts100, seq] = r;
      const kind = KIND_ORDER[ki];
      if (!kind) continue;
      seen.add(id);
      let m = this.list.find((o) => o.id === id);
      if (!m) {
        const cell = Math.floor(z100 / 100 / CELL) * maze.w + Math.floor(x100 / 100 / CELL);
        m = this.spawn(kind, Math.max(0, Math.min(maze.w * maze.h - 1, cell)), maze, { id, size: size100 / 100, yaw: yaw100 / 100 });
        m.puppet = true;
        m.elite = !!elite;
        m.x = m.tx = x100 / 100;
        m.z = m.tz = z100 / 100;
        m.clipSeq = -1;
      }
      m.tx = x100 / 100;
      m.tz = z100 / 100;
      m.tyaw = yaw100 / 100;
      const st = STATE_ORDER[si] ?? 'idle';
      if (st !== m.state) m.set(st);
      m.hp = (hp / 100) * m.maxHp;
      const clip = clips[ci];
      if (clip && seq !== m.clipSeq) {
        m.clipSeq = seq;
        m.avatar.play(clip, { once: !!once, timeScale: ts100 / 100, restart: true, fade: 0.12 });
        m.clipSeq = seq;
      } else if (clip) m.avatar.play(clip, { timeScale: ts100 / 100 });
    }
    const gone = this.list.filter((m) => !seen.has(m.id));
    if (gone.length) {
      gone.forEach((m) => this.removeMonster(m));
      this.list = this.list.filter((m) => !gone.includes(m));
    }
  }

  /** Move puppets smoothly toward their last known place. */
  updatePuppets(dt: number, w: MonsterWorld): void {
    const k = Math.min(1, dt * 10);
    for (const m of this.list) {
      const ox = m.x;
      const oz = m.z;
      const jump = Math.hypot(m.tx - m.x, m.tz - m.z) > 4;
      m.x = jump ? m.tx : m.x + (m.tx - m.x) * k;
      m.z = jump ? m.tz : m.z + (m.tz - m.z) * k;
      let dy = m.tyaw - m.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      m.yaw += dy * k;
      m.moveSpeed = Math.hypot(m.x - ox, m.z - oz) / Math.max(dt, 1e-3);
      const root = m.avatar.root;
      root.position.x = m.x;
      root.position.z = m.z;
      this.placeBody(m);
      if (m.state === 'dead') {
        m.sinking += dt;
        if (m.sinking > 2) root.position.y = -(m.sinking - 2) * 0.9 * Math.max(1, m.size);
      }
      root.rotation.y = m.state === 'lurk' || m.state === 'drop' ? -m.yaw : m.yaw + Math.PI;
      const near = Math.hypot(m.x - w.camX, m.z - w.camZ) < w.viewDistance + 2 + m.size;
      root.visible = near;
      if (near) m.avatar.update(dt);
    }
  }

  /** A new pack number for rabbits spawned together. */
  newPack(): number {
    return this.nextPack++;
  }

  private resize(m: Monster, size: number): void {
    const s = sizeStats(size);
    m.size = size;
    m.avatar.model.scale.multiplyScalar(size);
    m.height *= size;
    m.hp = m.maxHp = Math.round(m.def.health * s.health);
    m.damageK = s.damage;
    m.reach = m.def.reach * s.reach;
    m.speedK = s.speed;
    m.radius = Math.min(1.15, m.def.radius * s.radius);
    m.heavy = m.def.heavy || s.heavy;
  }

  get aliveCount(): number {
    return this.list.filter((m) => m.alive).length;
  }

  clear(): void {
    for (const m of this.list) this.removeMonster(m);
    this.list = [];
    for (const p of this.shots) p.obj.removeFromParent();
    this.shots = [];
  }

  /** Remove a monster at once, without a death (shader warm-up stand-ins). */
  discard(m: Monster): void {
    this.removeMonster(m);
    this.list = this.list.filter((x) => x !== m);
  }

  private removeMonster(m: Monster): void {
    m.telegraph?.removeFromParent();
    m.avatar.model.traverse((c) => this.models.release(c));
    this.models.release(m.avatar.model);
    m.avatar.dispose();
  }

  /** Has not noticed you: idle, wandering, guarding or only investigating a noise. */
  unaware(m: Monster): boolean {
    return m.state === 'idle' || m.state === 'wander' || m.state === 'guard' || m.state === 'investigate';
  }

  /** Damage from the player. Returns true if it killed the monster. */
  damage(m: Monster, amount: number, type: DamageType, fromX: number, fromZ: number, knockback: number): boolean {
    if (!m.alive) return false;
    if (m.puppet) {
      // co-op guest: the host decides; show the number now, send the hit
      m.lastDmg = afterWeakness(m.def, amount, type) * (m.state === 'tired' ? 1.5 : 1);
      this.remote?.hit(m, amount, type, fromX, fromZ, knockback);
      return false;
    }
    let dmg = afterWeakness(m.def, amount, type);
    // the Rage Brute is open after a charge: out of breath, it takes 50% more (§11.5)
    if (m.state === 'tired') dmg *= 1.5;
    if (type === 'fire') m.sinceFire = 0;
    m.lastDmg = dmg;
    m.hp -= dmg;
    if (m.kind === 'warden') return this.damageWarden(m, type);
    if (m.hp <= 0) {
      this.kill(m);
      return true;
    }
    // getting hit always wakes a monster up
    m.lastSeen = -99;
    if (m.state === 'lurk') this.drop(m);
    if (m.state === 'guard' || m.state === 'idle' || m.state === 'wander' || m.state === 'investigate') m.set('chase');
    // the brute snaps at half health
    if (m.kind === 'brute' && !m.berserk && m.hp < m.maxHp * 0.5) {
      m.berserk = true;
      this.events.sound('roar', m);
      this.events.burst?.(m.x, m.height * 0.7, m.z, 20, 0xff3a1a);
    }
    // the witch calls up the dead once she is hurt
    if (m.kind === 'witch' && !m.summoned && m.hp < m.maxHp * 0.6 && m.state !== 'blink') {
      m.summoned = true;
      this.cancelTelegraph(m);
      m.set('summon');
      m.avatar.play('summon', { once: true, fade: 0.1, restart: true });
      this.events.sound('cackle', m);
      return false;
    }
    // cowards run: rabbits when hurt, others at their flee threshold (once)
    const flee = m.def.fleeBelow ?? 0;
    if (flee > 0 && !m.fled && m.hp < m.maxHp * flee && m.state !== 'tired') {
      m.fled = m.kind !== 'rabbit';
      this.fleeFrom(m, fromX, fromZ, m.kind === 'rabbit' ? 2.5 : 4);
      if (m.kind === 'rabbit') this.events.sound('squeal', m);
      return false;
    }
    if (!m.heavy || dmg >= 20) {
      const dx = m.x - fromX;
      const dz = m.z - fromZ;
      const d = Math.hypot(dx, dz) || 1;
      const k = m.heavy ? knockback * 0.3 : knockback;
      m.kx += (dx / d) * k * 4;
      m.kz += (dz / d) * k * 4;
      if (m.state !== 'rise' && m.state !== 'charge' && m.state !== 'summon') {
        this.cancelTelegraph(m);
        m.set('stagger');
        m.avatar.play('hit', { once: true, fade: 0.05, restart: true, timeScale: 1.4 });
      }
    }
    return false;
  }

  private fleeFrom(m: Monster, x: number, z: number, seconds: number): void {
    this.cancelTelegraph(m);
    m.fleeX = x;
    m.fleeZ = z;
    m.fleeFor = seconds;
    m.set('flee');
  }

  /** §11.3: the Warden shrugs off knockback; grenades stun it, fire makes it back off, 0 HP stuns it for 15 s (Floors 3–5). */
  private damageWarden(m: Monster, type: DamageType): boolean {
    m.lastSeen = -99;
    if (m.hp <= 0) {
      if (m.canDie) {
        this.kill(m);
        this.events.wardenDown?.(m, true);
        return true;
      }
      m.hp = 0;
      this.stun(m, WARDEN.stunSeconds, true);
      this.events.wardenDown?.(m, false);
      return false;
    }
    if (m.state === 'stunned') return false;
    if (type === 'explosive') this.stun(m, WARDEN.grenadeStun, false);
    else if (type === 'fire' && m.state !== 'charge') {
      m.fleeFor = WARDEN.fireBackOff;
      m.set('flee');
    } else if (m.state === 'guard' || m.state === 'idle' || m.state === 'wander' || m.state === 'investigate') m.set('chase');
    return false;
  }

  private stun(m: Monster, seconds: number, retreat: boolean): void {
    m.stunFor = seconds;
    m.retreatAfter = retreat;
    m.set('stunned');
    m.avatar.play('sitDown', { once: true, fade: 0.15, restart: true });
  }

  ignite(m: Monster, dps: number, seconds: number): void {
    if (m.puppet) {
      this.remote?.ignite(m, dps, seconds);
      return;
    }
    // old bandages burn long (§11.5 mummy)
    const k = m.kind === 'mummy' ? 2 : 1;
    m.burn = Math.max(m.burn, seconds * k);
    m.burnDps = dps;
    m.sinceFire = 0;
  }

  kill(m: Monster): void {
    if (!m.alive) return;
    m.hp = 0;
    this.cancelTelegraph(m);
    m.set('dead');
    m.avatar.play(m.def.model === 'mage' || m.def.model === 'barbarian' || m.def.model === 'rogue' ? 'death' : 'collapse', { once: true, fade: 0.1 });
    m.avatar.root.position.y = 0;
    m.avatar.root.rotation.x = 0;
    m.removeAt = 3.2;
    this.events.sound('collapse', m);
    this.events.died(m);
    // a rabbit left alone loses its nerve
    if (m.pack) for (const o of this.list) if (o.alive && o.pack === m.pack && this.packAlive(o.pack) <= 1) o.fled = false;
  }

  private packAlive(pack: number): number {
    let n = 0;
    for (const o of this.list) if (o.alive && o.pack === pack) n++;
    return n;
  }

  /** Shift crush (§5.2): monsters off a sigil take their share of crush damage. */
  crush(maze: Maze): number {
    let killed = 0;
    for (const m of this.list) {
      if (!m.alive) continue;
      const c = m.cellY * maze.w + m.cellX;
      if (maze.flags[c] & FLAG_SIGIL) continue;
      // spiders on the ceiling are out of the way of the pillars
      if (m.state === 'lurk') continue;
      m.hp -= m.maxHp * m.def.crush;
      if (m.hp <= 0) {
        this.kill(m);
        killed++;
      }
    }
    return killed;
  }

  /** A noise the monsters may hear (§8.2): `field` = steps from the noise to every cell. */
  hear(field: Int32Array, radius: number, goal: number, maze: Maze): void {
    for (const m of this.list) {
      if (m.state !== 'idle' && m.state !== 'wander' && m.state !== 'investigate') continue;
      // the Warden hunts by sound (§11.3): it hears much farther than the rest
      const steps = (m.kind === 'warden' ? Math.max(radius, WARDEN.hearRange) : radius) / CELL;
      const d = field[m.cellY * maze.w + m.cellX];
      if (d < 0 || d > steps) continue;
      this.setGoal(m, goal, maze);
      m.set('investigate');
    }
  }

  /** A monster that spots you calls the others near it (a rabbit's scream carries further). */
  private alertOthers(src: Monster, w: MonsterWorld): void {
    const range = src.kind === 'rabbit' ? 22 : 12;
    const goal = Math.floor(w.pz / CELL) * w.maze.w + Math.floor(w.px / CELL);
    for (const m of this.list) {
      if (m === src || !m.alive) continue;
      if (m.state !== 'idle' && m.state !== 'wander' && m.state !== 'investigate') continue;
      if (Math.hypot(m.x - src.x, m.z - src.z) > range) continue;
      this.setGoal(m, goal, w.maze);
      m.set('investigate');
    }
  }

  private setGoal(m: Monster, cell: number, maze: Maze): void {
    m.goal = cell;
    bfs(maze, [cell], Infinity, m.goalDist);
  }

  /** The walls changed (Shift or grenade): refresh paths. */
  mazeChanged(maze: Maze): void {
    for (const m of this.list) if (m.goal >= 0) bfs(maze, [m.goal], Infinity, m.goalDist);
  }

  update(dt: number, w: MonsterWorld, rng: Rng): void {
    const maze = w.maze;
    // where the chasers are (flanking)
    this.crowd.clear();
    for (const m of this.list) {
      if (!m.alive || m.state !== 'chase') continue;
      const c = m.cellY * maze.w + m.cellX;
      this.crowd.set(c, (this.crowd.get(c) ?? 0) + 1);
    }
    const base = w;
    for (const m of this.list) {
      w = base.targets && base.targets.length > 1 ? this.viewFor(m, base) : base;
      m.stateTime += dt;
      if (m.state === 'dead') {
        m.removeAt -= dt;
        if (m.removeAt < 1.2) m.sinking += dt;
        m.avatar.root.position.y = -m.sinking * 0.9 * Math.max(1, m.size);
        this.animate(m, dt, w);
        continue;
      }
      m.sinceFire += dt;
      if (m.burn > 0) {
        m.burn -= dt;
        m.sinceFire = 0;
        m.hp -= m.burnDps * dt;
        if (m.hp <= 0) {
          if (m.kind === 'warden') this.damageWarden(m, 'fire');
          else {
            this.kill(m);
            continue;
          }
        }
      }
      // the mummy knits itself back together, unless fire touched it lately
      if (m.kind === 'mummy' && m.sinceFire > 5 && m.hp < m.maxHp) m.hp = Math.min(m.maxHp, m.hp + 2.5 * dt);
      if (m.cooldown > 0) m.cooldown -= dt;
      if (m.chargeCooldown > 0) m.chargeCooldown -= dt;
      if (m.rangedCd > 0) m.rangedCd -= dt;
      if (m.blinkCd > 0) m.blinkCd -= dt;
      // fire-fearing monsters back away from flames (§11.2 Flee)
      if (m.def.fearsFire && m.state !== 'flee' && m.state !== 'rise' && m.state !== 'attack' && m.state !== 'lurk' && m.state !== 'drop') {
        for (const f of w.fires) {
          if (Math.hypot(f.x - m.x, f.z - m.z) < f.r + 1.5) {
            this.fleeFrom(m, f.x, f.z, 3);
            break;
          }
        }
      }
      // far, unseen monsters are recycled to free the slot for one nearer the action (§11.4)
      const steps = w.playerDist[m.cellY * maze.w + m.cellX];
      const remote = steps < 0 || steps > MONSTER_RULES.recycleSteps;
      m.farFor = remote && !m.elite && m.kind !== 'warden' && m.state !== 'guard' && m.state !== 'chase' ? m.farFor + dt : 0;
      if (m.farFor >= MONSTER_RULES.recycleAfter) {
        m.recycled = true;
        continue;
      }
      m.thinkTimer -= dt;
      if (m.thinkTimer <= 0) {
        // distant monsters think once a second, near ones five times a second (§19.6)
        const far = Math.hypot(w.px - m.x, w.pz - m.z) > MONSTER_RULES.farRange;
        m.thinkTimer = far ? MONSTER_RULES.farThink : MONSTER_RULES.think;
        this.think(m, w, rng);
      }
      this.act(m, dt, w);
      this.animate(m, dt, w);
    }
    w = base;
    this.separate(maze);
    this.updateShots(dt, w);
    // remove the fallen
    const gone = this.list.filter((m) => m.recycled || (m.state === 'dead' && m.removeAt <= 0));
    if (gone.length) {
      gone.forEach((m) => this.removeMonster(m));
      this.list = this.list.filter((m) => !gone.includes(m));
    }
  }

  /** Co-op: the world as one monster sees it, aimed at the nearest living player (sticky). */
  private viewFor(m: Monster, w: MonsterWorld): MonsterWorld {
    const ts = w.targets!;
    const cell = m.cellY * w.maze.w + m.cellX;
    const steps = (t: MonsterTarget) => {
      if (!t.alive) return 1e9;
      const d = t.dist[cell];
      return d < 0 ? 1e6 + Math.hypot(t.x - m.x, t.z - m.z) : d;
    };
    let best = ts.find((t) => t.id === m.targetId) ?? ts[0];
    let bestD = steps(best) - 2; // keep the current prey unless another is clearly nearer
    for (const t of ts) {
      const d = steps(t);
      if (d < bestD) {
        best = t;
        bestD = d;
      }
    }
    m.targetId = best.id;
    return { ...w, px: best.x, pz: best.z, playerDist: best.dist, playerAlive: best.alive, seeRange: best.seeRange };
  }

  private canSee(m: Monster, w: MonsterWorld): boolean {
    if (!w.playerAlive) return false;
    const dx = w.px - m.x;
    const dz = w.pz - m.z;
    const d = Math.hypot(dx, dz);
    if (d > w.seeRange) return false;
    // 110° cone unless very close or already hunting (a spider overhead sees all around)
    if (d > 4 && m.state !== 'chase' && m.state !== 'attack' && m.state !== 'lurk' && m.state !== 'aim') {
      const fx = -Math.sin(m.yaw);
      const fz = -Math.cos(m.yaw);
      if ((dx * fx + dz * fz) / d < Math.cos((55 * Math.PI) / 180)) return false;
    }
    return raycastWalls(w.maze, m.x, m.z, dx / d, dz / d, d) >= d - 0.05;
  }

  private spot(m: Monster, w: MonsterWorld): void {
    m.set('chase');
    const cry: MonsterSound = m.kind === 'spider' ? 'hiss' : m.kind === 'witch' ? 'cackle' : m.kind === 'mummy' ? 'moan' : m.kind === 'rabbit' ? 'squeal' : 'growl';
    this.events.sound(cry, m);
    this.alertOthers(m, w);
  }

  private think(m: Monster, w: MonsterWorld, rng: Rng): void {
    const maze = w.maze;
    const busy: State[] = ['rise', 'stagger', 'attack', 'flee', 'roar', 'charge', 'stunned', 'drop', 'aim', 'blink', 'summon', 'tired'];
    if (busy.includes(m.state)) return;
    if (m.state === 'retreat') {
      if (m.cellY * maze.w + m.cellX === m.goal || m.stateTime > 30) {
        // back in its lair: healed, and listening again
        m.hp = m.maxHp;
        m.set('idle');
        m.goal = -1;
      }
      return;
    }
    const sees = this.canSee(m, w);
    if (sees) m.lastSeen = w.time;
    const d = Math.hypot(w.px - m.x, w.pz - m.z);

    if (m.state === 'lurk') {
      // a spider waits on the ceiling until you walk under it (§11.5)
      if (w.playerAlive && (d < 2.6 || (sees && d < 4.2))) this.drop(m);
      return;
    }
    if (m.state === 'guard') {
      if (sees && d < 12) this.spot(m, w);
      return;
    }
    if (sees && m.state !== 'chase' && m.state !== 'kite') {
      this.spot(m, w);
      return;
    }
    if (m.state === 'kite') {
      if (!sees || d > (m.def.ranged?.min ?? 5) + 2.5 || m.stateTime > 3) m.set('chase');
      return;
    }
    if (m.state === 'chase') {
      if (!w.playerAlive) {
        m.set('wander');
        m.goal = -1;
        return;
      }
      if (w.time - m.lastSeen > 7) {
        // lost the trail: a guard goes back to its post, the rest search where the player was last
        this.setGoal(m, m.home >= 0 ? m.home : Math.floor(w.pz / CELL) * maze.w + Math.floor(w.px / CELL), maze);
        m.set('investigate');
        return;
      }
      // a rabbit alone runs away (and its pack mates are gone)
      if (m.kind === 'rabbit' && m.pack && this.packAlive(m.pack) <= 1 && d < 8) {
        this.fleeFrom(m, w.px, w.pz, 3);
        return;
      }
      // the witch vanishes when you get close (§11.5)
      if (m.kind === 'witch' && d < 3.4 && m.blinkCd <= 0) {
        m.set('blink');
        m.blinkCd = 9;
        this.events.sound('blink', m);
        this.events.burst?.(m.x, m.height * 0.6, m.z, 26, 0x7a3aff);
        return;
      }
      // ranged attackers: keep your distance, aim, shoot (§11.5)
      const r = m.def.ranged;
      if (r && sees) {
        if (m.kind === 'archer' && d < r.min) {
          m.set('kite');
          return;
        }
        if (d >= r.min && d <= r.max && m.rangedCd <= 0) {
          m.set('aim');
          m.aimX = w.px;
          m.aimZ = w.pz;
          this.startTelegraph(m);
          if (m.kind === 'archer') m.avatar.play('aim', { fade: 0.15 });
          else if (m.kind === 'witch') m.avatar.play('cast', { once: true, fade: 0.1, restart: true, timeScale: (m.avatar.duration('cast') * 0.55) / r.aim });
          else m.avatar.play('chop', { once: true, fade: 0.1, restart: true });
          if (m.kind === 'witch') this.events.sound('cast', m);
          if (m.kind === 'spider') this.events.sound('hiss', m);
          return;
        }
      }
      // charging: the Warden and the Rage Brute (§11.3, §11.5)
      if ((m.kind === 'warden' || m.kind === 'brute') && sees && m.chargeCooldown <= 0) {
        const min = m.kind === 'warden' ? WARDEN.charge.minDist : 4.5;
        const max = m.kind === 'warden' ? WARDEN.charge.maxDist : 13;
        if (d >= min && d <= max) {
          m.set('roar');
          const roar = m.kind === 'warden' ? WARDEN.charge.roar : 0.8;
          m.avatar.play('taunt', { once: true, fade: 0.1, restart: true, timeScale: m.avatar.duration('taunt') / roar });
          this.events.sound('roar', m);
        }
      }
      return;
    }
    if (m.state === 'investigate') {
      const arrived = m.goal >= 0 && m.cellY * maze.w + m.cellX === m.goal;
      if (arrived && m.home >= 0 && m.goal === m.home) {
        m.yaw = m.homeYaw;
        m.set('guard');
        m.avatar.play('idleCombat');
      } else if (m.goal < 0 || arrived || m.stateTime > 25) {
        m.set('idle');
        m.goal = -1;
      }
      return;
    }
    if (m.state === 'idle' && m.stateTime > 1.5 + rng.next() * 3) {
      // wander to a random open cell a few steps away
      const here = m.cellY * maze.w + m.cellX;
      bfs(maze, [here], 7, m.goalDist);
      const options: number[] = [];
      for (let i = 0; i < m.goalDist.length; i++) {
        if (m.goalDist[i] >= 3 && !(maze.flags[i] & FLAG_ROOM)) options.push(i);
      }
      if (options.length) {
        this.setGoal(m, rng.pick(options), maze);
        m.set('wander');
      }
      return;
    }
    if (m.state === 'wander' && (m.cellY * maze.w + m.cellX === m.goal || m.stateTime > 20)) {
      m.set('idle');
      m.goal = -1;
    }
  }

  /** The spider lets go of the ceiling. */
  private drop(m: Monster): void {
    m.set('drop');
    m.avatar.play('idle', { fade: 0 });
    this.events.sound('hiss', m);
  }

  /**
   * Next point to walk to: downhill on a flow field. While chasing, a cell another chaser already
   * fills counts as one step longer, so the pack spreads out and comes at you from other sides.
   */
  private steer(m: Monster, field: Int32Array, maze: Maze, out: THREE.Vector3, flank = false, uphill = false): boolean {
    const cx = m.cellX;
    const cy = m.cellY;
    const here = field[cy * maze.w + cx];
    if (here < 0 || (here === 0 && !uphill)) return false;
    let best = -1;
    let bestD = uphill ? here : here + (flank ? 0.5 : 0);
    for (const d of DIRS) {
      if (hasWall(maze, cx, cy, d)) continue;
      const n = (cy + DY[d]) * maze.w + cx + DX[d];
      if (field[n] < 0) continue;
      let v = field[n];
      if (flank) v += Math.min(2, this.crowd.get(n) ?? 0) * 1.1;
      if (uphill ? v > bestD : v < bestD) {
        bestD = v;
        best = d;
      }
    }
    if (best < 0) return false;
    out.set((cx + DX[best] + 0.5) * CELL, 0, (cy + DY[best] + 0.5) * CELL);
    return true;
  }

  private act(m: Monster, dt: number, w: MonsterWorld): void {
    const maze = w.maze;
    const dx = w.px - m.x;
    const dz = w.pz - m.z;
    const dist = Math.hypot(dx, dz);
    let speed = 0;
    let tx = m.x;
    let tz = m.z;

    switch (m.state) {
      case 'rise':
        if (m.stateTime > m.avatar.duration('rise') * 0.9) m.set('idle');
        break;
      case 'lurk':
        // hanging upside down under the ceiling
        m.yaw = turn(m.yaw, Math.atan2(-dx, -dz), dt * 1.5);
        break;
      case 'drop':
        if (m.stateTime >= 0.38) {
          m.set('chase');
          this.events.sound('thud', m);
          if (dist < 5.5) this.events.jumpscare?.(m);
          m.cooldown = 0;
        }
        break;
      case 'stagger':
        if (m.stateTime > 0.45) m.set('chase');
        break;
      case 'flee': {
        // back away from the fire (or from you), then come back for you
        const ax = m.x - m.fleeX;
        const az = m.z - m.fleeZ;
        const al = Math.hypot(ax, az) || 1;
        if (this.steer(m, w.playerDist, maze, this.tmp, false, true) && Math.hypot(m.fleeX - w.px, m.fleeZ - w.pz) < 3) {
          tx = this.tmp.x;
          tz = this.tmp.z;
        } else {
          tx = m.x + (ax / al) * 2;
          tz = m.z + (az / al) * 2;
        }
        speed = m.chaseSpeed * 0.85;
        m.fleeFor -= dt;
        if (m.fleeFor <= 0) m.set('chase');
        break;
      }
      case 'kite':
        // the archer backs off to shooting range
        if (this.steer(m, w.playerDist, maze, this.tmp, false, true)) {
          tx = this.tmp.x;
          tz = this.tmp.z;
          speed = m.chaseSpeed * 0.8;
        }
        break;
      case 'aim': {
        const r = m.def.ranged!;
        // track you while aiming; the shot goes where you were at the end
        m.yaw = turn(m.yaw, Math.atan2(-dx, -dz), dt * 6);
        if (m.stateTime < r.aim * 0.8) {
          m.aimX = w.px;
          m.aimZ = w.pz;
        }
        this.updateTelegraph(m, w);
        if (m.stateTime >= r.aim) {
          this.cancelTelegraph(m);
          this.fire(m, r);
          m.rangedCd = r.cooldown * (0.85 + Math.random() * 0.3);
          if (m.kind === 'archer') m.avatar.play('shoot', { once: true, fade: 0.05, restart: true });
          m.set('chase');
          m.cooldown = Math.max(m.cooldown, 0.5);
        }
        break;
      }
      case 'blink':
        // gone in a puff of smoke, back a few corridors away
        if (m.stateTime >= 0.3 && !m.hitDone) {
          m.hitDone = true;
          this.teleport(m, w);
        }
        if (m.stateTime >= 0.3 && m.stateTime < 0.75) m.avatar.root.scale.setScalar(Math.max(0.01, (m.stateTime - 0.3) / 0.45));
        else if (m.stateTime < 0.3) m.avatar.root.scale.setScalar(Math.max(0.01, 1 - m.stateTime / 0.3));
        if (m.stateTime >= 0.75) {
          m.hitDone = false;
          m.avatar.root.scale.setScalar(1);
          m.set('chase');
          m.rangedCd = Math.min(m.rangedCd, 0.8);
        }
        break;
      case 'summon':
        m.yaw = turn(m.yaw, Math.atan2(-dx, -dz), dt * 4);
        if (m.stateTime >= 1.1 && !m.hitDone) {
          m.hitDone = true;
          this.raise(m, w);
        }
        if (m.stateTime >= 1.6) {
          m.hitDone = false;
          m.set('chase');
        }
        break;
      case 'roar': {
        const roar = m.kind === 'warden' ? WARDEN.charge.roar : 0.8;
        m.yaw = turn(m.yaw, Math.atan2(-dx, -dz), dt * 5);
        if (m.stateTime >= roar) {
          m.set('charge');
          m.chargeX = dx / (dist || 1);
          m.chargeZ = dz / (dist || 1);
          m.chargeHit = false;
          m.yaw = Math.atan2(-m.chargeX, -m.chargeZ);
          m.avatar.play('run', { fade: 0.1, timeScale: 1.6 });
        }
        break;
      }
      case 'charge': {
        const brute = m.kind === 'brute';
        const step = (brute ? 8 : WARDEN.charge.speed) * dt;
        const bx = m.x;
        const bz = m.z;
        m.x += m.chargeX * step;
        m.z += m.chargeZ * step;
        const p0 = { x: m.x, z: m.z };
        resolveCircle(maze, p0, m.radius);
        const blocked = Math.hypot(p0.x - m.x, p0.z - m.z) > step * 0.6;
        m.x = p0.x;
        m.z = p0.z;
        m.moveSpeed = Math.hypot(m.x - bx, m.z - bz) / Math.max(dt, 1e-4);
        if (!m.chargeHit && w.playerAlive && dist <= m.reach) {
          m.chargeHit = true;
          this.events.attackPlayer(m, m.damage * (brute ? 1.2 : 1), undefined, m.targetId);
        }
        if (m.chargeHit || blocked || m.stateTime >= (brute ? 1.6 : WARDEN.charge.seconds)) {
          m.chargeCooldown = brute ? 8 : WARDEN.charge.every;
          if (brute) {
            // out of breath: your opening (§11.5)
            m.set('tired');
            m.avatar.play('sitDown', { once: true, fade: 0.15, restart: true });
            this.events.sound('pant', m);
            if (blocked) this.events.sound('thud', m);
          } else if (blocked && !m.chargeHit) this.stun(m, 1.6, false);
          else m.set('chase');
        }
        return;
      }
      case 'tired':
        if (m.stateTime > m.avatar.duration('sitDown') * 0.95 && m.stateTime < 2) m.avatar.play('sitIdle', { fade: 0.2 });
        if (m.stateTime >= 2.5) {
          m.avatar.play('sitUp', { once: true, fade: 0.15, restart: true });
          m.set('stagger');
        }
        break;
      case 'stunned':
        m.stunFor -= dt;
        if (m.stateTime > m.avatar.duration('sitDown') * 0.95) m.avatar.play('sitIdle', { fade: 0.2 });
        if (m.stunFor <= 0) {
          m.avatar.play('sitUp', { once: true, fade: 0.15, restart: true });
          if (m.retreatAfter) {
            // back to a far corner to heal, then it hunts again (§11.3)
            m.retreatAfter = false;
            m.hp = Math.max(m.hp, m.maxHp * 0.3);
            let far = -1;
            let best = -1;
            for (let i = 0; i < w.playerDist.length; i++) if (w.playerDist[i] > best && !(maze.flags[i] & FLAG_ROOM)) (best = w.playerDist[i]), (far = i);
            if (far >= 0) this.setGoal(m, far, maze);
            m.set('retreat');
          } else m.set('chase');
        }
        break;
      case 'retreat':
        if (m.stateTime < 1) break;
        if (m.goal >= 0 && this.steer(m, m.goalDist, maze, this.tmp)) {
          tx = this.tmp.x;
          tz = this.tmp.z;
          speed = m.chaseSpeed;
        }
        break;
      case 'chase': {
        if (!w.playerAlive) break;
        const direct = dist < 9 && raycastWalls(maze, m.x, m.z, dx / dist, dz / dist, dist) >= dist - 0.05;
        // ranged monsters hold their ground at a good distance while reloading
        const r = m.def.ranged;
        const holdBack = !!r && m.kind !== 'spider' && direct && dist < r.max * 0.8 && dist > r.min && m.rangedCd > 0.6;
        if (direct || (m.cellX === Math.floor(w.px / CELL) && m.cellY === Math.floor(w.pz / CELL))) {
          tx = w.px;
          tz = w.pz;
        } else if (this.steer(m, w.playerDist, maze, this.tmp, true)) {
          tx = this.tmp.x;
          tz = this.tmp.z;
        }
        speed = holdBack ? 0 : m.chaseSpeed;
        if (holdBack) m.yaw = turn(m.yaw, Math.atan2(-dx, -dz), dt * 5);
        if (direct && dist <= m.reach && m.cooldown <= 0) {
          m.set('attack');
          m.hitDone = false;
          const clip = ATTACK_CLIP[m.kind];
          // time the swing so the blow lands at `windup`
          m.avatar.play(clip, { once: true, fade: 0.08, restart: true, timeScale: (m.avatar.duration(clip) * 0.45) / m.def.windup });
          this.events.sound('swing', m);
        }
        m.growlTimer -= dt;
        if (m.growlTimer <= 0) {
          m.growlTimer = 3 + Math.random() * 4;
          this.events.sound(m.kind === 'mummy' ? 'moan' : m.kind === 'spider' ? 'hiss' : m.kind === 'witch' ? 'cackle' : m.kind === 'rabbit' ? 'squeal' : 'growl', m);
        }
        break;
      }
      case 'attack': {
        // keep facing the player during the wind-up
        if (m.stateTime < m.def.windup) m.yaw = turn(m.yaw, Math.atan2(-dx, -dz), dt * 6);
        // rabbits and spiders leap at you
        if ((m.kind === 'rabbit' || m.kind === 'spider') && m.stateTime < m.def.windup && dist > 0.8) {
          tx = w.px;
          tz = w.pz;
          speed = m.chaseSpeed * 0.7;
        }
        if (!m.hitDone && m.stateTime >= m.def.windup) {
          m.hitDone = true;
          const facing = (dx * -Math.sin(m.yaw) + dz * -Math.cos(m.yaw)) / Math.max(dist, 1e-3);
          if (w.playerAlive && dist <= m.reach + 0.45 && facing > 0.35) {
            const g = m.def.grab;
            this.events.attackPlayer(m, m.damage, g ? { slow: { k: g.slow, seconds: g.seconds } } : undefined, m.targetId);
          }
        }
        if (m.stateTime >= m.def.windup + 0.45) {
          m.cooldown = m.def.cooldown;
          m.set('chase');
        }
        break;
      }
      case 'wander':
      case 'investigate':
        if (m.goal >= 0 && this.steer(m, m.goalDist, maze, this.tmp)) {
          tx = this.tmp.x;
          tz = this.tmp.z;
          speed = m.state === 'wander' ? m.wanderSpeed : m.wanderSpeed * 1.6;
        } else if (m.goal >= 0) {
          // in the goal cell: walk to its center
          tx = ((m.goal % maze.w) + 0.5) * CELL;
          tz = (Math.floor(m.goal / maze.w) + 0.5) * CELL;
          speed = m.wanderSpeed;
          if (Math.hypot(tx - m.x, tz - m.z) < 0.4) speed = 0;
        }
        break;
    }

    let mx = tx - m.x;
    let mz = tz - m.z;
    const ml = Math.hypot(mx, mz);
    if (speed > 0 && ml > 0.05) {
      mx /= ml;
      mz /= ml;
      // giants turn slowly
      m.yaw = turn(m.yaw, Math.atan2(-mx, -mz), (dt * 7) / Math.sqrt(m.size));
      // move along the facing direction so turns look natural
      const fx = -Math.sin(m.yaw);
      const fz = -Math.cos(m.yaw);
      const along = Math.max(0.25, fx * mx + fz * mz);
      // don't walk into the player
      const stop = m.state === 'chase' && dist < m.reach * 0.75 ? 0 : 1;
      m.x += fx * speed * along * stop * dt;
      m.z += fz * speed * along * stop * dt;
    } else speed = 0;
    // knockback
    m.x += m.kx * dt;
    m.z += m.kz * dt;
    const kd = Math.exp(-dt * 7);
    m.kx *= kd;
    m.kz *= kd;
    const pos = { x: m.x, z: m.z };
    resolveCircle(maze, pos, m.radius);
    m.x = pos.x;
    m.z = pos.z;
    m.moveSpeed = speed;
  }

  /** The witch reappears 3–6 steps from you, out of your sight if she can. */
  private teleport(m: Monster, w: MonsterWorld): void {
    const maze = w.maze;
    const options: number[] = [];
    for (let i = 0; i < w.playerDist.length; i++) {
      const d = w.playerDist[i];
      if (d < 3 || d > 6 || maze.flags[i] & (FLAG_SIGIL | FLAG_ROOM)) continue;
      options.push(i);
    }
    if (!options.length) return;
    const pick = options[Math.floor(Math.random() * options.length)];
    m.x = ((pick % maze.w) + 0.5) * CELL;
    m.z = (Math.floor(pick / maze.w) + 0.5) * CELL;
    this.events.burst?.(m.x, m.height * 0.6, m.z, 26, 0x7a3aff);
  }

  /** The witch's summoning: two crawlers claw out of the floor beside her. */
  private raise(m: Monster, w: MonsterWorld): void {
    const maze = w.maze;
    const cx = m.cellX;
    const cy = m.cellY;
    let n = 0;
    for (const d of DIRS) {
      if (n >= 2) break;
      if (hasWall(maze, cx, cy, d)) continue;
      const c = (cy + DY[d]) * maze.w + cx + DX[d];
      if (maze.flags[c] & FLAG_SIGIL) continue;
      const s = this.spawn('crawler', c, maze, { rise: true, size: 1 });
      s.lastSeen = w.time;
      n++;
    }
    if (!n) {
      const s = this.spawn('crawler', cy * maze.w + cx, maze, { rise: true, size: 1 });
      s.x += 0.8;
    }
    this.events.burst?.(m.x, 0.3, m.z, 30, 0x55ff7a);
  }

  // ---------- ranged attacks ----------

  /** The warning before a shot: a red aiming line (archer), a growing orb (witch). */
  private startTelegraph(m: Monster): void {
    this.cancelTelegraph(m);
    let obj: THREE.Object3D;
    if (m.kind === 'archer') {
      const geo = new THREE.CylinderGeometry(0.012, 0.012, 1, 4).rotateX(Math.PI / 2).translate(0, 0, 0.5);
      const mat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      obj = new THREE.Mesh(geo, mat);
    } else {
      const mat = new THREE.SpriteMaterial({
        map: this.glowTex,
        color: m.kind === 'witch' ? 0x9a4aff : 0xe8e8e0,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      obj = new THREE.Sprite(mat);
      obj.scale.setScalar(0.1);
    }
    obj.userData.telegraph = true;
    m.telegraph = obj;
    this.group.add(obj);
  }

  private updateTelegraph(m: Monster, w: MonsterWorld): void {
    const t = m.telegraph;
    if (!t) return;
    const r = m.def.ranged!;
    const k = Math.min(1, m.stateTime / r.aim);
    const fx = -Math.sin(m.yaw);
    const fz = -Math.cos(m.yaw);
    const hy = m.height * (m.kind === 'spider' ? 0.5 : 0.62);
    if (m.kind === 'archer') {
      const sx = m.x + fx * 0.5;
      const sz = m.z + fz * 0.5;
      const ax = m.aimX - sx;
      const az = m.aimZ - sz;
      const d = Math.hypot(ax, az) || 1;
      const len = raycastWalls(w.maze, sx, sz, ax / d, az / d, d + 3);
      t.position.set(sx, hy, sz);
      t.lookAt(sx + ax, 1.25, sz + az);
      t.scale.set(1, 1, len);
      ((t as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.6 * k * (0.7 + 0.3 * Math.sin(m.stateTime * 40));
    } else {
      t.position.set(m.x + fx * 0.6 * m.size, hy + (m.kind === 'witch' ? 0.35 : 0), m.z + fz * 0.6 * m.size);
      t.scale.setScalar(0.2 + k * (m.kind === 'witch' ? 1.1 : 0.6));
    }
  }

  private cancelTelegraph(m: Monster): void {
    if (!m.telegraph) return;
    const o = m.telegraph as THREE.Mesh;
    o.removeFromParent();
    o.geometry?.dispose();
    (o.material as THREE.Material).dispose();
    m.telegraph = null;
  }

  private fire(m: Monster, r: RangedDef): void {
    const fx = -Math.sin(m.yaw);
    const fz = -Math.cos(m.yaw);
    const sx = m.x + fx * 0.6;
    const sz = m.z + fz * 0.6;
    const ax = m.aimX - sx;
    const az = m.aimZ - sz;
    const d = Math.hypot(ax, az) || 1;
    let obj: THREE.Object3D;
    if (r.projectile === 'bolt') {
      const geo = new THREE.CylinderGeometry(0.02, 0.02, 0.6, 4).rotateX(Math.PI / 2);
      obj = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x9a8a70 }));
    } else {
      const mat = new THREE.SpriteMaterial({
        map: this.glowTex,
        color: r.projectile === 'curse' ? 0xa050ff : 0xf0f0e8,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      obj = new THREE.Sprite(mat);
      obj.scale.setScalar(r.projectile === 'curse' ? 1.1 : 0.7);
    }
    const y = m.height * (m.kind === 'spider' ? 0.5 : 0.62);
    obj.position.set(sx, y, sz);
    obj.lookAt(sx + ax, 1.2, sz + az);
    this.group.add(obj);
    this.shots.push({
      kind: r.projectile,
      x: sx,
      y,
      z: sz,
      vx: (ax / d) * r.speed,
      vz: (az / d) * r.speed,
      life: 2.5,
      owner: m,
      def: r,
      damage: r.damage * m.damageK,
      obj,
    });
    this.events.sound(r.projectile === 'bolt' ? 'twang' : r.projectile === 'curse' ? 'cast' : 'hiss', m);
  }

  private updateShots(dt: number, w: MonsterWorld): void {
    if (!this.shots.length) return;
    const keep: Projectile[] = [];
    for (const p of this.shots) {
      const step = Math.hypot(p.vx, p.vz) * dt;
      const dirX = p.vx / (Math.hypot(p.vx, p.vz) || 1);
      const dirZ = p.vz / (Math.hypot(p.vx, p.vz) || 1);
      const free = raycastWalls(w.maze, p.x, p.z, dirX, dirZ, step + 0.05);
      // closest approach to each player along this step
      const targets = w.targets ?? [{ id: '', x: w.px, z: w.pz, alive: w.playerAlive, seeRange: 0, dist: w.playerDist }];
      let hitPlayer = false;
      let hitId = '';
      let cx = p.x;
      let cz = p.z;
      for (const t of targets) {
        const rx = t.x - p.x;
        const rz = t.z - p.z;
        const along = Math.max(0, Math.min(step, rx * dirX + rz * dirZ));
        const qx = p.x + dirX * along;
        const qz = p.z + dirZ * along;
        if (t.alive && along <= free && Math.hypot(t.x - qx, t.z - qz) < (p.kind === 'curse' ? 0.6 : 0.45)) {
          hitPlayer = true;
          hitId = t.id;
          cx = qx;
          cz = qz;
          break;
        }
      }
      p.life -= dt;
      if (hitPlayer) {
        const r = p.def;
        const info: HitInfo = { from: { x: p.x - dirX, z: p.z - dirZ }, projectile: p.kind };
        if (r.effect === 'slow') info.slow = { k: 0.55, seconds: 2.5 };
        if (r.effect === 'drain') info.drain = 30;
        this.events.attackPlayer(p.owner, p.damage, info, hitId);
        this.events.burst?.(cx, 1.2, cz, 10, p.kind === 'curse' ? 0xa050ff : p.kind === 'web' ? 0xffffff : 0x9a8a70);
        this.dropShot(p);
        continue;
      }
      if (free < step || p.life <= 0) {
        this.events.burst?.(p.x + dirX * free, p.y, p.z + dirZ * free, 6, p.kind === 'curse' ? 0xa050ff : 0xbbb0a0);
        this.dropShot(p);
        continue;
      }
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y += (1.2 - p.y) * Math.min(1, dt * 2);
      p.obj.position.set(p.x, p.y, p.z);
      if (p.kind === 'curse') p.obj.scale.setScalar(1 + Math.sin(w.time * 30) * 0.15);
      keep.push(p);
    }
    this.shots = keep;
  }

  private dropShot(p: Projectile): void {
    const o = p.obj as THREE.Mesh;
    o.removeFromParent();
    o.geometry?.dispose();
    (o.material as THREE.Material).dispose();
  }

  // ---------- looks ----------

  /** Spiders hang from the ceiling; everything else stands on the floor. */
  private placeBody(m: Monster): void {
    const root = m.avatar.root;
    if (m.state === 'lurk') {
      root.position.y = WALL_H - 0.05;
      root.rotation.x = Math.PI;
      root.rotation.z = 0;
    } else if (m.state === 'drop') {
      const k = Math.min(1, m.stateTime / 0.38);
      root.position.y = (WALL_H - 0.05) * (1 - k * k);
      root.rotation.x = Math.PI * (1 - Math.min(1, k * 1.4));
    } else if (m.state !== 'dead') {
      root.position.y = 0;
      root.rotation.x = 0;
    }
  }

  private animate(m: Monster, dt: number, w: MonsterWorld): void {
    const root = m.avatar.root;
    root.position.x = m.x;
    root.position.z = m.z;
    this.placeBody(m);
    // upside-down on the ceiling the model's facing flips
    // models face +Z; flipped upside down under the ceiling, the same heading needs -yaw
    root.rotation.y = m.state === 'lurk' || m.state === 'drop' ? -m.yaw : m.yaw + Math.PI;
    const near = Math.hypot(m.x - w.camX, m.z - w.camZ) < w.viewDistance + 2 + m.size;
    root.visible = near;
    const speed = m.moveSpeed;
    const moving =
      m.state === 'chase' || m.state === 'wander' || m.state === 'investigate' || m.state === 'idle' || m.state === 'flee' || m.state === 'retreat' || m.state === 'kite';
    if (moving) {
      // bigger bodies take longer strides: slow the clip by the model scale
      const k = 1 / Math.sqrt(m.def.scale * m.size);
      const run = RUN[m.kind] ?? 'runSkel';
      const fast = m.state === 'chase' || m.state === 'flee' || m.state === 'kite';
      if (speed < 0.1) m.avatar.play(m.state === 'chase' ? 'idleCombat' : 'idle');
      else if (m.kind === 'archer' && m.state === 'kite') m.avatar.play('walkBack', { timeScale: (speed / 2) * k });
      else if (fast && (run === 'runSkel' || run === 'runB' || run === 'run')) m.avatar.play(run, { timeScale: (speed / 4.2) * k * (m.def.model === 'spider' || m.def.model === 'rabbit' ? 1.6 : 1) });
      else if (fast || m.state === 'retreat') m.avatar.play(run === 'shamble' ? 'shamble' : 'walk', { timeScale: (speed / (run === 'shamble' ? 1.25 : 2.2)) * k });
      else m.avatar.play(m.def.model === 'mage' || m.def.model === 'barbarian' ? 'walkB' : 'shamble', { timeScale: (speed / 1.25) * k });
      if (speed > 0.1 && near) {
        m.stepTimer -= dt * speed;
        if (m.stepTimer <= 0) {
          m.stepTimer = 1.6 * Math.max(1, m.size * 0.8);
          this.events.sound(m.size >= 1.7 || m.kind === 'brute' || m.kind === 'knight' ? 'thud' : 'rattle', m);
        }
      }
    }
    if (near) m.avatar.update(dt);
  }

  /** Keep monsters from standing inside each other. */
  private separate(maze: Maze): void {
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (!a.alive || a.state === 'lurk') continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (!b.alive || b.state === 'lurk') continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) / 2;
        // the lighter body gives way
        const wa = b.size / (a.size + b.size);
        a.x -= (dx / d) * push * 2 * wa;
        a.z -= (dz / d) * push * 2 * wa;
        b.x += (dx / d) * push * 2 * (1 - wa);
        b.z += (dz / d) * push * 2 * (1 - wa);
      }
      const pos = { x: a.x, z: a.z };
      resolveCircle(maze, pos, a.radius);
      a.x = pos.x;
      a.z = pos.z;
    }
  }
}

function turn(from: number, to: number, maxStep: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + Math.max(-maxStep, Math.min(maxStep, d));
}
