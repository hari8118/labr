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
  type DamageType,
  type Maze,
  type MonsterDef,
  type MonsterKind,
  WARDEN,
  type Rng,
} from '@ld/shared';
import { Avatar } from '../entities/Avatar';
import { Models, type PropName } from '../assets/Models';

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
  | 'dead';

/** A fire monsters may fear: a burning pool, a flare, the fire stick in the player's hand. */
export interface FireSpot {
  x: number;
  z: number;
  r: number;
}

export interface MonsterWorld {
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

export interface MonsterEvents {
  attackPlayer(m: Monster, damage: number): void;
  sound(kind: 'growl' | 'rattle' | 'swing' | 'collapse' | 'roar', m: Monster): void;
  died(m: Monster): void;
  /** The Warden was beaten down (stunned) or killed. */
  wardenDown?(m: Monster, killed: boolean): void;
}

const ATTACK_CLIP: Record<MonsterKind, string> = { crawler: 'chop', stalker: 'slice', knight: 'heavyChop', warden: 'heavyChop' };
const WEAPON: Record<MonsterKind, PropName> = { crawler: 'skelBlade', stalker: 'skelBlade', knight: 'skelAxe', warden: 'skelAxe' };

export class Monster {
  readonly def: MonsterDef;
  readonly avatar: Avatar;
  x: number;
  z: number;
  yaw = 0;
  hp: number;
  maxHp: number;
  state: State = 'idle';
  stateTime = 0;
  elite = false;
  /** Target for wander / investigate, with its own small flow field. */
  goal = -1;
  goalDist: Int32Array;
  lastSeen = -99;
  cooldown = 0;
  hitDone = false;
  burn = 0;
  burnDps = 0;
  kx = 0;
  kz = 0;
  thinkTimer = Math.random() * 0.2;
  growlTimer = 2 + Math.random() * 4;
  stepTimer = 0;
  removeAt = -1;
  sinking = 0;
  /** Current walking speed (drives the animation). */
  moveSpeed = 0;
  /** Seconds spent far from the player, out of sight (recycled after a while, §11.4). */
  farFor = 0;
  recycled = false;
  /** Rune Vault guards go back to their post when they lose you (§11.2 Return). */
  home = -1;
  homeYaw = 0;
  /** Running from fire: away from this point. */
  fleeX = 0;
  fleeZ = 0;
  fleeFor = 0;
  // the Warden (§11.3)
  canDie = true;
  chargeCooldown = 4;
  chargeX = 0;
  chargeZ = 0;
  chargeHit = false;
  stunFor = 0;
  retreatAfter = false;

  constructor(
    readonly id: number,
    readonly kind: MonsterKind,
    models: Models,
    x: number,
    z: number,
    cells: number,
  ) {
    this.def = MONSTERS[kind];
    const model = models.character(this.def.model, this.def.eyes);
    model.scale.multiplyScalar(this.def.scale);
    if (this.def.tint !== undefined) models.tint(model, this.def.tint);
    this.avatar = new Avatar(model, models.clips);
    const hand = Models.bone(model, 'handslotr');
    if (hand) hand.add(models.prop(WEAPON[kind]));
    this.x = x;
    this.z = z;
    this.hp = this.maxHp = this.def.health;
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

  set(state: State): void {
    this.state = state;
    this.stateTime = 0;
  }
}

/** All monsters on the floor: perception, state machine, steering and animation (§11). */
export class Monsters {
  readonly group = new THREE.Group();
  list: Monster[] = [];
  private nextId = 1;
  private tmp = new THREE.Vector3();

  constructor(
    private models: Models,
    private events: MonsterEvents,
  ) {}

