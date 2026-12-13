/**
 * Procedural catacomb ambience (§15): a low air rumble, random echoing drips and
 * footsteps, all generated in code (0 MB of audio files).
 */
export class Ambience {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private echo!: DelayNode;
  private noiseBuf!: AudioBuffer;
  private dripTimer = 0;

  start(volume: number): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = volume;
    this.master.connect(ctx.destination);

    // brown noise buffer (2 s, looped)
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }

    // air rumble
    const air = ctx.createBufferSource();
    air.buffer = this.noiseBuf;
    air.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 180;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.35;
    air.connect(lp).connect(airGain).connect(this.master);
    air.start();

    // shared echo for drips and steps (cheap "stone room" feel)
    this.echo = ctx.createDelay(1);
    this.echo.delayTime.value = 0.23;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const echoLp = ctx.createBiquadFilter();
    echoLp.type = 'lowpass';
    echoLp.frequency.value = 1800;
    this.echo.connect(echoLp).connect(fb).connect(this.echo);
    echoLp.connect(this.master);
  }

  setVolume(v: number): void {
    if (this.ctx) this.master.gain.value = v;
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  resume(): void {
    void this.ctx?.resume();
  }

  update(dt: number): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.dripTimer -= dt;
    if (this.dripTimer <= 0) {
      this.dripTimer = 1.5 + Math.random() * 5;
      this.drip();
    }
  }

  private drip(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    const f = 900 + Math.random() * 900;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 0.45, t + 0.09);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12 + Math.random() * 0.1, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(g).connect(pan);
    pan.connect(this.master);
    pan.connect(this.echo);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  footstep(sprinting: boolean): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 350 + Math.random() * 250;
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    const vol = sprinting ? 0.5 : 0.3;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    src.connect(bp).connect(g);
    g.connect(this.master);
    g.connect(this.echo);
    src.start(t, Math.random() * 1.5, 0.1);
  }
}
