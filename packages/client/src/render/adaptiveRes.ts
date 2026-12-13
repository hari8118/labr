/**
 * Adaptive resolution (§20.8): lower the render scale a little when frames are slow,
 * raise it again slowly when there is headroom. Hysteresis avoids oscillation.
 */
export class AdaptiveResolution {
  scale = 1;
  readonly min = 0.6;
  /** Seconds spent at the minimum scale while still too slow. */
  starvedFor = 0;
  private acc = 0;
  private frames = 0;
  private window = 0;
  private fastFor = 0;
  private cooldown = 0;

  /** Returns true when the scale changed. */
  update(frameMs: number, targetMs: number, dt: number): boolean {
    this.acc += frameMs;
    this.frames++;
    this.window += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.window < 2) return false;
    const avg = this.acc / this.frames;
    const elapsed = this.window;
    this.acc = this.frames = this.window = 0;

    if (avg > targetMs * 1.15) {
      this.fastFor = 0;
      if (this.scale > this.min) {
        this.scale = Math.max(this.min, this.scale * 0.9);
        this.cooldown = 8;
        return true;
      }
      this.starvedFor += elapsed;
      return false;
    }
    this.starvedFor = 0;
    if (avg < targetMs * 1.03) this.fastFor += elapsed;
    else this.fastFor = 0;
    if (this.fastFor >= 5 && this.cooldown === 0 && this.scale < 1) {
      this.scale = Math.min(1, this.scale * 1.05);
      this.fastFor = 0;
      return true;
    }
    return false;
  }

  reset(): void {
    this.scale = 1;
    this.starvedFor = this.acc = this.frames = this.window = this.fastFor = this.cooldown = 0;
  }
}
