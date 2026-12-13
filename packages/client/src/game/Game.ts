import * as THREE from 'three';
import { bfs, CELL, DIRS, FLOOR_PRESETS, generateFloor, hasWall, N, randomSeed, type Floor } from '@ld/shared';
import { PRESETS, lowerPreset, type Preset } from '../render/presets';
import { createCatacombTextures, disposeTextures, type WorldTextures } from '../render/textures';
import { LightMask } from '../render/lightMask';
import { AdaptiveResolution } from '../render/adaptiveRes';
import { MazeView } from '../world/MazeView';
import { HandTorch } from '../world/torch';
import { Player } from '../entities/Player';
import { CharacterModel } from '../entities/CharacterModel';
import { CameraRig } from '../camera/CameraRig';
import type { Input } from '../input/Input';
import type { Ambience } from '../audio/Ambience';
import { Minimap } from '../ui/Minimap';
import { saveSettings, settings, type PresetName } from '../settings';

export interface GameUi {
  stats: HTMLElement;
  stamina: HTMLElement;
  minimap: HTMLCanvasElement;
  cameraButton: HTMLElement;
  toast(msg: string): void;
}

const TORCH_RADIUS = 10;
const SCONCE_RADIUS = 9;
const FOG_COLOR = 0x050403;

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 1, 0.05, 80);
  readonly player = new Player();
  readonly rig: CameraRig;
  preset: Preset;
  floor!: Floor;
  /** Input enabled (false while the title or a menu is open). */
  playing = false;

  private view: MazeView | null = null;
  private mask: LightMask | null = null;
  private tex: WorldTextures | null = null;
  private minimap: Minimap | null = null;
  private lightGroup = new THREE.Group();
  private lights: THREE.PointLight[] = [];
  private lightTarget: number[] = [];
  /** Which sconce each pooled light (slot >= 1) is showing, or -1. */
  private slotSconce: number[] = [];
  private sconceDist = new Int32Array(0);
  private lastPlayerCell = -1;
  private vmTorch: HandTorch;
  private vmGroup = new THREE.Group();
  private tppTorch: HandTorch;
  private character: CharacterModel;
  private hemi: THREE.HemisphereLight;
  private adaptive = new AdaptiveResolution();
  private time = 0;
  private lastFrame = 0;
  private statFrames = 0;
  private statTime = 0;
  private statMs = 0;
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector2();
  private glowTex: THREE.Texture;

  constructor(
    canvas: HTMLCanvasElement,
    initialPreset: PresetName,
    private input: Input,
    private ambience: Ambience,
    private ui: GameUi,
    private gpuName: string,
  ) {
    this.preset = PRESETS[initialPreset];
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.preset.antialias,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = settings.brightness;
    this.scene.background = new THREE.Color(FOG_COLOR);
    this.scene.fog = new THREE.Fog(FOG_COLOR, 1.5, this.preset.viewDistance);
    this.hemi = new THREE.HemisphereLight(0x5a4d40, 0x0d0a08, 0.35);
    this.scene.add(this.hemi, this.lightGroup, this.camera);

    this.rig = new CameraRig(this.camera, settings.camera);
    this.rig.headBob = settings.headBob;
    this.rig.fppFov = settings.fov;

    // glow texture for the hand torch (the world textures have their own copy)
    this.glowTex = createGlow();
    this.vmTorch = new HandTorch(this.glowTex, { viewModel: true });
    this.vmGroup.add(this.vmTorch.group);
    this.vmGroup.position.set(0.36, -0.78, -0.58);
    this.vmGroup.rotation.set(-0.5, 0.1, -0.12);
    this.camera.add(this.vmGroup);
    this.tppTorch = new HandTorch(this.glowTex, { viewModel: false });
    this.character = new CharacterModel(0x5e2c14, this.tppTorch);
    this.scene.add(this.character.root);

    this.player.onFootstep = (sprint) => this.ambience.footstep(sprint);
    input.onCameraKey = () => this.toggleCamera();

    this.applyPreset(initialPreset, false);
    this.newMaze();
    window.addEventListener('resize', () => this.resize());
    this.resize();
    requestAnimationFrame(this.frame);
  }

  // ---------- setup ----------

  applyPreset(name: PresetName, rebuildWorld = true): void {
    this.preset = PRESETS[name];
    const p = this.preset;
    if (this.tex) disposeTextures(this.tex);
    this.tex = createCatacombTextures(p.textureSize, p.normalMaps, p.anisotropy);
    (this.scene.fog as THREE.Fog).far = p.viewDistance;
    this.camera.far = p.viewDistance + 8;
    this.camera.updateProjectionMatrix();

    // fixed light pool: the count never changes during play (no shader recompiles, §20.3.3)
    this.lights.forEach((l) => l.removeFromParent());
    this.lights = [];
    for (let i = 0; i < p.lights; i++) {
      const torch = i === 0;
      const l = new THREE.PointLight(torch ? 0xffa865 : 0xff9446, 0, torch ? TORCH_RADIUS : SCONCE_RADIUS, 2);
      this.lightGroup.add(l);
      this.lights.push(l);
    }
    this.lightTarget = new Array(p.lights).fill(0);
    this.slotSconce = new Array(p.lights).fill(-1);
    this.adaptive.reset();
    this.resize();
    if (rebuildWorld) this.buildWorld();
  }

  newMaze(seed = randomSeed()): void {
    const size = FLOOR_PRESETS[settings.mazeSize];
    this.floor = generateFloor({ ...size, seed, sconceDensity: 3 });
    const { x, y } = this.floor.spawn;
    this.player.spawnAt(x, y);
    // face an open corridor
    const m = this.floor.maze;
    const yawFor = [0, -Math.PI / 2, Math.PI, Math.PI / 2];
    const open = DIRS.find((d) => !hasWall(m, x, y, d)) ?? N;
    this.player.yaw = yawFor[open];
    this.player.pitch = 0;
    this.buildWorld();
  }

  private buildWorld(): void {
    this.view?.dispose();
    this.mask?.dispose();
    this.mask = new LightMask(this.floor.maze);
    this.view = new MazeView(this.floor, this.preset, this.tex!, this.mask);
    this.scene.add(this.view.group);
    this.minimap = new Minimap(this.ui.minimap, this.floor);
    this.sconceDist = new Int32Array(this.floor.maze.w * this.floor.maze.h);
    this.slotSconce.fill(-1);
    this.lastPlayerCell = -1;
    this.renderer.compile(this.scene, this.camera); // shader warm-up (§20.3.4)
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, this.preset.pixelRatioCap) * this.adaptive.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setBrightness(v: number): void {
    this.renderer.toneMappingExposure = v;
  }

  toggleCamera(): void {
    settings.camera = this.rig.toggle();
    saveSettings();
    this.ui.cameraButton.textContent = settings.camera === 'fpp' ? 'FPP' : 'TPP';
  }

  // ---------- frame loop ----------

  private fpsCap(): number {
    return settings.fpsCap || this.preset.fps;
  }

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    const cap = this.fpsCap();
    const elapsed = now - this.lastFrame;
    if (elapsed < 1000 / cap - 2) return;
    this.lastFrame = now;
    if (elapsed > 500) return; // first frame or returning from background
    const dt = Math.min(0.1, elapsed / 1000);
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.trackPerformance(elapsed, dt, cap);
  };

  private update(dt: number): void {
    this.time += dt;
    const p = this.player;
    const maze = this.floor.maze;

    if (this.playing) {
      const look = this.input.consumeLook();
      const k = 0.0042 * settings.sensitivity;
      p.yaw -= look.dx * k;
      p.pitch -= look.dy * k * (settings.invertY ? -1 : 1);
      const mv = this.input.movement();
      p.update(dt, mv, maze);
    } else {
      // attract mode behind the title screen: slowly look around
      p.yaw += dt * 0.15;
      p.update(dt, { x: 0, y: 0, sprint: false }, maze);
    }
    const [lo, hi] = this.rig.pitchLimits();
    p.pitch = Math.max(lo, Math.min(hi, p.pitch));

    this.rig.update(dt, p, maze);
    this.character.update(dt, p.speed, p.x, p.z, p.yaw);
    const tpp = this.rig.blend > 0.5;
    this.character.root.visible = tpp && this.rig.armLength > 0.7;
    this.vmGroup.visible = !tpp;
    // view-model sway while walking
    const moving = Math.min(1, p.speed / 3.5);
    this.vmGroup.position.set(0.36 + Math.cos(p.bob) * 0.012 * moving, -0.78 + Math.abs(Math.sin(p.bob)) * 0.02 * moving, -0.58);
    this.vmTorch.update(this.time);
    this.tppTorch.update(this.time);
    this.scene.updateMatrixWorld();

    this.updateLights(dt);
    this.view!.update(this.time, this.camera.position, this.preset.viewDistance);
    this.minimap!.update(dt, p.x, p.z, p.yaw);
    this.ambience.update(dt);
    this.ui.stamina.style.width = `${p.stamina}%`;
    this.ui.stamina.parentElement!.classList.toggle('low', p.stamina < 25);
  }

  private updateLights(dt: number): void {
    const mask = this.mask!;
    const view = this.view!;
    const maze = this.floor.maze;
    const p = this.player;

    // slot 0: the player's torch
    const anchor = this.rig.blend > 0.5 ? this.tppTorch.flameAnchor : this.vmTorch.flameAnchor;
    anchor.getWorldPosition(this.tmpV);
    if (this.rig.blend > 0.5) {
      // in third person, keep the light a little ahead of the body so the character isn't blown out
      this.tmpV.x -= Math.sin(p.yaw) * 0.6;
      this.tmpV.z -= Math.cos(p.yaw) * 0.6;
      this.tmpV.y += 0.3;
    }
    const torch = this.lights[0];
    torch.position.copy(this.tmpV);
    const flicker = 0.88 + Math.sin(this.time * 9.3) * 0.06 + Math.sin(this.time * 23.1) * 0.04 + (Math.random() - 0.5) * 0.04;
    torch.intensity = 6.5 * flicker;
    mask.setLight(0, torch.position.x, torch.position.z, TORCH_RADIUS, true);

    // other slots: nearest wall sconces by path distance, re-picked when the player changes cell
    const cell = p.cellY * maze.w + p.cellX;
    if (cell !== this.lastPlayerCell && this.lights.length > 1) {
      this.lastPlayerCell = cell;
      bfs(maze, [cell], 7, this.sconceDist);
      const wanted = view.sconces
        .map((s, i) => ({ i, d: this.sconceDist[s.cell] }))
        .filter((s) => s.d >= 0)
        .sort((a, b) => a.d - b.d)
        .slice(0, this.lights.length - 1)
        .map((s) => s.i);
      // keep sconces that are still wanted in the same slot to avoid popping
      for (let slot = 1; slot < this.lights.length; slot++) {
        if (this.slotSconce[slot] !== -1 && !wanted.includes(this.slotSconce[slot])) this.slotSconce[slot] = -1;
      }
      for (const sc of wanted) {
        if (this.slotSconce.includes(sc)) continue;
        const free = this.slotSconce.findIndex((v, slot) => slot > 0 && v === -1);
        if (free > 0) {
          this.slotSconce[free] = sc;
          const f = view.sconces[sc].flame;
          this.lights[free].position.copy(f);
          this.lights[free].intensity = 0;
          mask.setLight(free, f.x, f.z, SCONCE_RADIUS, true, true);
        }
      }
      for (let slot = 1; slot < this.lights.length; slot++) {
        this.lightTarget[slot] = this.slotSconce[slot] === -1 ? 0 : 5;
        if (this.slotSconce[slot] === -1) mask.setLight(slot, 0, 0, 0, false);
      }
    }
    for (let slot = 1; slot < this.lights.length; slot++) {
      const l = this.lights[slot];
      const target = this.lightTarget[slot] * (0.9 + Math.sin(this.time * 11 + slot * 2.3) * 0.07);
      l.intensity += (target - l.intensity) * Math.min(1, dt * 4);
    }
  }

  private trackPerformance(elapsed: number, dt: number, cap: number): void {
    this.statFrames++;
    this.statTime += dt;
    this.statMs += elapsed;
    if (this.adaptive.update(elapsed, 1000 / cap, dt)) this.resize();

    if (settings.quality === 'auto' && this.adaptive.starvedFor >= 4) {
      const lower = lowerPreset(this.preset.name);
      this.adaptive.starvedFor = 0;
      if (lower) {
        settings.autoQuality = lower;
        saveSettings();
        this.applyPreset(lower);
        this.ui.toast(`Graphics set to ${lower.toUpperCase()} for smooth play`);
      }
    }

    if (this.statTime >= 0.5) {
      if (settings.showStats) {
        const info = this.renderer.info.render;
        const size = this.renderer.getDrawingBufferSize(this.tmpV2);
        this.ui.stats.textContent =
          `${Math.round(this.statFrames / this.statTime)} fps · ${(this.statMs / this.statFrames).toFixed(1)} ms · ` +
          `${info.calls} calls · ${(info.triangles / 1000).toFixed(1)}k tris\n` +
          `${this.preset.name.toUpperCase()} · cap ${cap} · scale ${this.adaptive.scale.toFixed(2)} · ${size.x}×${size.y}\n` +
          `${this.gpuName}`;
      }
      this.statFrames = this.statTime = this.statMs = 0;
    }
  }

  /** Cell coordinates for debugging / tests. */
  get playerCell(): [number, number] {
    return [Math.floor(this.player.x / CELL), Math.floor(this.player.z / CELL)];
  }
}

function createGlow(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,220,160,1)');
  g.addColorStop(0.3, 'rgba(255,140,50,0.5)');
  g.addColorStop(1, 'rgba(255,80,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

