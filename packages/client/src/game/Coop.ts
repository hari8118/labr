import * as THREE from 'three';
import { bfs, CELL, type DamageType, type Difficulty, type ItemKind, type KitName, type Maze, type MonsterKind, PLAYER, type WeaponKind } from '@ld/shared';
import { MAX_PLAYERS, Net, type Msg } from '../net/Net';
import type { PlayerAvatar } from '../entities/PlayerAvatar';
import type { HandTorch } from '../world/torch';
import type { HitInfo, Monster, MonsterSound, MonsterTarget } from './Monsters';

/**
 * Co-op (v0.6, GAME_DESIGN §12): 2–4 players in one labyrinth.
 *
 * The host's phone runs the world: monsters, items, chests, the Shift timer, runes and the exit.
 * Guests run their own hero (movement, aiming, inventory, traps) and send what they do to the
 * host: hits on monsters, pick-ups, drops, runes placed. The host sends a snapshot 12 times a
 * second. The maze itself never goes over the network: every phone builds the same labyrinth
 * from the floor's seed, and each Shift's new layout comes from the same seed too.
 */

const SEND_HZ = 12;
const WEAPON_ORDER: WeaponKind[] = ['fists', 'bat', 'sword', 'firestick'];
const SOUND_ORDER: MonsterSound[] = ['growl', 'rattle', 'swing', 'collapse', 'roar', 'hiss', 'cackle', 'moan', 'twang', 'squeal', 'cast', 'blink', 'thud', 'pant'];

/** What a teammate looks like on this phone. */
export interface Teammate {
  id: string;
  name: string;
  x: number;
  z: number;
  y: number;
  yaw: number;
  /** Shown position (smoothed). */
  sx: number;
  sz: number;
  syaw: number;
  speed: number;
  sprint: boolean;
  back: boolean;
  crouch: boolean;
  torch: boolean;
  down: boolean;
  dead: boolean;
  weapon: WeaponKind;
  hp: number;
  max: number;
  atk: number;
  heavy: boolean;
  avatar: PlayerAvatar | null;
  handTorch: HandTorch | null;
  label: THREE.Sprite | null;
  /** Host: steps from this player to every cell (monsters hunt along it). */
  dist: Int32Array;
  cell: number;
  voice: boolean;
}

/** The game's side of co-op: what Coop may ask of it. */
export interface CoopGame {
  readonly scene: THREE.Scene;
  readonly maze: Maze;
  floorNo: number;
  difficulty: Difficulty;
  readonly state: string;
  selfSnapshot(): { x: number; z: number; y: number; yaw: number; speed: number; sprint: boolean; back: boolean; crouch: boolean; torch: boolean; down: boolean; dead: boolean; weapon: WeaponKind; hp: number; max: number };
  makeTeammate(): { avatar: PlayerAvatar; torch: HandTorch };
  // host side
  worldSnapshot(clips: string[]): Msg;
  monsterById(id: number): Monster | undefined;
  hitMonster(m: Monster, amount: number, type: DamageType, fx: number, fz: number, kb: number, by: string): void;
  igniteMonster(m: Monster, dps: number, seconds: number, by: string): void;
  takeItemFor(id: number): Msg | null;
  dropItem(kind: ItemKind, x: number, z: number, count: number, durability: number, charge: number): void;
  itemRows(): (number | string)[][];
  itemVersion(): number;
  openedChests(): number[];
  openChestFor(cell: number, x: number, z: number): void;
  placeRunesFor(n: number): void;
  teamDescend(): void;
  noiseAt(cell: number, radius: number): void;
  breach(x: number, z: number): void;
  revived(): void;
  // guest side
  applyWorld(msg: Msg, clips: string[]): void;
  applyItems(rows: (number | string)[][]): void;
  applyChests(cells: number[]): void;
  gotItem(msg: Msg): void;
  hurtByHost(dmg: number, x: number, z: number, info: HitInfo | undefined, name: string): void;
  killReward(kind: MonsterKind, size: number, elite: boolean, title?: string): void;
  hostShift(index: number): void;
  hostDescend(): void;
  playMonsterSound(kind: MonsterSound, id: number): void;
  // both
  receiveGift(from: string, kind: ItemKind, count: number, charge: number): void;
  addPing(x: number, z: number, who: string, text: string): void;
  startCoopRun(difficulty: Difficulty, kit: KitName, floor: number, seed: number): void;
  coopFloor(n: number, seed: number): void;
  teamWiped(): void;
  runEnded(): void;
}

