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
  private rumbleGain: GainNode | null = null;
  private breathTimer = 0;
  private heartTimer = 0;
  /** 0 = rested, 1 = tired, 2 = exhausted (set by the game each frame). */
  breathing = 0;
  /** 0..1: how close to death (heartbeat). */
  danger = 0;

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

    // Shift rumble: very low noise, silent until a Shift approaches
    const rum = ctx.createBufferSource();
    rum.buffer = this.noiseBuf;
    rum.loop = true;
    rum.playbackRate.value = 0.6;
    const rlp = ctx.createBiquadFilter();
    rlp.type = 'lowpass';
    rlp.frequency.value = 90;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    rum.connect(rlp).connect(this.rumbleGain).connect(this.master);
    rum.start();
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
    // heavy breathing when tired: the stamina bar you can hear
    this.breathTimer -= dt;
    if (this.breathing > 0 && this.breathTimer <= 0) {
      this.breathTimer = this.breathing >= 2 ? 0.75 : 1.25;
      this.breath(this.breathing >= 2 ? 0.5 : 0.3);
    }
    this.heartTimer -= dt;
    if (this.danger > 0.01 && this.heartTimer <= 0) {
      this.heartTimer = 1.05 - this.danger * 0.45;
      this.heartbeat(0.25 + this.danger * 0.45);
    }
  }

  private get ok(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** A short noise burst through a filter: the building block of most effects. */
  private burst(
    t: number,
    dur: number,
    vol: number,
    filter: BiquadFilterType,
    freq: number,
    q = 1,
    opts: { pan?: number; echo?: boolean; freqTo?: number; attack?: number } = {},
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, t);
    if (opts.freqTo) f.frequency.exponentialRampToValueAtTime(opts.freqTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    const a = opts.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out: AudioNode = src.connect(f).connect(g);
    if (opts.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, opts.pan));
      out = out.connect(p);
    }
    out.connect(this.master);
    if (opts.echo) out.connect(this.echo);
    src.start(t, Math.random() * 1.2, dur + 0.05);
  }

  private tone(t: number, freq: number, dur: number, vol: number, type: OscillatorType = 'sine', freqTo?: number, echo = false): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqTo) o.frequency.exponentialRampToValueAtTime(freqTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    if (echo) g.connect(this.echo);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** The Shift bell (§5.1, T−30 s): a deep, inharmonic toll. */
  bell(): void {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    const base = 98;
    [1, 2.01, 2.76, 4.07, 5.43].forEach((r, i) => this.tone(t, base * r, 5.5 - i * 0.8, 0.22 / (i + 1), 'sine', undefined, true));
    this.burst(t, 0.08, 0.3, 'bandpass', 2400, 2);
  }

  /** Low rumble that grows as the Shift approaches (0..1). */
  setRumble(level: number): void {
    if (!this.ctx || !this.rumbleGain) return;
    this.rumbleGain.gain.setTargetAtTime(level * 1.1, this.ctx.currentTime, 0.4);
  }

  /** Stone grinding while the walls move. */
  grind(seconds: number): void {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    for (let k = 0; k < seconds * 6; k++) {
      this.burst(t + k / 6 + Math.random() * 0.05, 0.35, 0.18 + Math.random() * 0.12, 'bandpass', 180 + Math.random() * 220, 3, { pan: Math.random() * 1.6 - 0.8 });
    }
    this.tone(t, 55, seconds, 0.25, 'sawtooth', 38);
  }

  /** Crush pillars slam up. */
  slam(): void {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 90, 0.6, 0.6, 'sine', 30);
    this.burst(t, 0.5, 0.6, 'lowpass', 600, 1, { echo: true });
  }

  tick(urgent: boolean): void {
    if (!this.ok) return;
    this.tone(this.ctx!.currentTime, urgent ? 1320 : 990, 0.08, 0.12, 'square');
  }

  swing(heavy: boolean): void {
    if (!this.ok) return;
    this.burst(this.ctx!.currentTime, heavy ? 0.28 : 0.18, 0.22, 'bandpass', heavy ? 500 : 900, 1.5, { freqTo: heavy ? 1400 : 2400, attack: 0.05 });
  }

  /** Weapon hits bone. */
  hit(pan = 0, heavy = false): void {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.burst(t, 0.12, heavy ? 0.7 : 0.5, 'bandpass', heavy ? 700 : 1500, 2, { pan });
    this.tone(t, heavy ? 160 : 240, 0.12, 0.3, 'triangle', 80);
  }

  hurt(): void {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 180, 0.25, 0.35, 'sawtooth', 90);
    this.burst(t, 0.2, 0.35, 'lowpass', 900);
  }

  /** Skeleton growl, panned toward the monster. */
  growl(pan: number, vol: number): void {
    if (!this.ok || vol < 0.02) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(75 + Math.random() * 30, t);
    o.frequency.linearRampToValueAtTime(55, t + 0.9);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 17;
    const lg = ctx.createGain();
    lg.gain.value = 12;
    lfo.connect(lg).connect(o.frequency);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 420;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol * 0.5, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    o.connect(f).connect(g).connect(p).connect(this.master);
    p.connect(this.echo);
    o.start(t);
    lfo.start(t);
    o.stop(t + 1.05);
    lfo.stop(t + 1.05);
  }

  /** Bone clatter (skeleton footsteps, collapsing). */
  rattle(pan: number, vol: number, count = 3): void {
    if (!this.ok || vol < 0.02) return;
    const t = this.ctx!.currentTime;
    for (let k = 0; k < count; k++) this.burst(t + k * 0.05 + Math.random() * 0.03, 0.05, vol * 0.5, 'bandpass', 2000 + Math.random() * 1500, 4, { pan });
  }

  pickup(): void {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 660, 0.15, 0.15, 'triangle');
    this.tone(t + 0.08, 990, 0.2, 0.12, 'triangle');
  }

  /** Rune Stone found or placed: a bright arpeggio. */
  rune(): void {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    [523, 659, 784, 1046].forEach((f, i) => this.tone(t + i * 0.09, f, 1.2, 0.12, 'sine', undefined, true));
  }

  boom(): void {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 120, 1.0, 0.8, 'sine', 25);
    this.burst(t, 1.2, 0.9, 'lowpass', 1800, 0.7, { echo: true, freqTo: 200 });
  }

  /** Walking down to the next floor. */
  descend(): void {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 220, 2.2, 0.2, 'sine', 55, true);
    [392, 523, 659].forEach((f, i) => this.tone(t + 0.3 + i * 0.25, f, 1.5, 0.1, 'triangle', undefined, true));
  }

  private breath(vol: number): void {
    const t = this.ctx!.currentTime;
    this.burst(t, 0.45, vol * 0.5, 'bandpass', 1100, 0.8, { attack: 0.15 });
    this.burst(t + 0.5, 0.5, vol * 0.4, 'bandpass', 800, 0.8, { attack: 0.1 });
  }

  private heartbeat(vol: number): void {
    const t = this.ctx!.currentTime;
    this.tone(t, 60, 0.15, vol, 'sine', 40);
    this.tone(t + 0.22, 55, 0.15, vol * 0.8, 'sine', 38);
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

  footstep(sprinting: boolean, crouching = false): void {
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
    const vol = sprinting ? 0.5 : crouching ? 0.08 : 0.3;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    src.connect(bp).connect(g);
    g.connect(this.master);
    g.connect(this.echo);
    src.start(t, Math.random() * 1.5, 0.1);
  }
}
