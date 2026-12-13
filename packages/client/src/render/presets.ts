import type { PresetName } from '../settings';

/** Quality presets from GAME_DESIGN.md §20.2. */
export interface Preset {
  name: PresetName;
  pixelRatioCap: number;
  fps: 30 | 60;
  lights: number;
  material: 'lambert' | 'phong' | 'standard';
  normalMaps: boolean;
  viewDistance: number;
  textureSize: 256 | 512;
  antialias: boolean;
  anisotropy: number;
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
    antialias: false,
    anisotropy: 1,
  },
  medium: {
    name: 'medium',
    pixelRatioCap: 1.5,
    fps: 60,
    lights: 4,
    material: 'phong',
    normalMaps: true,
    viewDistance: 24,
    textureSize: 512,
    antialias: false,
    anisotropy: 2,
  },
  high: {
    name: 'high',
    pixelRatioCap: 2,
    fps: 60,
    lights: 6,
    material: 'standard',
    normalMaps: true,
    viewDistance: 30,
    textureSize: 512,
    antialias: true,
    anisotropy: 4,
  },
};

const WEAK_GPU =
  /Mali-(T\d|4\d\d|G31|G51|G52)|Adreno \(TM\) ([345]\d\d|6(0\d|1[0-2]))|PowerVR|SwiftShader|llvmpipe|softpipe|Mesa/i;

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
  if (info.mobile) return 'medium';
  return 'high';
}

export function lowerPreset(p: PresetName): PresetName | null {
  return p === 'high' ? 'medium' : p === 'medium' ? 'low' : null;
}
