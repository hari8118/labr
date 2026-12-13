import { Capacitor } from '@capacitor/core';
import { Game } from './game/Game';
import { Input } from './input/Input';
import { Ambience } from './audio/Ambience';
import { VoiceTest } from './audio/VoiceTest';
import { buildSettings } from './ui/SettingsPanel';
import { deviceInfo, guessPreset } from './render/presets';
import { saveSettings, settings, type PresetName } from './settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

function boot(): void {
  $('version').textContent = `v${__VERSION__} · build ${__BUILD__}`;
  if (!hasWebGL2()) {
    $('unsupported').classList.remove('hidden');
    $('title').classList.add('hidden');
    return;
  }

  const info = deviceInfo();
  const pickPreset = (): PresetName =>
    settings.quality === 'auto' ? (settings.autoQuality ?? guessPreset(info)) : settings.quality;

  let toastTimer = 0;
  const toast = (msg: string) => {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => t.classList.remove('show'), 2600);
  };

  const input = new Input($('touch'), $('joy-base'), $('joy-knob'));
  const ambience = new Ambience();
  const cameraButton = $('btn-camera');
  cameraButton.textContent = settings.camera === 'fpp' ? 'FPP' : 'TPP';

  const game = new Game(
    $<HTMLCanvasElement>('game'),
    pickPreset(),
    input,
    ambience,
    {
      stats: $('stats'),
      stamina: $('stamina-fill'),
      minimap: $<HTMLCanvasElement>('minimap'),
      cameraButton,
      toast,
    },
    info.gpu,
  );
  $('stats').classList.toggle('hidden', !settings.showStats);
  $('device').textContent = `GPU: ${info.gpu} · RAM ~${info.memory} GB · ${info.cores} cores · ${
    Capacitor.isNativePlatform() ? 'Android app' : 'browser'
  }`;

  // ----- title -----
  const enter = () => {
    $('title').classList.add('hidden');
    $('hud').classList.remove('hidden');
    ambience.start(settings.volume);
    if (!Capacitor.isNativePlatform()) {
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => undefined);
      (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => undefined);
    }
    input.enabled = true;
    game.playing = true;
  };
  $('title').addEventListener('pointerup', enter, { once: true });

  // ----- HUD buttons -----
  const tap = (el: HTMLElement, fn: () => void) =>
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      fn();
    });
  tap(cameraButton, () => game.toggleCamera());
  let camHold = 0;
  cameraButton.addEventListener('pointerdown', () => {
    camHold = window.setTimeout(() => {
      game.rig.swapShoulder();
      toast('Shoulder swapped');
    }, 550);
  });
  cameraButton.addEventListener('pointerup', () => clearTimeout(camHold));
  const sprintBtn = $('btn-sprint');
  tap(sprintBtn, () => {
    input.sprintToggle = !input.sprintToggle;
    sprintBtn.classList.toggle('on', input.sprintToggle);
  });

  // ----- settings -----
  const openSettings = () => {
    refreshSettings();
    $('settings').classList.remove('hidden');
    input.enabled = false;
    input.reset();
    game.playing = false;
  };
  const closeSettings = () => {
    $('settings').classList.add('hidden');
    input.enabled = true;
    game.playing = true;
  };
  tap($('btn-settings'), openSettings);
  $('btn-close').onclick = closeSettings;
  $('btn-newmaze').onclick = () => {
    game.newMaze();
    closeSettings();
    toast('A new labyrinth forms…');
  };
  const refreshSettings = buildSettings($('settings-body'), (key) => {
    switch (key) {
      case 'quality':
        if (settings.quality === 'auto') settings.autoQuality = undefined;
        saveSettings();
        game.applyPreset(pickPreset());
        toast(`Graphics: ${game.preset.name.toUpperCase()}`);
        break;
      case 'brightness':
        game.setBrightness(settings.brightness);
        break;
      case 'fov':
        game.rig.fppFov = settings.fov;
        break;
      case 'headBob':
        game.rig.headBob = settings.headBob;
        break;
      case 'volume':
        ambience.setVolume(settings.volume);
        break;
      case 'showStats':
        $('stats').classList.toggle('hidden', !settings.showStats);
        break;
    }
  });

  // ----- voice test -----
  const log = $('voice-log');
  const voice = new VoiceTest((line, ok) => {
    const li = document.createElement('li');
    li.textContent = line;
    if (ok !== undefined) li.className = ok ? 'ok' : 'bad';
    log.appendChild(li);
  }, $('voice-meter'));
  $('btn-voice').onclick = () => {
    log.innerHTML = '';
    $('voice').classList.remove('hidden');
    void voice.start();
  };
  $<HTMLInputElement>('voice-monitor').onchange = (e) => voice.setMonitor((e.target as HTMLInputElement).checked);
  $('voice-close').onclick = () => {
    voice.stop();
    $<HTMLInputElement>('voice-monitor').checked = false;
    $('voice').classList.add('hidden');
  };

  // pause audio in the background (§23 lifecycle)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      ambience.suspend();
      input.reset();
    } else ambience.resume();
  });

  // for automated tests
  (window as unknown as { __game: Game }).__game = game;
}

boot();
