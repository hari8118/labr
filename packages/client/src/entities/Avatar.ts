import * as THREE from 'three';

export interface PlayOptions {
  fade?: number;
  once?: boolean;
  timeScale?: number;
  /** Restart even if it is already playing. */
  restart?: boolean;
}

/** What the monster code needs from a body: a KayKit Avatar or a procedural one (ProcBody). */
export interface Body {
  readonly root: THREE.Group;
  readonly model: THREE.Object3D;
  current: string;
  play(name: string, opts?: PlayOptions): void;
  duration(name: string): number;
  update(dt: number): void;
  dispose(): void;
}

/** An animated KayKit character: one mixer, actions created on demand from shared clips. */
export class Avatar implements Body {
  readonly root = new THREE.Group();
  readonly mixer: THREE.AnimationMixer;
  current = '';
  private actions = new Map<string, THREE.AnimationAction>();

  constructor(
    readonly model: THREE.Object3D,
    private clips: Map<string, THREE.AnimationClip>,
  ) {
    this.root.add(model);
    this.mixer = new THREE.AnimationMixer(model);
  }

  action(name: string): THREE.AnimationAction | undefined {
    let a = this.actions.get(name);
    if (!a) {
      const clip = this.clips.get(name);
      if (!clip) return undefined;
      a = this.mixer.clipAction(clip);
      this.actions.set(name, a);
    }
    return a;
  }

  /** Duration of a clip in seconds. */
  duration(name: string): number {
    return this.clips.get(name)?.duration ?? 1;
  }

  play(name: string, opts: PlayOptions = {}): void {
    const next = this.action(name);
    if (!next) return;
    if (name === this.current && !opts.restart) {
      next.timeScale = opts.timeScale ?? 1;
      return;
    }
    const prev = this.current ? this.actions.get(this.current) : undefined;
    next.reset();
    next.timeScale = opts.timeScale ?? 1;
    next.setLoop(opts.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = !!opts.once;
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    if (prev && prev !== next) prev.crossFadeTo(next, opts.fade ?? 0.2, false);
    this.current = name;
  }

  update(dt: number): void {
    this.mixer.update(dt);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    this.model.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (mesh.isMesh && mesh.userData.ownMaterial) (mesh.material as THREE.Material).dispose();
    });
    this.root.removeFromParent();
  }
}