export interface CoopUi {
  roster(list: { id: string; name: string; you: boolean; host: boolean }[]): void;
  chat(from: string, text: string, kind?: 'chat' | 'ping' | 'info'): void;
  closed(why: string): void;
  voice(on: boolean, talking: string[]): void;
}

export class Coop {
  readonly net = new Net();
  name = 'Hero';
  readonly mates = new Map<string, Teammate>();
  /** Host: names of everyone; guest: the list the host sent. */
  private roster: { id: string; name: string }[] = [];
  started = false;
  private sendT = 0;
  private itemsSent = -1;
  private chestsSent = '';
  private sounds: number[] = [];
  /** Guest: item pick-ups waiting for the host's answer. */
  private pending = new Map<number, number>();
  atkSeq = 0;
  heavy = false;
  private clips: string[] = [];
  private game: CoopGame | null = null;

  constructor(private ui: CoopUi) {
    this.net.onMessage = (from, msg) => this.onMessage(from, msg);
    this.net.onJoin = () => undefined;
    this.net.onLeave = (id) => this.leave(id);
    this.net.onClosed = (why) => this.ui.closed(why);
    this.net.onVoice = (id, on) => {
      const m = this.mates.get(id);
      if (m) m.voice = on;
      this.ui.voice(this.net.voiceOn && !this.net.muted, [...this.mates.values()].filter((o) => o.voice).map((o) => o.name));
    };
  }

  get role(): 'host' | 'client' | null {
    return this.net.role;
  }

  get selfId(): string {
    return this.net.id;
  }

  get count(): number {
    return this.roster.length || 1;
  }

  attach(game: CoopGame, clips: string[]): void {
    this.game = game;
    this.clips = clips;
  }

  // ---------- lobby ----------

  async host(name: string): Promise<string> {
    this.name = name;
    const code = await this.net.host();
    this.roster = [{ id: this.net.id, name }];
    this.pushRoster();
    return code;
  }

  async join(code: string, name: string): Promise<void> {
    this.name = name;
    await this.net.join(code.trim().toUpperCase());
    this.net.toHost({ t: 'hello', name });
  }

  /** Host: everyone in, go. */
  start(difficulty: Difficulty, kit: KitName): void {
    if (this.role !== 'host' || !this.game) return;
    const seed = (Math.random() * 2 ** 31) | 0;
    this.started = true;
    this.net.broadcast({ t: 'start', d: difficulty, k: kit, n: 1, seed });
    this.game.startCoopRun(difficulty, kit, 1, seed);
  }

  leaveGame(): void {
    if (this.role === 'host') this.net.broadcast({ t: 'end' });
    this.clearMates();
    this.net.close();
    this.roster = [];
    this.started = false;
  }

  private pushRoster(): void {
    if (this.role === 'host') this.net.broadcast({ t: 'roster', list: this.roster, hostId: this.net.id });
    this.ui.roster(this.roster.map((r) => ({ ...r, you: r.id === this.net.id, host: r.id === this.net.hostId })));
    if (this.net.voiceOn) this.net.callPeers(this.roster.map((r) => r.id));
  }

  private leave(id: string): void {
    const r = this.roster.find((o) => o.id === id);
    this.roster = this.roster.filter((o) => o.id !== id);
    this.removeMate(id);
    if (r) this.info(`${r.name} left`);
    this.pushRoster();
  }

  // ---------- chat and voice ----------

  say(text: string, kind: 'chat' | 'ping' = 'chat'): void {
    const t = text.trim().slice(0, 140);
    if (!t) return;
    // a quick message marks where you stand, on everyone's map
    const me = kind === 'ping' ? this.game?.selfSnapshot() : undefined;
    const msg: Msg = { t: 'chat', from: this.name, text: t, kind };
    if (me) {
      msg.x = Math.round(me.x * 10) / 10;
      msg.z = Math.round(me.z * 10) / 10;
    }
    if (this.role === 'host') this.net.broadcast(msg);
    else this.net.toHost(msg);
    this.ui.chat(this.name, t, kind);
  }

  /** Hand an item to a teammate (the host passes it on). */
  give(to: string, kind: ItemKind, count: number, charge: number): void {
    const m = { kind, c: count, ch: charge };
    if (this.role === 'host') this.net.send(to, { t: 'gift', from: this.name, ...m });
    else this.net.toHost({ t: 'give', to, ...m });
  }

