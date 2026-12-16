import {
  JUMP,
  CELL,
  CROUCH_EYE_DROP,
  CROUCH_SPEED,
  PLAYER,
  PLAYER_RADIUS,
  resolveCircle,
  SPRINT_DRAIN,
  SPRINT_SPEED,
  STAMINA_MAX,
  STAMINA_REGEN,
  STAMINA_REGEN_DELAY,
  WALK_SPEED,
  type Maze,
} from '@ld/shared';

export interface MoveInput {
  /** Strafe, -1..1 (right positive). */
  x: number;
  /** Forward, -1..1. */
  y: number;
  sprint: boolean;
}

/**
 * Player movement, health and stamina (§8.1).
 * Stamina matters (play-test feedback): below 30% your legs get heavy and you slow down
 * (down to 60% speed when empty), and once it hits 0 you can't sprint until it is back to 35.
 */
export class Player {
  x = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  vx = 0;
  vz = 0;
  speed = 0;
  health: number = PLAYER.health;
  maxHealth: number = PLAYER.health;
  stamina = STAMINA_MAX;
  sprinting = false;
  exhausted = false;
  /** Moving backwards (for the walk-back animation). */
  backwards = false;
  /** Seconds of damage immunity left (after Second Wind). */
  invulnerable = 0;
  /** Head-bob phase, advanced by walking. */
  bob = 0;
  /** Stamina regeneration multiplier from what you carry (§8.1: medium −10%, heavy −20%). */
  regenFactor = 1;
  /** Crouching (toggle): slow and quiet, no sprinting. */
  crouching = false;
  /** How far the eyes are lowered right now (eases in and out). */
  eyeDrop = 0;
  /** Height of the feet above the floor while jumping, and vertical speed. */
  y = 0;
  vy = 0;
  onFootstep?: (sprinting: boolean) => void;
  /** Feet back on the floor after a jump. */
  onLand?: () => void;
  /** Most stamina you can have (grows with your level, §8.4). */
  staminaMax = STAMINA_MAX;
  /** Walking/running speed bonus from your level. */
  speedBonus = 1;
  /** Held back by a web or a mummy's grip: speed factor and seconds left. */
  slowK = 1;
  slowFor = 0;
  private restTimer = 0;
  private lastStepSign = 1;
  private kx = 0;
  private kz = 0;

  spawnAt(cx: number, cy: number): void {
    this.x = (cx + 0.5) * CELL;
    this.z = (cy + 0.5) * CELL;
    this.vx = this.vz = this.kx = this.kz = 0;
  }

  get cellX(): number {
    return Math.floor(this.x / CELL);
  }

  get cellY(): number {
    return Math.floor(this.z / CELL);
  }

  get alive(): boolean {
    return this.health > 0;
  }

  /** 1 when rested, falling to PLAYER.tiredSpeed at 0 stamina (below the tired threshold). */
  get legs(): number {
    const f = this.stamina / this.staminaMax;
    if (f >= PLAYER.tiredBelow) return 1;
    return PLAYER.tiredSpeed + (1 - PLAYER.tiredSpeed) * (f / PLAYER.tiredBelow);
  }

  get tired(): boolean {
    return this.stamina / this.staminaMax < PLAYER.tiredBelow;
  }

  /** Use stamina for an action. Returns the fraction that was available (weak swing if < 1). */
  spendStamina(cost: number): number {
    const k = Math.min(1, this.stamina / cost);
    this.stamina = Math.max(0, this.stamina - cost);
    if (this.stamina === 0) this.exhausted = true;
    this.restTimer = 0;
    return k;
  }

  /** Push the player (monster hits, explosions): adds velocity in m/s. */
  knock(dx: number, dz: number): void {
    this.kx += dx;
    this.kz += dz;
  }

  /** Webbed or grabbed: move at k × speed for a few seconds (the strongest hold wins). */
  slow(k: number, seconds: number): void {
    if (this.slowFor <= 0 || k <= this.slowK) this.slowK = k;
    this.slowFor = Math.max(this.slowFor, seconds);
  }

  heal(n: number, cap = this.maxHealth): void {
    if (this.health < cap) this.health = Math.min(cap, this.health + n);
  }

