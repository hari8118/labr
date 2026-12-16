import * as THREE from 'three';
import { BloomEffect, ClearPass, Effect, EffectComposer, EffectPass, RenderPass } from 'postprocessing';
import type { Preset } from './presets';

/**
 * Cinematic finish (§20.3, v0.4): one merged full-screen pass after the scene.
 * - Bloom: flames, sigils, eyes, lava and energy glow and bleed light (mipmap blur, at reduced resolution).
 * - Film tone mapping (ACES) done here in HDR, so bright things roll off softly instead of clipping.
 * - Per-world colour grade, vignette, film grain, low-health desaturation and a hurt pulse.
 * Everything is in one shader (EffectPass merges effects) so the cost is one pass plus the bloom chain.
 * Low quality skips all of this and renders straight to the screen.
 */

const GRADE_FRAG = /* glsl */ `
uniform float exposure;
uniform vec3 tint;
uniform vec3 shadowTint;
uniform float saturation;
uniform float contrast;
uniform float vignette;
uniform float grain;
uniform float seed;
uniform float lowHp;
uniform float hurt;
uniform vec3 flash;

vec3 rrtOdtFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 acesFilm(vec3 c) {
  const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  c *= 1.0 / 0.6;
  c = outM * rrtOdtFit(inM * c);
  return clamp(c, 0.0, 1.0);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = acesFilm(inputColor.rgb * exposure);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // split toning: shadows lean to the world's shadow colour, highlights to its light colour
  c *= mix(shadowTint, tint, smoothstep(0.0, 0.45, l));
  // saturation (drains as health drops)
  float sat = saturation * (1.0 - 0.75 * lowHp);
  c = mix(vec3(l), c, sat);
  // gentle S-curve around mid grey
  c = clamp((c - 0.12) * contrast + 0.12, 0.0, 1.0);
  // vignette, tighter when hurt or low on health
  vec2 d = uv - 0.5;
  d.x *= 1.25;
  float r = length(d);
  float v = 1.0 - smoothstep(0.38, 0.95, r) * (vignette + 0.35 * lowHp);
  c *= v;
  // hurt: dark red closes in from the edges
  float edge = smoothstep(0.18, 0.8, r);
  c = mix(c, vec3(0.35, 0.0, 0.0) * (0.6 + 0.4 * l), clamp(edge * (hurt + 0.45 * lowHp), 0.0, 0.85));
  // full-screen flash (jumpscare, level up)
  c += flash;
  // film grain, stronger in the dark where it hides banding
  // (multiplicative, so pure black stays black and the dark does not fizz)
  float n = fract(sin(dot(uv * 431.7 + seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  c *= 1.0 + n * grain;
  outputColor = vec4(max(c, 0.0), inputColor.a);
}
`;

class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', GRADE_FRAG, {
      uniforms: new Map<string, THREE.Uniform>([
        ['exposure', new THREE.Uniform(1)],
        ['tint', new THREE.Uniform(new THREE.Vector3(1, 1, 1))],
        ['shadowTint', new THREE.Uniform(new THREE.Vector3(1, 1, 1))],
        ['saturation', new THREE.Uniform(1)],
        ['contrast', new THREE.Uniform(1.05)],
        ['vignette', new THREE.Uniform(0.42)],
        ['grain', new THREE.Uniform(0.035)],
        ['seed', new THREE.Uniform(0)],
        ['lowHp', new THREE.Uniform(0)],
        ['hurt', new THREE.Uniform(0)],
        ['flash', new THREE.Uniform(new THREE.Vector3())],
      ]),
    });
  }
  u<T>(name: string): THREE.Uniform<T> {
    return this.uniforms.get(name) as THREE.Uniform<T>;
  }
}

/** Colour grade per world: light colour, shadow colour, saturation, contrast, bloom strength. */
export const WORLD_GRADE: Record<string, { tint: number; shadow: number; sat: number; contrast: number; bloom: number }> = {
  catacombs: { tint: 0xfff1e0, shadow: 0xc8d4ff, sat: 0.92, contrast: 1.04, bloom: 0.5 },
  ossuary: { tint: 0xffe8c8, shadow: 0xd8c8b8, sat: 0.85, contrast: 1.05, bloom: 0.5 },
  hedge: { tint: 0xfff4d8, shadow: 0xb8ffc8, sat: 1.0, contrast: 1.03, bloom: 0.45 },
  energy: { tint: 0xe8f4ff, shadow: 0xd8b8ff, sat: 1.1, contrast: 1.05, bloom: 0.75 },
  frost: { tint: 0xf0f8ff, shadow: 0xb0d0ff, sat: 0.88, contrast: 1.03, bloom: 0.55 },
  magma: { tint: 0xffe6cc, shadow: 0xffb8a0, sat: 1.05, contrast: 1.05, bloom: 0.7 },
};

