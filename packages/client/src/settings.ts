export type PresetName = 'low' | 'medium' | 'high' | 'ultra';
export type QualityChoice = 'auto' | PresetName;

export interface Settings {
  quality: QualityChoice;
  /** What "auto" settled on for this device (saved after the first runs). */
  autoQuality?: PresetName;
  /** Auto quality stepped down on this device once: never step up past this again. */
  autoCeiling?: PresetName;
  fpsCap: 0 | 30 | 60; // 0 = preset default
  fov: number;
  sensitivity: number;
  invertY: boolean;
  headBob: boolean;
  camera: 'fpp' | 'tpp';
  showStats: boolean;
  brightness: number;
  volume: number;
  mazeSize: 'floor1' | 'stress';
}

const KEY = 'ld.settings.v1';

const DEFAULTS: Settings = {
  quality: 'auto',
  fpsCap: 0,
  fov: 75,
  sensitivity: 1,
  invertY: false,
  headBob: true,
  camera: 'fpp',
  showStats: false,
  brightness: 1,
  volume: 0.8,
  mazeSize: 'floor1',
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* ignore broken storage */
  }
  return { ...DEFAULTS };
}

export const settings: Settings = load();

export function saveSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage full or unavailable */
  }
}