  private located(msg: Msg): void {
    if (msg.kind === 'ping' && Number.isFinite(msg.x) && Number.isFinite(msg.z)) this.game?.addPing(+msg.x, +msg.z, String(msg.from), String(msg.text));
  }

  private info(text: string): void {
    this.ui.chat('', text, 'info');
  }

  async toggleVoice(): Promise<void> {
    if (!this.net.voiceOn) {
      await this.net.startVoice(this.roster.map((r) => r.id));
      this.net.setMuted(false);
    } else this.net.setMuted(!this.net.muted);
    this.ui.voice(this.net.voiceOn && !this.net.muted, []);
  }

  // ---------- per frame ----------

  update(dt: number): void {
    const g = this.game;
    if (!g || !this.net.active || !this.started) return;
    this.updateMates(dt);
    this.sendT -= dt;
    if (this.sendT > 0) return;
    this.sendT = 1 / SEND_HZ;
    const me = g.selfSnapshot();
    const row = this.playerRow(this.net.id, me);
    if (this.role === 'client') {
      this.net.toHost({ t: 'me', p: row });
      return;
    }
    // host: the world, everyone's position, and items when they changed
    const players = [row];
    for (const m of this.mates.values()) players.push(this.playerRow(m.id, m));
    const snap = g.worldSnapshot(this.clips);
    snap.p = players;
    if (this.sounds.length) {
      snap.s = this.sounds;
      this.sounds = [];
    }
    this.net.broadcast(snap);
    if (g.itemVersion() !== this.itemsSent) {
      this.itemsSent = g.itemVersion();
      this.net.broadcast({ t: 'items', rows: g.itemRows() });
    }
    const chests = g.openedChests().join(',');
    if (chests !== this.chestsSent) {
      this.chestsSent = chests;
      this.net.broadcast({ t: 'chests', cells: g.openedChests() });
    }
  }

  private playerRow(id: string, s: ReturnType<CoopGame['selfSnapshot']> | Teammate): (number | string)[] {
    const flags = (s.sprint ? 1 : 0) | (s.back ? 2 : 0) | (s.crouch ? 4 : 0) | (s.torch ? 8 : 0) | (s.down ? 16 : 0) | (s.dead ? 32 : 0);
    const self = id === this.net.id;
    return [
      id,
      Math.round(s.x * 100),
      Math.round(s.z * 100),
      Math.round(s.y * 100),
      Math.round(s.yaw * 100),
      Math.round(s.speed * 10),
      flags,
      WEAPON_ORDER.indexOf(s.weapon),
      Math.round(s.hp),
      Math.round(s.max),
      self ? this.atkSeq : (s as Teammate).atk,
      self ? (this.heavy ? 1 : 0) : (s as Teammate).heavy ? 1 : 0,
    ];
  }

  private applyRow(r: (number | string)[]): void {
    const id = r[0] as string;
    if (id === this.net.id) return;
    let m = this.mates.get(id);
    if (!m) m = this.addMate(id);
    const [, x, z, y, yaw, spd, flags, wi, hp, max, atk, heavy] = r as [string, ...number[]];
    m.x = x / 100;
    m.z = z / 100;
    m.y = y / 100;
    m.yaw = yaw / 100;
    m.speed = spd / 10;
    m.sprint = !!(flags & 1);
    m.back = !!(flags & 2);
    m.crouch = !!(flags & 4);
    m.torch = !!(flags & 8);
    const wasDown = m.down;
    const wasDead = m.dead;
    m.down = !!(flags & 16);
    m.dead = !!(flags & 32);
    m.weapon = WEAPON_ORDER[wi] ?? 'fists';
    m.hp = hp;
    m.max = max;
    if (atk !== m.atk) {
      m.atk = atk;
      m.heavy = !!heavy;
      m.avatar?.attack(m.weapon, 0.45, m.heavy);
    }
    if ((m.down || m.dead) && !(wasDown || wasDead)) {
      m.avatar?.die();
      this.info(m.dead ? `${m.name} has fallen` : `${m.name} is down! Revive them`);
    } else if (!m.down && !m.dead && (wasDown || wasDead)) m.avatar?.revive();
  }