const col = (hex: number, v: THREE.Vector3) => {
  const c = new THREE.Color(hex);
  return v.set(c.r, c.g, c.b);
};

export class PostFX {
  readonly composer: EffectComposer;
  private scenePass: RenderPass;
  private clearDepth: ClearPass;
  private vmPass: RenderPass;
  private bloom: BloomEffect;
  private grade = new GradeEffect();
  private effectPass: EffectPass;
  private bloomBase = 0.9;
  private flashLevel = 0;
  private flashColor = new THREE.Color();
  enabled = false;

  constructor(
    private renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    vmScene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const halfFloat = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    this.composer = new EffectComposer(renderer, {
      frameBufferType: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      multisampling: 0,
    });
    this.scenePass = new RenderPass(scene, camera);
    this.clearDepth = new ClearPass(false, true, false);
    this.vmPass = new RenderPass(vmScene, camera);
    this.vmPass.clear = false;
    this.vmPass.ignoreBackground = true;
    this.bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 0.92,
      luminanceSmoothing: 0.2,
      intensity: 0.55,
      radius: 0.6,
      levels: 5,
      resolutionScale: 0.5,
    });
    this.effectPass = new EffectPass(camera, this.bloom, this.grade);
    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.clearDepth);
    this.composer.addPass(this.vmPass);
    this.composer.addPass(this.effectPass);
  }

  /** Turn the pipeline on or off and size it for a quality preset. */
  setPreset(p: Preset): void {
    this.enabled = p.post !== 'off';
    if (!this.enabled) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      return;
    }
    // tone mapping happens in the grade shader, in HDR
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.composer.multisampling = p.msaa;
    this.bloom.mipmapBlurPass.levels = p.post === 'full' ? 6 : 4;
    this.bloom.resolution.scale = p.post === 'full' ? 0.6 : 0.4;
    this.grade.u<number>('grain').value = p.post === 'full' ? 0.09 : 0.07;
  }

  setWorld(id: string): void {
    const g = WORLD_GRADE[id] ?? WORLD_GRADE.catacombs;
    col(g.tint, this.grade.u<THREE.Vector3>('tint').value);
    col(g.shadow, this.grade.u<THREE.Vector3>('shadowTint').value);
    this.grade.u<number>('saturation').value = g.sat;
    this.grade.u<number>('contrast').value = g.contrast;
    this.bloomBase = g.bloom;
    this.bloom.intensity = g.bloom;
  }

  setExposure(v: number): void {
    this.grade.u<number>('exposure').value = v;
    this.renderer.toneMappingExposure = v;
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h, false);
  }

  /** A short colour flash added on top of the image. */
  flash(color: number, strength: number): void {
    this.flashColor.set(color);
    this.flashLevel = Math.max(this.flashLevel, strength);
  }

  /** Per-frame state: health fraction, hurt pulse (0–1), extra bloom (0–1). */
  update(dt: number, hpFrac: number, hurt: number, glow = 0): void {
    this.grade.u<number>('seed').value = (this.grade.u<number>('seed').value + 17.13) % 1000;
    const low = hpFrac < 0.35 ? (0.35 - hpFrac) / 0.35 : 0;
    const u = this.grade.u<number>('lowHp');
    u.value += (low - u.value) * Math.min(1, dt * 3);
    this.grade.u<number>('hurt').value = Math.min(0.9, hurt);
    this.flashLevel = Math.max(0, this.flashLevel - dt * 3.5);
    this.grade.u<THREE.Vector3>('flash').value.set(this.flashColor.r, this.flashColor.g, this.flashColor.b).multiplyScalar(this.flashLevel);
    this.bloom.intensity = this.bloomBase * (1 + glow);
  }

  render(dt: number, viewModel: boolean): void {
    this.clearDepth.enabled = this.vmPass.enabled = viewModel;
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