  spawn(kind: MonsterKind, cell: number, maze: Maze, opts: { rise?: boolean; elite?: boolean; guard?: boolean; yaw?: number } = {}): Monster {
    const x = ((cell % maze.w) + 0.5) * CELL;
    const z = (Math.floor(cell / maze.w) + 0.5) * CELL;
    const m = new Monster(this.nextId++, kind, this.models, x, z, maze.w * maze.h);
    m.yaw = opts.yaw ?? Math.random() * Math.PI * 2;
    if (opts.elite) {
      m.elite = true;
      m.hp = m.maxHp = m.def.health * 2;
      m.avatar.model.scale.multiplyScalar(1.08);
    }
    if (opts.guard) {
      m.home = cell;
      m.homeYaw = m.yaw;
    }
    if (opts.rise) {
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
    this.group.add(m.avatar.root);
    this.list.push(m);
    return m;
  }

  get aliveCount(): number {
    return this.list.filter((m) => m.alive).length;
  }

  clear(): void {
    for (const m of this.list) this.removeMonster(m);
    this.list = [];
  }

  /** Remove a monster at once, without a death (shader warm-up stand-ins). */
  discard(m: Monster): void {
    this.removeMonster(m);
    this.list = this.list.filter((x) => x !== m);
  }

  private removeMonster(m: Monster): void {
    m.avatar.model.traverse((c) => this.models.release(c));
    this.models.release(m.avatar.model);
    m.avatar.dispose();
  }

  /** Damage from the player. Returns true if it killed the monster. */
  damage(m: Monster, amount: number, type: DamageType, fromX: number, fromZ: number, knockback: number): boolean {
    if (!m.alive) return false;
    const dmg = afterWeakness(m.def, amount, type);
    m.hp -= dmg;
    if (m.kind === 'warden') return this.damageWarden(m, type);
    if (m.hp <= 0) {
      this.kill(m);
      return true;
    }
    // getting hit always wakes a monster up
    m.lastSeen = -99;
    if (m.state === 'guard' || m.state === 'idle' || m.state === 'wander' || m.state === 'investigate') m.set('chase');
    if (!m.def.heavy || dmg >= 20) {
      const dx = m.x - fromX;
      const dz = m.z - fromZ;
      const d = Math.hypot(dx, dz) || 1;
      const k = m.def.heavy ? knockback * 0.3 : knockback;
      m.kx += (dx / d) * k * 4;
      m.kz += (dz / d) * k * 4;
      if (m.state !== 'rise') {
        m.set('stagger');
        m.avatar.play('hit', { once: true, fade: 0.05, restart: true, timeScale: 1.4 });
      }
    }
    return false;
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
    m.burn = Math.max(m.burn, seconds);
    m.burnDps = dps;
  }

  kill(m: Monster): void {
    if (!m.alive) return;
    m.hp = 0;
    m.set('dead');
    m.avatar.play('collapse', { once: true, fade: 0.1 });
    m.removeAt = 3.2;
    this.events.sound('collapse', m);
    this.events.died(m);
  }

  /** Shift crush (§5.2): monsters off a sigil take their share of crush damage. */
  crush(maze: Maze): number {
    let killed = 0;
    for (const m of this.list) {
      if (!m.alive) continue;
      const c = m.cellY * maze.w + m.cellX;
      if (maze.flags[c] & FLAG_SIGIL) continue;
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
    for (const m of this.list) {
      m.stateTime += dt;
      if (m.state === 'dead') {
        m.removeAt -= dt;
        if (m.removeAt < 1.2) m.sinking += dt;
        m.avatar.root.position.y = -m.sinking * 0.9;
        this.animate(m, dt, w);
        continue;
      }
      if (m.burn > 0) {
        m.burn -= dt;
        m.hp -= m.burnDps * dt;
        if (m.hp <= 0) {
          if (m.kind === 'warden') this.damageWarden(m, 'fire');
          else {
            this.kill(m);
            continue;
          }
        }
      }
      if (m.cooldown > 0) m.cooldown -= dt;
      if (m.chargeCooldown > 0) m.chargeCooldown -= dt;
      // fire-fearing monsters back away from flames (§11.2 Flee)
      if (m.def.fearsFire && m.state !== 'flee' && m.state !== 'rise' && m.state !== 'attack') {
        for (const f of w.fires) {
          if (Math.hypot(f.x - m.x, f.z - m.z) < f.r + 1.5) {
            m.fleeX = f.x;
            m.fleeZ = f.z;
            m.fleeFor = 3;
            m.set('flee');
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
    this.separate(maze);
    // remove the fallen
    const gone = this.list.filter((m) => m.recycled || (m.state === 'dead' && m.removeAt <= 0));
    if (gone.length) {
      gone.forEach((m) => this.removeMonster(m));
      this.list = this.list.filter((m) => !gone.includes(m));
    }
  }

  private canSee(m: Monster, w: MonsterWorld): boolean {
    if (!w.playerAlive) return false;
    const dx = w.px - m.x;
    const dz = w.pz - m.z;
    const d = Math.hypot(dx, dz);
    if (d > w.seeRange) return false;
    // 110° cone unless very close or already hunting
    if (d > 4 && m.state !== 'chase' && m.state !== 'attack') {
      const fx = -Math.sin(m.yaw);
      const fz = -Math.cos(m.yaw);
      if ((dx * fx + dz * fz) / d < Math.cos((55 * Math.PI) / 180)) return false;
    }
    return raycastWalls(w.maze, m.x, m.z, dx / d, dz / d, d) >= d - 0.05;
  }

  private think(m: Monster, w: MonsterWorld, rng: Rng): void {
    const maze = w.maze;
    if (m.state === 'rise' || m.state === 'stagger' || m.state === 'attack' || m.state === 'flee') return;
    if (m.state === 'roar' || m.state === 'charge' || m.state === 'stunned') return;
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

    if (m.state === 'guard') {
      if (sees && d < 12) {
        m.set('chase');
        this.events.sound('growl', m);
      }
      return;
    }
    if (sees && m.state !== 'chase') {
      m.set('chase');
      this.events.sound('growl', m);
      return;
    }
    if (m.state === 'chase') {
      if (!w.playerAlive) {
        m.set('wander');
        m.goal = -1;
      } else if (w.time - m.lastSeen > 7) {
        // lost the trail: a guard goes back to its post, the rest search where the player was last
        this.setGoal(m, m.home >= 0 ? m.home : Math.floor(w.pz / CELL) * maze.w + Math.floor(w.px / CELL), maze);
        m.set('investigate');
      } else if (m.kind === 'warden' && sees && m.chargeCooldown <= 0) {
        // §11.3: a 1 s roar, then a 7 m/s charge for 2 s
        const d = Math.hypot(w.px - m.x, w.pz - m.z);
        if (d >= WARDEN.charge.minDist && d <= WARDEN.charge.maxDist) {
          m.set('roar');
          m.avatar.play('taunt', { once: true, fade: 0.1, restart: true, timeScale: m.avatar.duration('taunt') / WARDEN.charge.roar });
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

  /** Next point to walk to: straight at a visible player, else downhill on a flow field. */
  private steer(m: Monster, field: Int32Array, maze: Maze, out: THREE.Vector3): boolean {
    const cx = m.cellX;
    const cy = m.cellY;
    const here = field[cy * maze.w + cx];
    if (here <= 0) return false;
    let best = -1;
    let bestD = here;
    for (const d of DIRS) {
      if (hasWall(maze, cx, cy, d)) continue;
      const n = (cy + DY[d]) * maze.w + cx + DX[d];
      if (field[n] >= 0 && field[n] < bestD) {
        bestD = field[n];
        best = d;
      }
    }
    if (best < 0) return false;
    // aim at the next cell's center, but stay near the corridor's middle while turning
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
      case 'stagger':
        if (m.stateTime > 0.45) m.set('chase');
        break;
      case 'flee': {
        // back away from the fire, then come back for you
        const ax = m.x - m.fleeX;
        const az = m.z - m.fleeZ;
        const al = Math.hypot(ax, az) || 1;
        tx = m.x + (ax / al) * 2;
        tz = m.z + (az / al) * 2;
        speed = m.def.chaseSpeed * 0.8;
        m.fleeFor -= dt;
        if (m.fleeFor <= 0) m.set('chase');
        break;
      }
      case 'roar':
        m.yaw = turn(m.yaw, Math.atan2(-dx, -dz), dt * 5);
        if (m.stateTime >= WARDEN.charge.roar) {
          m.set('charge');
          m.chargeX = dx / (dist || 1);
          m.chargeZ = dz / (dist || 1);
          m.chargeHit = false;
          m.yaw = Math.atan2(-m.chargeX, -m.chargeZ);
          m.avatar.play('run', { fade: 0.1, timeScale: 1.6 });
        }
        break;
      case 'charge': {
        const step = WARDEN.charge.speed * dt;
        const bx = m.x;
        const bz = m.z;
        m.x += m.chargeX * step;
        m.z += m.chargeZ * step;
        const p0 = { x: m.x, z: m.z };
        resolveCircle(maze, p0, m.def.radius);
        const blocked = Math.hypot(p0.x - m.x, p0.z - m.z) > step * 0.6;
        m.x = p0.x;
        m.z = p0.z;
        m.moveSpeed = Math.hypot(m.x - bx, m.z - bz) / Math.max(dt, 1e-4);
        if (!m.chargeHit && w.playerAlive && dist <= m.def.reach) {
          m.chargeHit = true;
          this.events.attackPlayer(m, m.def.damage);
        }
        if (m.chargeHit || blocked || m.stateTime >= WARDEN.charge.seconds) {
          m.chargeCooldown = WARDEN.charge.every;
          // slamming into a wall leaves it dazed for a moment: your chance to hit back
          if (blocked && !m.chargeHit) this.stun(m, 1.6, false);
          else m.set('chase');
        }
        return;
      }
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
          speed = m.def.chaseSpeed;
        }
        break;
      case 'chase': {
        if (!w.playerAlive) break;
        const direct = dist < 9 && raycastWalls(maze, m.x, m.z, dx / dist, dz / dist, dist) >= dist - 0.05;
        if (direct || m.cellX === Math.floor(w.px / CELL) && m.cellY === Math.floor(w.pz / CELL)) {
          tx = w.px;
          tz = w.pz;
        } else if (this.steer(m, w.playerDist, maze, this.tmp)) {
          tx = this.tmp.x;
          tz = this.tmp.z;
        }
        speed = m.def.chaseSpeed;
        if (direct && dist <= m.def.reach && m.cooldown <= 0) {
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
          this.events.sound('growl', m);
        }
        break;
      }
      case 'attack': {
        // keep facing the player during the wind-up
        if (m.stateTime < m.def.windup) m.yaw = turn(m.yaw, Math.atan2(-dx, -dz), dt * 6);
        if (!m.hitDone && m.stateTime >= m.def.windup) {
          m.hitDone = true;
          const facing = (dx * -Math.sin(m.yaw) + dz * -Math.cos(m.yaw)) / Math.max(dist, 1e-3);
          if (w.playerAlive && dist <= m.def.reach + 0.45 && facing > 0.35) this.events.attackPlayer(m, m.def.damage * (m.elite ? 1.3 : 1));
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
          speed = m.state === 'wander' ? m.def.wanderSpeed : m.def.wanderSpeed * 1.6;
        } else if (m.goal >= 0) {
          // in the goal cell: walk to its center
          tx = ((m.goal % maze.w) + 0.5) * CELL;
          tz = (Math.floor(m.goal / maze.w) + 0.5) * CELL;
          speed = m.def.wanderSpeed;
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
      m.yaw = turn(m.yaw, Math.atan2(-mx, -mz), dt * 7);
      // move along the facing direction so turns look natural
      const fx = -Math.sin(m.yaw);
      const fz = -Math.cos(m.yaw);
      const along = Math.max(0.25, fx * mx + fz * mz);
      // don't walk into the player
      const stop = m.state === 'chase' && dist < m.def.reach * 0.75 ? 0 : 1;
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
    resolveCircle(maze, pos, m.def.radius);
    m.x = pos.x;
    m.z = pos.z;
    m.moveSpeed = speed;
  }

  private animate(m: Monster, dt: number, w: MonsterWorld): void {
    const root = m.avatar.root;
    root.position.x = m.x;
    root.position.z = m.z;
    root.rotation.y = m.yaw + Math.PI; // KayKit models face +Z
    const near = Math.hypot(m.x - w.camX, m.z - w.camZ) < w.viewDistance + 2;
    root.visible = near;
    const speed = m.moveSpeed;
    const moving = m.state === 'chase' || m.state === 'wander' || m.state === 'investigate' || m.state === 'idle' || m.state === 'flee' || m.state === 'retreat';
    if (moving) {
      // bigger bodies take longer strides: slow the clip by the model scale
      const k = 1 / Math.sqrt(m.def.scale);
      const big = m.kind === 'knight' || m.kind === 'warden';
      if (speed < 0.1) m.avatar.play(m.state === 'chase' ? 'idleCombat' : 'idle');
      else if ((m.state === 'chase' || m.state === 'flee') && !big) m.avatar.play('runSkel', { timeScale: (speed / 4.2) * k });
      else if (m.state === 'chase' || m.state === 'flee' || m.state === 'retreat') m.avatar.play('walk', { timeScale: (speed / 2.2) * k });
      else m.avatar.play('shamble', { timeScale: (speed / 1.25) * k });
      if (speed > 0.1 && near) {
        m.stepTimer -= dt * speed;
        if (m.stepTimer <= 0) {
          m.stepTimer = 1.6;
          this.events.sound('rattle', m);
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
      if (!a.alive) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const min = a.def.radius + b.def.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) / 2;
        a.x -= (dx / d) * push;
        a.z -= (dz / d) * push;
        b.x += (dx / d) * push;
        b.z += (dz / d) * push;
      }
      const pos = { x: a.x, z: a.z };
      resolveCircle(maze, pos, a.def.radius);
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