  private addMate(id: string): Teammate {
    const g = this.game!;
    const name = this.roster.find((r) => r.id === id)?.name ?? 'Ally';
    const made = g.makeTeammate();
    const m: Teammate = {
      id,
      name,
      x: 0,
      z: 0,
      y: 0,
      yaw: 0,
      sx: 0,
      sz: 0,
      syaw: 0,
      speed: 0,
      sprint: false,
      back: false,
      crouch: false,
      torch: true,
      down: false,
      dead: false,
      weapon: 'fists',
      hp: 100,
      max: 100,
      atk: 0,
      heavy: false,
      avatar: made.avatar,
      handTorch: made.torch,
      label: nameLabel(name),
      dist: new Int32Array(0),
      cell: -1,
      voice: false,
    };
    m.sx = m.x;
    m.sz = m.z;
    g.scene.add(made.avatar.avatar.root);
    g.scene.add(m.label!);
    this.mates.set(id, m);
    return m;
  }

  private removeMate(id: string): void {
    const m = this.mates.get(id);
    if (!m) return;
    m.avatar?.avatar.root.removeFromParent();
    m.avatar?.avatar.dispose();
    m.handTorch?.dispose();
    m.label?.removeFromParent();
    m.label?.material.map?.dispose();
    m.label?.material.dispose();
    this.mates.delete(id);
  }

  clearMates(): void {
    for (const id of [...this.mates.keys()]) this.removeMate(id);
  }

  private updateMates(dt: number): void {
    const g = this.game!;
    const k = Math.min(1, dt * 12);
    for (const m of this.mates.values()) {
      const far = Math.hypot(m.x - m.sx, m.z - m.sz) > 4;
      m.sx = far ? m.x : m.sx + (m.x - m.sx) * k;
      m.sz = far ? m.z : m.sz + (m.z - m.sz) * k;
      let dy = m.yaw - m.syaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      m.syaw += dy * k;
      if (m.avatar) {
        m.avatar.setWeapon(m.weapon);
        m.avatar.update(dt, m.sx, m.sz, m.syaw, m.speed, m.sprint, m.back, m.crouch, m.y);
      }
      if (m.handTorch) m.handTorch.group.visible = m.torch && !m.down && !m.dead;
      if (m.label) {
        m.label.position.set(m.sx, m.y + 2.25, m.sz);
        m.label.material.opacity = m.dead ? 0.35 : 1;
      }
      // host: keep each teammate's path field fresh for the monsters
      if (this.role === 'host') {
        const maze = g.maze;
        const cell = Math.max(0, Math.min(maze.w * maze.h - 1, Math.floor(m.z / CELL) * maze.w + Math.floor(m.x / CELL)));
        if (cell !== m.cell || m.dist.length !== maze.w * maze.h) {
          m.cell = cell;
          m.dist = bfs(maze, [cell]);
        }
      }
    }
  }

  /** Host: re-path every teammate after the maze changed. */
  mazeChanged(): void {
    for (const m of this.mates.values()) m.cell = -1;
  }

  /** Host: the players monsters may hunt besides the host's own hero. */
  targets(): MonsterTarget[] {
    const out: MonsterTarget[] = [];
    for (const m of this.mates.values()) {
      if (!m.dist.length) continue;
      out.push({
        id: m.id,
        x: m.x,
        z: m.z,
        alive: !m.down && !m.dead,
        seeRange: (m.torch ? PLAYER.seenLit : PLAYER.seenDark) * (m.crouch ? PLAYER.crouchSeen : 1),
        dist: m.dist,
      });
    }
    return out;
  }

  /** Teammates' torches, for the light pool. */
  lights(): { x: number; y: number; z: number }[] {
    const out: { x: number; y: number; z: number }[] = [];
    const v = new THREE.Vector3();
    for (const m of this.mates.values()) {
      if (!m.torch || m.down || m.dead || !m.handTorch || !m.avatar?.avatar.root.visible) continue;
      m.handTorch.flameAnchor.getWorldPosition(v);
      out.push({ x: v.x, y: v.y, z: v.z });
    }
    return out;
  }

  /** A downed teammate within reach, to revive. */
  downedNear(x: number, z: number, r: number): Teammate | null {
    for (const m of this.mates.values()) if (m.down && !m.dead && Math.hypot(m.x - x, m.z - z) < r) return m;
    return null;
  }

  get anyMateAlive(): boolean {
    for (const m of this.mates.values()) if (!m.dead) return true;
    return false;
  }

