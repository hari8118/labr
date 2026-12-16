import Peer, { type DataConnection, type MediaConnection, type PeerOptions } from 'peerjs';

/**
 * Co-op networking (v0.6): phones talk to each other directly over WebRTC. A free public
 * broker (PeerJS) only introduces them; no game server and no account is needed.
 *
 * Star layout for game data: every guest connects to the host, the host runs the world and
 * relays. Voice is a full mesh (each pair of phones has its own audio link).
 */
export const ROOM_PREFIX = 'labyrinth-dungeon-v1-';
export const MAX_PLAYERS = 4;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export type NetRole = 'host' | 'client';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Msg = { t: string; [k: string]: any };

/** Broker settings: the public PeerJS cloud, or a local one for testing (?peer=localhost:9000). */
function brokerOptions(): PeerOptions {
  const base: PeerOptions = {
    debug: 0,
    config: {
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
    },
  };
  try {
    const q = new URLSearchParams(location.search).get('peer') ?? localStorage.getItem('ld.peer');
    if (q) {
      const [host, port] = q.split(':');
      return { ...base, host, port: Number(port) || 9000, path: '/', secure: false, config: { iceServers: [] } };
    }
  } catch {
    /* defaults */
  }
  return base;
}

export function newRoomCode(): string {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

export class Net {
  role: NetRole | null = null;
  code = '';
  /** This phone's peer id. */
  id = '';
  private peer: Peer | null = null;
  /** Host: one per guest. Guest: just the host. */
  readonly conns = new Map<string, DataConnection>();
  onMessage?: (from: string, msg: Msg) => void;
  onJoin?: (id: string) => void;
  onLeave?: (id: string) => void;
  onClosed?: (why: string) => void;
  /** Voice */
  private mic: MediaStream | null = null;
  private calls = new Map<string, MediaConnection>();
  private audios = new Map<string, HTMLAudioElement>();
  muted = false;
  onVoice?: (id: string, on: boolean) => void;

  get active(): boolean {
    return this.role !== null;
  }

  get hostId(): string {
    return ROOM_PREFIX + this.code;
  }

  /** Open a room. Resolves with the room code. */
  host(): Promise<string> {
    return new Promise((resolve, reject) => {
      let tries = 0;
      const attempt = () => {
        const code = newRoomCode();
        const peer = new Peer(ROOM_PREFIX + code, brokerOptions());
        peer.on('open', (id) => {
          this.peer = peer;
          this.role = 'host';
          this.code = code;
          this.id = id;
          this.listen(peer);
          resolve(code);
        });
        peer.on('error', (e: { type?: string }) => {
          if (!this.peer && e.type === 'unavailable-id' && tries++ < 4) {
            peer.destroy();
            attempt();
          } else if (!this.peer) {
            peer.destroy();
            reject(new Error(describe(e.type)));
          } else this.onClosed?.(describe(e.type));
        });
      };
      attempt();
    });
  }

  /** Join a room by its code. */
  join(code: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const peer = new Peer(brokerOptions());
      let done = false;
      const fail = (why: string) => {
        if (done) return;
        done = true;
        peer.destroy();
        reject(new Error(why));
      };
      const timer = window.setTimeout(() => fail('Could not reach the room: check the code and your connection'), 15000);
      peer.on('error', (e: { type?: string }) => {
        if (!done) {
          window.clearTimeout(timer);
          fail(e.type === 'peer-unavailable' ? 'No room with that code' : describe(e.type));
        } else this.onClosed?.(describe(e.type));
      });
      peer.on('open', (id) => {
        const c = peer.connect(ROOM_PREFIX + code, { reliable: true, serialization: 'json' });
        c.on('open', () => {
          if (done) return;
          done = true;
          window.clearTimeout(timer);
          this.peer = peer;
          this.role = 'client';
          this.code = code;
          this.id = id;
          this.wire(c);
          this.answerCalls(peer);
          resolve();
        });
      });
    });
  }

  private listen(peer: Peer): void {
    peer.on('connection', (c) => {
      c.on('open', () => {
        if (this.conns.size >= MAX_PLAYERS - 1) {
          c.send({ t: 'full' });
          window.setTimeout(() => c.close(), 300);
          return;
        }
        this.wire(c);
        this.onJoin?.(c.peer);
      });
    });
    this.answerCalls(peer);
    peer.on('disconnected', () => peer.reconnect());
  }

  private wire(c: DataConnection): void {
    this.conns.set(c.peer, c);
    c.on('data', (d) => this.onMessage?.(c.peer, d as Msg));
    const gone = () => {
      if (!this.conns.has(c.peer)) return;
      this.conns.delete(c.peer);
      this.hangUp(c.peer);
      if (this.role === 'client') this.onClosed?.('The host left the game');
      else this.onLeave?.(c.peer);
    };
    c.on('close', gone);
    c.on('error', gone);
  }

  /** Send to one peer (the host, for a guest). */
  send(to: string, msg: Msg): void {
    const c = this.conns.get(to);
    if (c?.open) c.send(msg);
  }

  toHost(msg: Msg): void {
    for (const c of this.conns.values()) if (c.open) c.send(msg);
  }

  broadcast(msg: Msg, except?: string): void {
    for (const [id, c] of this.conns) if (id !== except && c.open) c.send(msg);
  }

  // ---------- voice ----------

  get voiceOn(): boolean {
    return !!this.mic;
  }

  /** Turn the microphone on and call everyone in `peers` (ids) that we should call. */
  async startVoice(peers: string[]): Promise<void> {
    if (!this.peer) return;
    if (!this.mic) {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      this.setMuted(this.muted);
    }
    this.callPeers(peers);
  }

  /** Call the peers we do not have a voice link with yet (the lower id calls, so each pair links once). */
  callPeers(peers: string[]): void {
    if (!this.peer || !this.mic) return;
    for (const id of peers) {
      if (id === this.id || this.calls.has(id) || this.id > id) continue;
      const call = this.peer.call(id, this.mic);
      this.handleCall(call);
    }
  }

  private answerCalls(peer: Peer): void {
    peer.on('call', (call) => {
      // answer with our mic if it is on, or listen only
      call.answer(this.mic ?? undefined);
      this.handleCall(call);
    });
  }

  private handleCall(call: MediaConnection): void {
    this.calls.set(call.peer, call);
    call.on('stream', (stream) => {
      let a = this.audios.get(call.peer);
      if (!a) {
        a = new Audio();
        a.autoplay = true;
        this.audios.set(call.peer, a);
      }
      a.srcObject = stream;
      void a.play().catch(() => undefined);
      this.onVoice?.(call.peer, true);
    });
    const end = () => this.hangUp(call.peer);
    call.on('close', end);
    call.on('error', end);
  }

  private hangUp(id: string): void {
    this.calls.get(id)?.close();
    this.calls.delete(id);
    const a = this.audios.get(id);
    if (a) {
      a.srcObject = null;
      this.audios.delete(id);
    }
    this.onVoice?.(id, false);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.mic?.getAudioTracks().forEach((t) => (t.enabled = !m));
  }

  stopVoice(): void {
    for (const id of [...this.calls.keys()]) this.hangUp(id);
    this.mic?.getTracks().forEach((t) => t.stop());
    this.mic = null;
  }

  close(): void {
    this.stopVoice();
    for (const c of this.conns.values()) c.close();
    this.conns.clear();
    this.peer?.destroy();
    this.peer = null;
    this.role = null;
    this.code = '';
  }
}

function describe(type?: string): string {
  switch (type) {
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return 'No connection to the matchmaking service: check your internet';
    case 'browser-incompatible':
      return 'This device cannot do online play (WebRTC missing)';
    case 'peer-unavailable':
      return 'No room with that code';
    default:
      return `Connection problem (${type ?? 'unknown'})`;
  }
}
