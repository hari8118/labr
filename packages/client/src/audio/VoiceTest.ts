/**
 * Phase 0 voice spike (§22, §28): checks that the microphone and WebRTC (Opus) work on
 * this device by sending your mic through a local peer-to-peer connection and back.
 */
export class VoiceTest {
  private stream: MediaStream | null = null;
  private pcs: RTCPeerConnection[] = [];
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private monitor: GainNode | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private raf = 0;

  constructor(
    private log: (line: string, ok?: boolean) => void,
    private meter: HTMLElement,
  ) {}

  async start(): Promise<void> {
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      this.log('Microphone API not available here', false);
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      this.log('Microphone permission granted', true);
    } catch (e) {
      this.log(`Microphone blocked: ${(e as Error).name}`, false);
      return;
    }
    try {
      const a = new RTCPeerConnection();
      const b = new RTCPeerConnection();
      this.pcs = [a, b];
      a.onicecandidate = (e) => e.candidate && void b.addIceCandidate(e.candidate);
      b.onicecandidate = (e) => e.candidate && void a.addIceCandidate(e.candidate);
      const received = new Promise<MediaStream>((resolve) => {
        b.ontrack = (e) => resolve(e.streams[0] ?? new MediaStream([e.track]));
      });
      for (const t of this.stream.getAudioTracks()) a.addTrack(t, this.stream);
      const offer = await a.createOffer();
      await a.setLocalDescription(offer);
      await b.setRemoteDescription(offer);
      const answer = await b.createAnswer();
      await b.setLocalDescription(answer);
      await a.setRemoteDescription(answer);
      const remote = await received;
      this.log('WebRTC connection established', true);

      // Chrome quirk (§22): a remote stream must also be attached to a media element.
      this.audioEl = new Audio();
      this.audioEl.muted = true;
      this.audioEl.srcObject = remote;
      void this.audioEl.play().catch(() => undefined);

      this.ctx = new AudioContext();
      const src = this.ctx.createMediaStreamSource(remote);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.monitor = this.ctx.createGain();
      this.monitor.gain.value = 0;
      src.connect(this.analyser);
      src.connect(this.monitor).connect(this.ctx.destination);
      this.tick();

      setTimeout(() => void this.reportCodec(b), 1500);
    } catch (e) {
      this.log(`WebRTC failed: ${(e as Error).message}`, false);
    }
  }

  /** Hear yourself (use headphones to avoid feedback). */
  setMonitor(on: boolean): void {
    if (this.monitor) this.monitor.gain.value = on ? 1 : 0;
  }

  private async reportCodec(pc: RTCPeerConnection): Promise<void> {
    try {
      const stats = await pc.getStats();
      let codec = '';
      stats.forEach((r) => {
        if (r.type === 'codec' && typeof r.mimeType === 'string' && r.mimeType.startsWith('audio')) codec = r.mimeType;
      });
      this.log(`Audio codec: ${codec || 'unknown'}`, codec.toLowerCase().includes('opus'));
      this.log('Speak: the bar should move with your voice', true);
    } catch {
      /* ignore */
    }
  }

  private tick = () => {
    if (!this.analyser) return;
    const data = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += ((v - 128) / 128) ** 2;
    const rms = Math.sqrt(sum / data.length);
    this.meter.style.width = `${Math.min(100, rms * 400)}%`;
    this.raf = requestAnimationFrame(this.tick);
  };

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.pcs.forEach((p) => p.close());
    void this.ctx?.close();
    if (this.audioEl) this.audioEl.srcObject = null;
    this.stream = null;
    this.pcs = [];
    this.ctx = null;
    this.analyser = null;
    this.monitor = null;
    this.meter.style.width = '0%';
  }
}