  /** Someone to watch while dead. */
  spectateTarget(): Teammate | null {
    for (const m of this.mates.values()) if (!m.dead) return m;
    return null;
  }

  // ---------- events the game reports ----------

  /** Host: a monster made a sound; guests play it too. */
  queueSound(kind: MonsterSound, id: number): void {
    if (this.role !== 'host' || this.sounds.length > 40) return;
    this.sounds.push(id, SOUND_ORDER.indexOf(kind));
  }

  toHost(msg: Msg): void {
    this.net.toHost(msg);
  }

  /** Guest: ask the host for an item. Returns false if already asked. */
  requestItem(id: number, now: number): boolean {
    const t = this.pending.get(id);
    if (t !== undefined && now - t < 1.5) return false;
    this.pending.set(id, now);
    this.net.toHost({ t: 'take', id });
    return true;
  }

  sendHurt(target: string, dmg: number, x: number, z: number, info: HitInfo | undefined, name: string): void {
    this.net.send(target, { t: 'hurt', d: dmg, x, z, i: info ?? null, n: name });
  }

  sendKill(target: string, m: Monster): void {
    this.net.send(target, { t: 'kill', k: m.kind, s: m.size, e: m.elite });
  }

  revive(target: string): void {
    if (this.role === 'host') this.net.send(target, { t: 'revive' });
    else this.net.toHost({ t: 'revive', target });
  }

  /** Host: a new floor for everyone. */
  floor(n: number, seed: number): void {
    if (this.role === 'host') this.net.broadcast({ t: 'floor', n, seed });
    this.itemsSent = -1;
    this.chestsSent = '';
    for (const m of this.mates.values()) {
      m.cell = -1;
      m.dead = m.down = false;
      m.avatar?.revive();
    }
  }

  shiftBegan(index: number): void {
    if (this.role === 'host') this.net.broadcast({ t: 'shift', i: index });
  }

  descend(): void {
    if (this.role === 'host') this.net.broadcast({ t: 'descend' });
    else this.net.toHost({ t: 'descend' });
  }

  breach(x: number, z: number): void {
    const msg = { t: 'breach', x, z };
    if (this.role === 'host') this.net.broadcast(msg);
    else this.net.toHost(msg);
  }

  /** Host: is everybody dead? */
  checkWipe(selfDead: boolean): boolean {
    if (this.role !== 'host' || !selfDead || this.anyMateAlive) return false;
    this.net.broadcast({ t: 'wipe' });
    return true;
  }

  endRun(): void {
    if (this.role === 'host') this.net.broadcast({ t: 'end' });
  }

  // ---------- messages ----------

  private onMessage(from: string, msg: Msg): void {
    const g = this.game;
    if (!msg || typeof msg.t !== 'string') return;
    if (this.role === 'host') this.hostMessage(from, msg);
    else if (g) this.guestMessage(msg, g);
  }

  private hostMessage(from: string, msg: Msg): void {
    const g = this.game;
    switch (msg.t) {
      case 'hello': {
        if (this.started) {
          this.net.send(from, { t: 'refused', why: 'That game has already started' });
          return;
        }
        if (this.roster.length >= MAX_PLAYERS) {
          this.net.send(from, { t: 'full' });
          return;
        }
        const name = String(msg.name ?? 'Ally').slice(0, 16) || 'Ally';
        this.roster.push({ id: from, name });
        this.info(`${name} joined`);
        this.pushRoster();
        return;
      }
      case 'chat':
        this.net.broadcast({ ...msg, text: String(msg.text).slice(0, 140) }, from);
        this.ui.chat(String(msg.from), String(msg.text).slice(0, 140), msg.kind === 'ping' ? 'ping' : 'chat');
        this.located(msg);
        return;
    }
    if (!g || !this.started) return;
    switch (msg.t) {
      case 'me':
        this.applyRow([from, ...(msg.p as (number | string)[]).slice(1)]);
        return;
      case 'hit': {
        const m = g.monsterById(msg.id);
        if (m) g.hitMonster(m, +msg.a, msg.ty as DamageType, +msg.fx, +msg.fz, +msg.kb, from);
        return;
      }
      case 'ignite': {
        const m = g.monsterById(msg.id);
        if (m) g.igniteMonster(m, +msg.dps, +msg.s, from);
        return;
      }
      case 'take': {
        const got = g.takeItemFor(+msg.id);
        this.net.send(from, got ?? { t: 'nogot', id: msg.id });
        return;
      }
      case 'drop':
        g.dropItem(msg.kind as ItemKind, +msg.x, +msg.z, +msg.c, +msg.du, +msg.ch);
        return;
      case 'chest':
        g.openChestFor(+msg.cell, +msg.x, +msg.z);
        return;
      case 'place':
        g.placeRunesFor(Math.max(0, Math.min(3, +msg.n)));
        return;
      case 'descend':
        g.teamDescend();
        return;
      case 'noise':
        g.noiseAt(+msg.cell, +msg.r);
        return;
      case 'breach':
        g.breach(+msg.x, +msg.z);
        this.net.broadcast(msg, from);
        return;
      case 'revive':
        if (msg.target === this.net.id) g.revived();
        else this.net.send(String(msg.target), { t: 'revive' });
        return;
      case 'give': {
        const name = this.roster.find((r) => r.id === from)?.name ?? 'A teammate';
        if (msg.to === this.net.id) g.receiveGift(name, msg.kind, +msg.c, +msg.ch);
        else this.net.send(String(msg.to), { t: 'gift', from: name, kind: msg.kind, c: msg.c, ch: msg.ch });
        return;
      }
    }
  }

