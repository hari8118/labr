import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Game } from './game/Game';
import { Input } from './input/Input';
import { Ambience } from './audio/Ambience';
import { VoiceTest } from './audio/VoiceTest';
import { buildSettings } from './ui/SettingsPanel';
import { Hud } from './ui/Hud';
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
  const hud = new Hud();
  const cameraButton = $('btn-camera');
  cameraButton.textContent = settings.camera === 'fpp' ? 'FPP' : 'TPP';

  const showHud = (on: boolean) => $('hud').classList.toggle('hidden', !on);

  const game = new Game(
    $<HTMLCanvasElement>('game'),
    pickPreset(),
    input,
    ambience,
    {
      stats: $('stats'),
      minimap: $<HTMLCanvasElement>('minimap'),
      cameraButton,
      hud,
      toast,
      onDeath: (floor) => {
        input.enabled = false;
        input.reset();
        game.cancelInput();
        $('dead-info').textContent = `You reached floor ${floor}. Try this floor again with a new layout and the items you had when you entered it.`;
        $('dead').classList.remove('hidden');
      },
      setFade: (on) => $('fade').classList.toggle('on', on),
    },
    info.gpu,
  );
  $('stats').classList.toggle('hidden', !settings.showStats);
  $('device').textContent = `GPU: ${info.gpu} · RAM ~${info.memory} GB · ${info.cores} cores · ${
    Capacitor.isNativePlatform() ? 'Android app' : 'browser'
  }`;

  // ----- loading, then the title -----
  let ready = false;
  game
    .load((done, total) => ($('tap').textContent = `Loading… ${Math.round((done / total) * 100)}%`))
    .then(() => {
      ready = true;
      $('tap').textContent = 'Tap to enter';
    })
    .catch((e: unknown) => {
      $('tap').textContent = 'Could not load the game files. Check your connection and reopen.';
      console.error(e);
    });

  const enter = () => {
    if (!ready) return;
    $('title').classList.add('hidden');
    showHud(true);
    ambience.start(settings.volume);
    if (!Capacitor.isNativePlatform()) {
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => undefined);
      (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => undefined);
    }
    input.enabled = true;
    game.state = 'play';
    hud.showBanner(`FLOOR ${game.floorNo}`, 'Find 3 Rune Stones. When the bell tolls, stand on a blue sigil.', 4.5);
  };
  $('title').addEventListener('pointerup', enter);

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
  // Attack (§14.1): tap = attack, hold 0.6 s = heavy attack
  const attackBtn = $('btn-attack');
  tap(attackBtn, () => game.attackPress());
  for (const ev of ['pointerup', 'pointercancel']) attackBtn.addEventListener(ev, () => game.attackRelease());
  tap($('btn-use'), () => game.interact());

  // Throw (§14.1): hold to aim with the arc (drag to turn), release to throw, release on ✖ to cancel
  const throwBtn = $('btn-throw');
  const cancelZone = $('throw-cancel');
  let throwId: number | null = null;
  let tx = 0;
  let ty = 0;
  const overCancel = (e: PointerEvent) => {
    const r = cancelZone.getBoundingClientRect();
    return e.clientX >= r.left - 10 && e.clientX <= r.right + 10 && e.clientY >= r.top - 10 && e.clientY <= r.bottom + 10;
  };
  throwBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (throwId !== null) return;
    game.aimStart();
    if (!game.isAiming) return;
    throwId = e.pointerId;
    tx = e.clientX;
    ty = e.clientY;
    throwBtn.setPointerCapture(e.pointerId);
    cancelZone.classList.remove('hidden', 'hot');
  });
  throwBtn.addEventListener('pointermove', (e) => {
    if (e.pointerId !== throwId) return;
    input.addLook((e.clientX - tx) * 0.7, (e.clientY - ty) * 0.7);
    tx = e.clientX;
    ty = e.clientY;
    cancelZone.classList.toggle('hot', overCancel(e));
  });
  const endThrow = (e: PointerEvent, cancel: boolean) => {
    if (e.pointerId !== throwId) return;
    throwId = null;
    cancelZone.classList.add('hidden');
    if (cancel || overCancel(e)) game.aimCancel();
    else game.aimRelease();
  };
  throwBtn.addEventListener('pointerup', (e) => endThrow(e, false));
  throwBtn.addEventListener('pointercancel', (e) => endThrow(e, true));

  // tap the minimap for the full map; the game keeps running (§14.1)
  const minimapEl = $('minimap');
  minimapEl.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    e.preventDefault();
    minimapEl.classList.toggle('big');
  });

  // backpack slots: tap to use, hold to drop
  document.querySelectorAll<HTMLButtonElement>('#slots .slot').forEach((el) => {
    const slot = el.dataset.slot!;
    let hold = 0;
    let dropped = false;
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      dropped = false;
      if (slot === 'w') {
        toast('Your weapon. Walk over another to swap it.');
        return;
      }
      hold = window.setTimeout(() => {
        dropped = true;
        game.dropSlot(Number(slot));
      }, 500);
    });
    el.addEventListener('pointerup', (e) => {
      e.stopPropagation();
      clearTimeout(hold);
      if (slot !== 'w' && !dropped) game.useSlot(Number(slot));
    });
    el.addEventListener('pointercancel', () => clearTimeout(hold));
  });

  // ----- death -----
  $('btn-retry').onclick = () => {
    $('dead').classList.add('hidden');
    game.retry();
    input.enabled = true;
  };
  const toTitle = () => {
    showHud(false);
    input.enabled = false;
    input.reset();
    game.cancelInput();
    minimapEl.classList.remove('big');
    game.newGame();
    game.state = 'title';
    $('title').classList.remove('hidden');
  };
  $('btn-menu').onclick = () => {
    $('dead').classList.add('hidden');
    toTitle();
  };

  // ----- settings -----
  let before: Game['state'] = 'play';
  const leaveBtn = $('btn-leave');
  let leaveArmed = false;
  let leaveTimer = 0;
  const disarmLeave = () => {
    leaveArmed = false;
    leaveBtn.textContent = 'Leave';
    leaveBtn.classList.remove('danger');
  };
  const settingsOpen = () => !$('settings').classList.contains('hidden');
  const openSettings = () => {
    if (settingsOpen()) return;
    refreshSettings();
    disarmLeave();
    $('settings').classList.remove('hidden');
    input.enabled = false;
    input.reset();
    game.cancelInput();
    before = game.state;
    if (game.state === 'play') game.state = 'pause';
  };
  const closeSettings = () => {
    $('settings').classList.add('hidden');
    input.enabled = true;
    if (game.state === 'pause') game.state = before === 'play' ? 'play' : before;
  };
  tap($('btn-settings'), openSettings);
  $('btn-close').onclick = closeSettings;
  // Leave the run (two taps, so it can't happen by accident)
  leaveBtn.onclick = () => {
    if (!leaveArmed) {
      leaveArmed = true;
      leaveBtn.textContent = 'Tap again: end this run';
      leaveBtn.classList.add('danger');
      clearTimeout(leaveTimer);
      leaveTimer = window.setTimeout(disarmLeave, 3000);
      return;
    }
    disarmLeave();
    $('settings').classList.add('hidden');
    toTitle();
  };
  $('btn-newmaze').onclick = () => {
    game.retry();
    closeSettings();
    toast('The floor forms anew…');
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

  // going to the background pauses the game and its sound (§23 lifecycle)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      ambience.suspend();
      input.reset();
      game.cancelInput();
      if (game.state === 'play') openSettings();
    } else ambience.resume();
  });

  // Android Back button: close what is open, pause while playing, leave from the title
  if (Capacitor.isNativePlatform()) {
    void App.addListener('backButton', () => {
      if (!$('voice').classList.contains('hidden')) $('voice-close').click();
      else if (settingsOpen()) closeSettings();
      else if (minimapEl.classList.contains('big')) minimapEl.classList.remove('big');
      else if (game.state === 'play') openSettings();
      else if (!$('title').classList.contains('hidden')) void App.minimizeApp();
    });
  }

  // for automated tests
  (window as unknown as { __game: Game }).__game = game;
}

boot();
