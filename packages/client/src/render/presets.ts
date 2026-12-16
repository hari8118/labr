import type { PresetName } from '../settings';

/**
 * Quality presets (§20.2, widened in v0.4 for every kind of device, from cheap phones to gaming PCs).
 * `post`: the cinematic pass (bloom, film tone mapping, colour grade): off, lite (small bloom) or full.
 * `msaa`: multisample anti-aliasing samples for the post pipeline (cheap on mobile tile GPUs).
 */
export interface Preset {
  name: PresetName;
  pixelRatioCap: number;
  fps: 30 | 60;
  lights: number;
  material: 'lambert' | 'phong' | 'standard';
  normalMaps: boolean;
  viewDistance: number;
  textureSize: 256 | 512 | 1024;
  anisotropy: number;
  post: 'off' | 'lite' | 'full';
  msaa: 0 | 2 | 4;
  /** Floating dust and embers in the air. */
  motes: number;
}

export const PRESETS: Record<PresetName, Preset> = {
  low: {
    name: 'low',
    pixelRatioCap: 1,
    fps: 30,
    lights: 2,
    material: 'lambert',
    normalMaps: false,
    viewDistance: 18,
    textureSize: 256,
    anisotropy: 1,
    post: 'off',
    msaa: 0,
    motes: 0.35,
  },
  medium: {
    name: 'medium',
    pixelRatioCap: 1.25,
    fps: 60,
    lights: 4,
    material: 'phong',
    normalMaps: true,
    viewDistance: 24,
    textureSize: 512,
    anisotropy: 2,
    post: 'lite',
    msaa: 0,
    motes: 0.7,
  },
  high: {
    name: 'high',
    pixelRatioCap: 1.75,
    fps: 60,
    lights: 6,
    material: 'standard',
    normalMaps: true,
    viewDistance: 30,
    textureSize: 512,
    anisotropy: 4,
    post: 'full',
    msaa: 2,
    motes: 1,
  },
  ultra: {
    name: 'ultra',
    pixelRatioCap: 2,
    fps: 60,
    lights: 8,
    material: 'standard',
    normalMaps: true,
    viewDistance: 36,
    textureSize: 1024,
    anisotropy: 8,
    post: 'full',
    msaa: 4,
    motes: 1,
  },
};

/** Old or entry-level GPUs (and software renderers): start on Low. */
const WEAK_GPU =
  /Mali-(T\d|4\d\d|G31|G51|G52)|Adreno \(TM\) ([345]\d\d|6(0\d|1[0-2]))|PowerVR|SwiftShader|llvmpipe|softpipe|Mesa|Intel\(R\) HD Graphics [2-5]\d\d\b/i;
/** Recent flagship mobile GPUs: start on High. */
const STRONG_MOBILE = /Adreno \(TM\) (6[4-9]\d|[7-9]\d\d)|Mali-G(7[6-9]|[7-9]\d\d)|Mali-G(710|715|720|925)|Immortalis|Xclipse|Apple GPU|Apple M\d/i;
/** Discrete or recent desktop GPUs: Ultra. */
const DESKTOP_GPU = /NVIDIA|GeForce|RTX|GTX|Radeon (RX|Pro)|AMD Radeon|Apple M\d|Intel\(R\) (Arc|Iris Xe)/i;

export interface DeviceInfo {
  gpu: string;
  memory: number;
  cores: number;
  mobile: boolean;
}

export function deviceInfo(): DeviceInfo {
  let gpu = 'unknown';
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    /* ignore */
  }
  return {
    gpu,
    memory: navigator.deviceMemory ?? 4,
    cores: navigator.hardwareConcurrency ?? 4,
    mobile: /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent),
  };
}

/** First guess before any frame is measured; the game steps down later if it is too slow. */
export function guessPreset(info: DeviceInfo): PresetName {
  if (WEAK_GPU.test(info.gpu) || info.memory <= 3) return 'low';
  if (info.mobile) return STRONG_MOBILE.test(info.gpu) && info.memory >= 6 ? 'high' : 'medium';
  return DESKTOP_GPU.test(info.gpu) ? 'ultra' : 'high';
}

export const PRESET_ORDER: PresetName[] = ['low', 'medium', 'high', 'ultra'];
const ORDER = PRESET_ORDER;

export function lowerPreset(p: PresetName): PresetName | null {
  const i = ORDER.indexOf(p);
  return i > 0 ? ORDER[i - 1] : null;
}

export function raisePreset(p: PresetName): PresetName | null {
  const i = ORDER.indexOf(p);
  return i < ORDER.length - 1 ? ORDER[i + 1] : null;
}