  private guestMessage(msg: Msg, g: CoopGame): void {
    switch (msg.t) {
      case 'roster':
        this.roster = msg.list;
        for (const m of this.mates.values()) {
          const r = this.roster.find((o) => o.id === m.id);
          if (!r) this.removeMate(m.id);
        }
        this.pushRoster();
        return;
      case 'refused':
      case 'full':
        this.ui.closed(msg.t === 'full' ? 'That room is full (4 players)' : String(msg.why));
        this.net.close();
        return;
      case 'chat':
        this.ui.chat(String(msg.from), String(msg.text), msg.kind === 'ping' ? 'ping' : 'chat');
        this.located(msg);
        return;
      case 'start':
        this.started = true;
        g.startCoopRun(msg.d, msg.k, msg.n, msg.seed);
        return;
      case 'end':
        this.ui.closed('The host ended the game');
        this.leaveGame();
        g.runEnded();
        return;
    }
    if (!this.started) return;
    switch (msg.t) {
      case 'snap': {
        g.applyWorld(msg, this.clips);
        const ids = new Set<string>();
        for (const r of msg.p as (number | string)[][]) {
          ids.add(r[0] as string);
          this.applyRow(r);
        }
        for (const id of [...this.mates.keys()]) if (!ids.has(id)) this.removeMate(id);
        const s = msg.s as number[] | undefined;
        if (s) for (let i = 0; i + 1 < s.length; i += 2) g.playMonsterSound(SOUND_ORDER[s[i + 1]] ?? 'rattle', s[i]);
        return;
      }
      case 'items':
        g.applyItems(msg.rows);
        return;
      case 'chests':
        g.applyChests(msg.cells);
        return;
      case 'got':
        this.pending.delete(+msg.id);
        g.gotItem(msg);
        return;
      case 'nogot':
        this.pending.delete(+msg.id);
        return;
      case 'hurt':
        g.hurtByHost(+msg.d, +msg.x, +msg.z, msg.i ?? undefined, String(msg.n ?? ''));
        return;
      case 'kill':
        g.killReward(msg.k, +msg.s, !!msg.e);
        return;
      case 'shift':
        g.hostShift(+msg.i);
        return;
      case 'breach':
        g.breach(+msg.x, +msg.z);
        return;
      case 'descend':
        g.hostDescend();
        return;
      case 'floor':
        this.floor(+msg.n, +msg.seed);
        g.coopFloor(+msg.n, +msg.seed);
        return;
      case 'revive':
        g.revived();
        return;
      case 'gift':
        g.receiveGift(String(msg.from), msg.kind, +msg.c, +msg.ch);
        return;
      case 'wipe':
        g.teamWiped();
        return;
    }
  }
}

/** A floating name over a teammate's head. */
function nameLabel(name: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.font = 'bold 34px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.strokeText(name, 128, 32);
  ctx.fillStyle = '#9fd0ff';
  ctx.fillText(name, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
  const s = new THREE.Sprite(mat);
  s.scale.set(1.2, 0.3, 1);
  s.renderOrder = 5;
  return s;
}
