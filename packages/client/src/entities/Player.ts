import {
  CELL,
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

/** Player movement, stamina and collision (§8.1). */
export class Player {
  x = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  vx = 0;
  vz = 0;
  speed = 0;
  stamina = STAMINA_MAX;
  sprinting = false;
  /** Head-bob phase, advanced by walking. */
  bob = 0;
  onFootstep?: (sprinting: boolean) => void;
  private restTimer = 0;
  private exhausted = false;
  private lastStepSign = 1;

  spawnAt(cx: number, cy: number): void {
    this.x = (cx + 0.5) * CELL;
    this.z = (cy + 0.5) * CELL;
    this.vx = this.vz = 0;
  }

  get cellX(): number {
    return Math.floor(this.x / CELL);
  }

  get cellY(): number {
    return Math.floor(this.z / CELL);
  }

  update(dt: number, input: MoveInput, maze: Maze): void {
    let mx = input.x;
    let my = input.y;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    const moving = len > 0.08;

    // stamina (§8.1): sprint drains 15/s, regenerates 20/s after 1 s of rest
    if (this.exhausted && this.stamina >= 20) this.exhausted = false;
    this.sprinting = input.sprint && moving && my > 0.2 && !this.exhausted && this.stamina > 0;
    if (this.sprinting) {
      this.stamina = Math.max(0, this.stamina - SPRINT_DRAIN * dt);
      if (this.stamina === 0) this.exhausted = true;
      this.restTimer = 0;
    } else {
      this.restTimer += dt;
      if (this.restTimer >= STAMINA_REGEN_DELAY) this.stamina = Math.min(STAMINA_MAX, this.stamina + STAMINA_REGEN * dt);
    }

    const maxSpeed = this.sprinting ? SPRINT_SPEED : WALK_SPEED;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // forward = -Z rotated by yaw, right = +X rotated by yaw
    const tx = (-sin * my + cos * mx) * maxSpeed;
    const tz = (-cos * my - sin * mx) * maxSpeed;
    const k = 1 - Math.exp(-dt * (moving ? 12 : 16));
    this.vx += (tx - this.vx) * k;
    this.vz += (tz - this.vz) * k;

    // sub-step so fast movement can never tunnel through a wall
    const dist = Math.hypot(this.vx, this.vz) * dt;
    const steps = Math.max(1, Math.ceil(dist / 0.15));
    const pos = { x: this.x, z: this.z };
    for (let i = 0; i < steps; i++) {
      pos.x += (this.vx * dt) / steps;
      pos.z += (this.vz * dt) / steps;
      resolveCircle(maze, pos, PLAYER_RADIUS);
    }
    const realSpeed = Math.hypot(pos.x - this.x, pos.z - this.z) / Math.max(dt, 1e-4);
    this.x = pos.x;
    this.z = pos.z;
    this.speed = realSpeed;

    if (realSpeed > 0.3) {
      this.bob += dt * realSpeed * 2.1;
      const s = Math.sign(Math.sin(this.bob));
      if (s !== this.lastStepSign) {
        this.lastStepSign = s;
        this.onFootstep?.(this.sprinting);
      }
    }
  }
}
