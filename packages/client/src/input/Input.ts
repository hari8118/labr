/**
 * Touch + keyboard/mouse input (§14.1).
 * Left 45% of the screen: floating joystick (push past the ring to sprint).
 * Right side: drag to look. Keyboard: WASD/arrows, Shift sprint, C camera.
 */
export class Input {
  moveX = 0;
  moveY = 0;
  sprintHeld = false;
  sprintToggle = false;
  enabled = false;
  onCameraKey?: () => void;
  /** Any other key press while enabled (attack, interact, slots). */
  onKey?: (code: string) => void;
  /** Key released (hold-to-charge attack, hold-to-aim throw). */
  onKeyUp?: (code: string) => void;
  private lookDX = 0;
  private lookDY = 0;
  private joyId: number | null = null;
  private joyOX = 0;
  private joyOY = 0;
  private joySprint = false;
  private lookId: number | null = null;
  private lookX = 0;
  private lookY = 0;
  private keys = new Set<string>();
  /** Joystick radius in CSS px; grows with the UI scale on bigger screens (§20.6). */
  private R = 56;

  setScale(u: number): void {
    this.R = Math.round(56 * u);
  }

  constructor(
    private layer: HTMLElement,
    private joyBase: HTMLElement,
    private joyKnob: HTMLElement,
  ) {
    layer.addEventListener('pointerdown', this.down);
    layer.addEventListener('pointermove', this.move);
    layer.addEventListener('pointerup', this.up);
    layer.addEventListener('pointercancel', this.up);
    layer.addEventListener('lostpointercapture', this.up);
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyC') this.onCameraKey?.();
      else if (this.enabled) this.onKey?.(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      this.onKeyUp?.(e.code);
    });
    window.addEventListener('blur', () => this.keys.clear());
  }

  private down = (e: PointerEvent) => {
    if (!this.enabled) return;
    const left = e.clientX < window.innerWidth * 0.45;
    if (left && this.joyId === null) {
      this.joyId = e.pointerId;
      this.joyOX = e.clientX;
      this.joyOY = e.clientY;
      this.joyBase.style.transform = `translate(${e.clientX - this.R}px, ${e.clientY - this.R}px)`;
      this.joyBase.classList.add('on');
      this.setKnob(0, 0);
    } else if (!left && this.lookId === null) {
      this.lookId = e.pointerId;
      this.lookX = e.clientX;
      this.lookY = e.clientY;
    } else return;
    this.layer.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  private move = (e: PointerEvent) => {
    if (e.pointerId === this.joyId) {
      const dx = e.clientX - this.joyOX;
      const dy = e.clientY - this.joyOY;
      const d = Math.hypot(dx, dy);
      const k = d > this.R ? this.R / d : 1;
      this.moveX = (dx * k) / this.R;
      this.moveY = (-dy * k) / this.R;
      // push a little past the ring to run (easier than before)
      this.joySprint = d > this.R * 1.12 && this.moveY > 0.35;
      this.setKnob(dx * k, dy * k);
      this.joyBase.classList.toggle('sprint', this.joySprint);
    } else if (e.pointerId === this.lookId) {
      this.lookDX += e.clientX - this.lookX;
      this.lookDY += e.clientY - this.lookY;
      this.lookX = e.clientX;
      this.lookY = e.clientY;
    }
  };

  private up = (e: PointerEvent) => {
    if (e.pointerId === this.joyId) {
      this.joyId = null;
      this.moveX = this.moveY = 0;
      this.joySprint = false;
      this.joyBase.classList.remove('on', 'sprint');
    } else if (e.pointerId === this.lookId) {
      this.lookId = null;
    }
  };

  private setKnob(x: number, y: number): void {
    this.joyKnob.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** Movement for this frame (touch joystick merged with keyboard). */
  movement(): { x: number; y: number; sprint: boolean } {
    let x = this.moveX;
    let y = this.moveY;
    const k = this.keys;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    const sprint = this.joySprint || this.sprintToggle || k.has('ShiftLeft') || k.has('ShiftRight');
    return { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)), sprint };
  }

  /** Extra look movement from another control (dragging while aiming a throw). */
  addLook(dx: number, dy: number): void {
    if (!this.enabled) return;
    this.lookDX += dx;
    this.lookDY += dy;
  }

  /** Accumulated look delta in pixels since last call. */
  consumeLook(): { dx: number; dy: number } {
    const r = { dx: this.lookDX, dy: this.lookDY };
    this.lookDX = this.lookDY = 0;
    return r;
  }

  reset(): void {
    this.moveX = this.moveY = this.lookDX = this.lookDY = 0;
    this.joyId = this.lookId = null;
    this.joySprint = false;
    this.keys.clear();
    this.joyBase.classList.remove('on', 'sprint');
  }
}