  get airborne(): boolean {
    return this.y > 0.02 || this.vy > 0;
  }

  /** Jump if standing on the floor with enough stamina. Returns true if it worked. */
  jump(speed: number, cost: number): boolean {
    if (!this.alive || this.airborne || this.crouching || this.stamina < cost) return false;
    this.vy = speed;
    this.stamina -= cost;
    this.restTimer = 0;
    return true;
  }

  update(dt: number, input: MoveInput, maze: Maze): void {
    let mx = input.x;
    let my = input.y;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    const moving = len > 0.08 && this.alive;
    if (!this.alive) mx = my = 0;
    this.backwards = moving && my < -0.3;
    if (this.invulnerable > 0) this.invulnerable -= dt;
    if (this.slowFor > 0) {
      this.slowFor -= dt;
      if (this.slowFor <= 0) this.slowK = 1;
    }

    // stamina: sprint drains 15/s, regenerates 20/s after 1 s of rest
    if (this.exhausted && this.stamina >= PLAYER.recoverAt) this.exhausted = false;
    this.sprinting = input.sprint && !this.crouching && moving && my > 0.2 && !this.exhausted && this.stamina > 0;
    this.eyeDrop += ((this.crouching ? CROUCH_EYE_DROP : 0) - this.eyeDrop) * Math.min(1, dt * 8);
    if (this.sprinting) {
      this.stamina = Math.max(0, this.stamina - SPRINT_DRAIN * dt);
      if (this.stamina === 0) this.exhausted = true;
      this.restTimer = 0;
    } else {
      this.restTimer += dt;
      if (this.restTimer >= STAMINA_REGEN_DELAY) {
        // catching your breath is slower while moving
        const regen = STAMINA_REGEN * this.regenFactor * (moving ? 0.6 : 1);
        this.stamina = Math.min(this.staminaMax, this.stamina + regen * dt);
      }
    }

    const base = this.sprinting ? SPRINT_SPEED : this.crouching ? CROUCH_SPEED : WALK_SPEED;
    const maxSpeed = base * (this.sprinting ? 1 : this.legs) * (this.backwards ? 0.7 : 1) * this.slowK * this.speedBonus;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // forward = -Z rotated by yaw, right = +X rotated by yaw
    const tx = (-sin * my + cos * mx) * maxSpeed;
    const tz = (-cos * my - sin * mx) * maxSpeed;
    // in the air you keep your run-up speed: little steering
    const k = 1 - Math.exp(-dt * (this.airborne ? 2.5 : moving ? (this.tired ? 7 : 12) : 16));
    this.vx += (tx - this.vx) * k;
    this.vz += (tz - this.vz) * k;
    // knockback is a short burst of velocity that dies out quickly
    const vx = this.vx + this.kx;
    const vz = this.vz + this.kz;
    const kd = Math.exp(-dt * 7);
    this.kx *= kd;
    this.kz *= kd;

    // sub-step so fast movement can never tunnel through a wall
    const dist = Math.hypot(vx, vz) * dt;
    const steps = Math.max(1, Math.ceil(dist / 0.15));
    const pos = { x: this.x, z: this.z };
    for (let i = 0; i < steps; i++) {
      pos.x += (vx * dt) / steps;
      pos.z += (vz * dt) / steps;
      resolveCircle(maze, pos, PLAYER_RADIUS);
    }
    const realSpeed = Math.hypot(pos.x - this.x, pos.z - this.z) / Math.max(dt, 1e-4);
    this.x = pos.x;
    this.z = pos.z;
    this.speed = realSpeed;

    if (this.airborne) {
      this.vy -= JUMP.gravity * dt;
      this.y += this.vy * dt;
      if (this.y <= 0) {
        this.y = 0;
        this.vy = 0;
        this.onLand?.();
      }
    } else if (realSpeed > 0.3) {
      this.bob += dt * realSpeed * 2.1;
      const s = Math.sign(Math.sin(this.bob));
      if (s !== this.lastStepSign) {
        this.lastStepSign = s;
        this.onFootstep?.(this.sprinting);
      }
    }
  }
}
