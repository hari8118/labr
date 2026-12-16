import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Game } from './game/Game';
import { Coop } from './game/Coop';
import { Input } from './input/Input';
import { Ambience } from './audio/Ambience';
import { VoiceTest } from './audio/VoiceTest';
import { buildSettings } from './ui/SettingsPanel';
import { Hud } from './ui/Hud';
import { deviceInfo, guessPreset } from './render/presets';
import { saveSettings, settings, type PresetName } from './settings';
import { DIFFICULTY, ITEMS, KITS, LORE, type Difficulty, type KitName } from '@ld/shared';
import type { RunStats } from './game/Meta';
import { KILL_SHARDS, MAX_RANK, rankLevel, raiseBlock, SKILL_ORDER, SKILLS, xpToNext, type SkillId } from '@ld/shared';
import { animateOverlay, bump, gsap, toastIn } from './ui/anim';
import { icon } from './ui/icons';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec) % 60).padStart(2, '0')}`;

/** Stat rows as a two-column grid (label, value). */
function statRows(el: HTMLElement, rows: [string, string | number][]): void {
  el.innerHTML = '';
  for (const [label, value] of rows) {
    const a = document.createElement('span');
    a.textContent = label;
    const b = document.createElement('b');
    b.textContent = String(value);
    el.append(a, b);
  }
}

const runRows = (s: RunStats, level = 0): [string, string | number][] => [
  ...(level ? ([['Hero level', level]] as [string, number][]) : []),
  ['Time in the labyrinth', fmtTime(s.seconds)],
  ['Monsters destroyed', s.kills],
  ['Shifts survived', s.shifts],
  ['Chests opened', s.chests],
  ['Traps set off', s.traps],
];

/**
 * UI scale for any Android screen (§20.6): about 1 on a typical phone held sideways (~860×400 CSS px),
 * down to 0.72 on small phones, up to 1.45 on tablets. Everything in the HUD is sized in units of --u.
 */
function uiScale(): number {
  const w = window.innerWidth;
  const h = window.innerHeight;
  return Math.max(0.72, Math.min(1.45, Math.min(h / 400, w / 820)));
}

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

  const toast = (msg: string) => {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    toastIn(t, 2.4);
  };

  const input = new Input($('touch'), $('joy-base'), $('joy-knob'));
  const ambience = new Ambience();
  const hud = new Hud();
  const applyScale = () => {
    const u = uiScale();
    document.documentElement.style.setProperty('--u', u.toFixed(3));
    // menus and panels grow a little on tablets, never shrink below their designed size
    document.documentElement.style.setProperty('--pu', Math.max(1, Math.min(1.3, u)).toFixed(3));
    input.setScale(u);
  };
  applyScale();
  document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon!)));
  window.addEventListener('resize', applyScale);
  screen.orientation?.addEventListener?.('change', applyScale);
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
      onDeath: (info) => showDeath(info),
      onRest: (next) => showRest(next),
      onVictory: (stats) => showVictory(stats),
      setFade: (on) => $('fade').classList.toggle('on', on),
      coopEvent: (e) => onCoopEvent(e),
    },
    info.gpu,
  );
  $('stats').classList.toggle('hidden', !settings.showStats);
  $('device').textContent = `GPU: ${info.gpu} · RAM ~${info.memory} GB · ${info.cores} cores · ${
    Capacitor.isNativePlatform() ? 'Android app' : 'browser'
  }`;

  // ----- loading, then the main menu -----
  let ready = false;
  game
    .load((done, total) => ($('tap').textContent = `Loading… ${Math.round((done / total) * 100)}%`))
    .then(() => {
      ready = true;
      game.attachCoop(coop);
      $('tap').classList.add('hidden');
      $('menu').classList.remove('hidden');
      refreshMenu();
    })
    .catch((e: unknown) => {
      $('tap').textContent = 'Could not load the game files. Check your connection and reopen.';
      console.error(e);
    });

  const panels = ['newrun', 'how', 'records', 'rest', 'victory', 'dead', 'coop'];
  const show = (id: string, on = true) => {
    const el = $(id);
    if (el.classList.contains('overlay')) animateOverlay(el, on);
    else el.classList.toggle('hidden', !on);
  };
  const isOpen = (id: string) => !$(id).classList.contains('hidden') && !$(id).dataset.closing;

  /** Main menu: Continue appears when a run is saved. */
  const refreshMenu = () => {
    const run = game.meta.run;
    const btn = $('m-continue');
    btn.classList.toggle('hidden', !run);
    if (run) btn.textContent = `Continue · Floor ${run.floor} · ${DIFFICULTY[run.difficulty].name}`;
  };

  const goFullscreen = () => {
    if (Capacitor.isNativePlatform()) return;
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => undefined);
    (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => undefined);
  };

  /** Into the labyrinth: from New run or Continue. */
  const play = (start: () => boolean | void) => {
    if (!ready) return;
    goFullscreen();
    ambience.start(settings.volume);
    if (start() === false) return;
    panels.forEach((id) => show(id, false));
    show('title', false);
    showHud(true);
    input.enabled = true;
    game.state = 'play';
    game.saveRun();
    hud.showBanner(
      `FLOOR ${game.floorNo}`,
      game.floorNo === 1 ? 'Find 3 Rune Stones. When the bell tolls, stand on a blue sigil.' : 'The walls remember you. Find the runes.',
      4.5,
    );
  };

  // ----- New run: difficulty and starting kit (§2, §17) -----
  let pickDiff: Difficulty = 'normal';
  let pickKit: KitName = 'wanderer';
  try {
    const last = JSON.parse(localStorage.getItem('ld.newrun') ?? '{}') as { d?: Difficulty; k?: KitName };
    if (last.d && DIFFICULTY[last.d]) pickDiff = last.d;
    if (last.k && KITS[last.k]) pickKit = last.k;
  } catch {
    /* ignore */
  }
  const diffText = (d: Difficulty) => {
    const def = DIFFICULTY[d];
    const crush = def.crush === 'death' ? 'a Shift kills you' : def.crush === 'downed' ? 'a Shift knocks you down' : `a Shift takes ${Math.round(def.crush * 100)}% health`;
    const tries = Number.isFinite(def.retries) ? (def.retries === 0 ? 'one life' : `${def.retries} retries`) : 'unlimited retries';
    const heal = Number.isFinite(def.restHeal) ? `rest heals ${def.restHeal}` : 'rest heals fully';
    return `Walls move every ${fmtTime(300 * def.shift)} on Floor 1 · ${crush} · skeletons hit ×${def.monsterDamage} · items ×${def.items} · ${tries} · ${heal}`;
  };
  const kitText = (k: KitName) =>
    'Torch + ' + KITS[k].items.map((i) => `${ITEMS[i.kind].name}${(i.count ?? 1) > 1 ? ` ×${i.count}` : ''}`).join(', ');
  const buildNewRun = () => {
    if (!game.meta.kitUnlocked(pickKit)) pickKit = 'wanderer';
    const dl = $('diff-list');
    dl.innerHTML = '';
    (Object.keys(DIFFICULTY) as Difficulty[]).forEach((d) => {
      const b = document.createElement('button');
      b.textContent = DIFFICULTY[d].name;
      b.classList.toggle('sel', d === pickDiff);
      b.onclick = () => {
        pickDiff = d;
        buildNewRun();
      };
      dl.appendChild(b);
    });
    $('diff-info').textContent = diffText(pickDiff);
    const kl = $('kit-list');
    kl.innerHTML = '';
    (Object.keys(KITS) as KitName[]).forEach((k) => {
      const b = document.createElement('button');
      const open = game.meta.kitUnlocked(k);
      b.innerHTML = `${KITS[k].name}<small></small>`;
      b.querySelector('small')!.textContent = open ? KITS[k].items.map((i) => ITEMS[i.kind].name).join(', ') : `🔒 ${KITS[k].unlockText}`;
      b.disabled = !open;
      b.classList.toggle('sel', k === pickKit);
      b.onclick = () => {
        pickKit = k;
        buildNewRun();
      };
      kl.appendChild(b);
    });
    $('kit-info').textContent = kitText(pickKit);
  };
  $('m-new').onclick = () => {
    if (!ready) return;
    if (game.meta.run) {
      const b = $('m-new');
      if (!b.classList.contains('danger')) {
        b.classList.add('danger');
        b.textContent = 'Tap again: the saved run is lost';
        window.setTimeout(() => {
          b.classList.remove('danger');
          b.textContent = 'New run';
        }, 3000);
        return;
      }
      b.classList.remove('danger');
      b.textContent = 'New run';
    }
    buildNewRun();
    show('newrun');
  };
  $('nr-back').onclick = () => show('newrun', false);
  $('nr-start').onclick = () => {
    try {
      localStorage.setItem('ld.newrun', JSON.stringify({ d: pickDiff, k: pickKit }));
    } catch {
      /* ignore */
    }
    game.meta.clearRun();
    game.endless = false;
    play(() => game.newGame(pickDiff, pickKit));
  };
  $('m-continue').onclick = () => play(() => {
    game.endless = (game.meta.run?.floor ?? 1) > 6;
    return game.continueRun();
  });

  // ----- How to play, Records -----
  $('m-how').onclick = () => show('how');
  $('how-close').onclick = () => show('how', false);
  $('m-records').onclick = () => {
    const r = game.meta.records;
    statRows($('records-body'), [
      ['Deepest floor', r.deepest || '-'],
      ['Floors cleared', r.floorsCleared],
      ['Runs', r.runs],
      ['Escapes (Floor 6 cleared)', r.wins],
      ['Skeletons destroyed', r.kills],
      ['Shifts survived', r.shiftsSurvived],
      ['Crushed by the walls', r.crushedByShift],
      ['Traps set off', r.trapsTriggered],
      ['Chests opened', r.chestsOpened],
      ['Warden stunned / destroyed', `${r.wardenStuns} / ${r.wardenKills}`],
      ['Fastest floor', r.fastestFloor ? fmtTime(r.fastestFloor) : '-'],
    ]);
    const lore = $('lore-body');
    lore.innerHTML = '';
    LORE.forEach((text, i) => {
      const p = document.createElement('p');
      p.className = 'small';
      p.textContent = r.lore.includes(i + 1) ? `Floor ${i + 1}: “${text}”` : `Floor ${i + 1}: not found yet`;
      lore.appendChild(p);
    });
    show('records');
  };
  $('records-close').onclick = () => show('records', false);
  $('m-settings').onclick = () => openSettings();

  // ----- Rest Chamber and Swap Shrine (§17) -----
  let restNext = 0;
  let shrineUsed = false;
  let shrinePick: number[] = [];
  const buildShrine = () => {
    const box = $('shrine-slots');
    box.innerHTML = '';
    game.inv.pack.forEach((s, i) => {
      if (!s || s.kind === 'rune') return;
      const b = document.createElement('button');
      b.innerHTML = `${icon(s.kind)} ${ITEMS[s.kind].name}${s.count > 1 ? ` ×${s.count}` : ''}`;
      b.classList.toggle('sel', shrinePick.includes(i));
      b.disabled = shrineUsed;
      b.onclick = () => {
        shrinePick = shrinePick.includes(i) ? shrinePick.filter((x) => x !== i) : [...shrinePick, i].slice(-2);
        buildShrine();
      };
      box.appendChild(b);
    });
    if (!box.children.length) box.innerHTML = '<p class="small">Your backpack is empty.</p>';
    ($('shrine-offer') as HTMLButtonElement).disabled = shrineUsed || shrinePick.length !== 2;
  };
  // ----- Hero skills (v0.4) -----
  let heroFrom: 'game' | 'rest' = 'game';
  let heroBefore: typeof game.state = 'play';
  const buildHero = (flash?: SkillId) => {
    const h = game.hero;
    $('hero-level').textContent = `Level ${h.level}`;
    ($('hero-xp-fill') as HTMLElement).style.transform = `scaleX(${Math.min(1, h.xp / xpToNext(h.level)).toFixed(3)})`;
    $('hero-points').innerHTML = h.points
      ? `<b>${h.points}</b> skill point${h.points > 1 ? 's' : ''} to spend`
      : `Next point in ${xpToNext(h.level) - Math.floor(h.xp)} XP, or ${KILL_SHARDS - (h.shards ?? 0)} kill shards`;
    $('hero-points').classList.toggle('has', h.points > 0);
    const box = $('skill-list');
    box.innerHTML = '';
    for (const id of SKILL_ORDER) {
      const d = SKILLS[id];
      const r = h.skills[id] ?? 0;
      const block = raiseBlock(h, id);
      const card = document.createElement('div');
      card.className = `skill${r ? ' learned' : ''}${r >= MAX_RANK ? ' max' : ''}`;
      const pips = Array.from({ length: MAX_RANK }, (_, i) => `<i class="${i < r ? 'on' : ''}"></i>`).join('');
      card.innerHTML =
        `<div class="sk-ico">${icon(d.icon)}</div>` +
        `<div class="sk-body"><div class="sk-top"><b>${d.name}</b><span class="pips">${pips}</span></div>` +
        `<p class="sk-text">${r ? d.rank(r) : d.text}</p>` +
        (r < MAX_RANK ? `<p class="sk-next">Rank ${r + 1}: ${d.rank(r + 1)}</p>` : '<p class="sk-next">Mastered</p>') +
        `</div>`;
      const plus = document.createElement('button');
      plus.className = 'sk-plus';
      plus.textContent = '+';
      plus.disabled = !!block;
      plus.title = block ?? `Raise ${d.name}`;
      if (block && block.startsWith('Needs')) {
        plus.textContent = `Lv ${rankLevel(r + 1)}`;
        plus.classList.add('lock');
      }
      plus.onclick = () => {
        if (game.raiseSkill(id)) buildHero(id);
      };
      card.appendChild(plus);
      box.appendChild(card);
      if (flash === id) {
        bump(card.querySelector('.pips')!, 1.35);
        gsap.fromTo(card, { backgroundColor: 'rgba(255, 211, 107, 0.35)' }, { backgroundColor: 'rgba(0, 0, 0, 0.25)', duration: 0.8, clearProps: 'backgroundColor' });
      }
    }
    show('hero-reset', heroFrom === 'rest' && Object.keys(h.skills).length > 0);
  };
  const openHero = (from: 'game' | 'rest') => {
    if (isOpen('hero')) return;
    if (from === 'game' && game.state !== 'play') return;
    heroFrom = from;
    buildHero();
    show('hero');
    if (from === 'game') {
      input.enabled = false;
      input.reset();
      game.cancelInput();
      heroBefore = game.state;
      game.state = 'pause';
    }
  };
  const closeHero = () => {
    show('hero', false);
    if (heroFrom === 'game' && game.state === 'pause') {
      game.state = heroBefore;
      input.enabled = true;
    }
    if (heroFrom === 'rest') refreshRestHero();
  };
  const refreshRestHero = () => {
    const n = game.hero.points;
    $('rest-hero').innerHTML = `${icon('star')} Hero skills · Level ${game.hero.level}${n ? ` · <b>${n} point${n > 1 ? 's' : ''}</b>` : ''}`;
    $('rest-hero').classList.toggle('primary', n > 0);
  };
  for (const id of ['level', 'hero-btn']) {
    $(id).addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      openHero('game');
    });
  }
  $('hero-close').onclick = closeHero;
  $('hero-reset').onclick = () => {
    const n = game.resetSkills();
    if (n) toast(`${n} skill point${n > 1 ? 's' : ''} returned`);
    buildHero();
  };
  $('rest-hero').onclick = () => openHero('rest');
  const showRest = (next: number) => {
    restNext = next;
    shrineUsed = false;
    shrinePick = [];
    input.enabled = false;
    input.reset();
    $('shrine-result').textContent = '';
    const heal = DIFFICULTY[game.difficulty].restHeal;
    const hp = Math.ceil(game.player.health);
    const after = Number.isFinite(heal) ? Math.min(game.player.maxHealth, hp + heal) : game.player.maxHealth;
    $('rest-info').textContent =
      `Floor ${next - 1} cleared in ${fmtTime(game.floorSeconds)}. The stone is still here. Health ${hp} → ${after}. ` +
      `Next: Floor ${next}${next > 6 ? ' (Endless)' : ''}. Your run is saved here.`;
    buildShrine();
    refreshRestHero();
    // co-op: the host leads everyone to the next floor
    const guest = game.isGuest;
    ($('rest-go') as HTMLButtonElement).disabled = guest;
    $('rest-go').textContent = guest ? 'Waiting for the host…' : game.isHost ? 'Lead the team down' : 'Go deeper';
    if (game.inCoop) $('rest-info').textContent = $('rest-info').textContent!.replace(' Your run is saved here.', '');
    show('rest');
  };
  $('shrine-offer').onclick = () => {
    const got = game.swapShrine(shrinePick);
    if (!got) return;
    shrineUsed = true;
    shrinePick = [];
    $('shrine-result').textContent = `The shrine gives you: ${ITEMS[got].name}`;
    buildShrine();
  };
  $('rest-go').onclick = () => {
    if (game.isGuest) return;
    show('rest', false);
    game.leaveRest(restNext);
    input.enabled = true;
  };

  // ----- victory (§3) -----
  const showVictory = (stats: RunStats) => {
    input.enabled = false;
    input.reset();
    statRows($('victory-stats'), runRows(stats, game.hero.level));
    show('victory');
  };
  $('v-endless').classList.toggle('hidden', false);
  $('v-menu').onclick = () => {
    show('victory', false);
    $('fade').classList.remove('on');
    toTitle();
  };
  $('v-endless').onclick = () => {
    show('victory', false);
    game.endless = true;
    showRest(7);
  };

  // ----- death: retries by difficulty (§2) -----
  const showDeath = (info: { floor: number; retries: number; stats: RunStats; difficulty: Difficulty }) => {
    input.enabled = false;
    input.reset();
    game.cancelInput();
    const over = info.retries === 0;
    $('dead-title').textContent = over ? 'The labyrinth keeps you' : 'You were lost in the labyrinth';
    $('dead-info').textContent = over
      ? `Your run ends on Floor ${info.floor} (${DIFFICULTY[info.difficulty].name}).`
      : `Try Floor ${info.floor} again with a new layout and the items you had when you entered it.` +
        (info.retries > 0 ? ` Retries left after this one: ${info.retries - 1}.` : '');
    statRows($('dead-stats'), over ? runRows(info.stats, game.hero.level) : []);
    const guest = game.isGuest;
    show('btn-retry', !over && !guest);
    show('dead-wait', !over && guest);
    $('btn-menu').textContent = game.inCoop ? 'Leave co-op' : 'Main menu';
    if (game.inCoop && !over) $('dead-title').textContent = 'The whole team has fallen';
    show('dead');
  };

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

  tap($('btn-crouch'), () => game.toggleCrouch());
  tap($('btn-dash'), () => game.dash());
  tap($('btn-jump'), () => game.jump());
  tap($('btn-stone'), () => game.stoneSkin());

  // backpack slots: tap to use, hold to drop (slots added by a Satchel are wired when they appear)
  const wireSlot = (el: HTMLButtonElement) => {
    let hold = 0;
    let dropped = false;
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      dropped = false;
      if (el.dataset.slot === 't') return;
      hold = window.setTimeout(() => {
        if (el.dataset.slot === 'w') {
          // co-op: hold the weapon slot next to a teammate to hand it over
          dropped = game.giveWeapon();
          return;
        }
        dropped = true;
        game.dropSlot(Number(el.dataset.slot));
      }, 500);
    });
    el.addEventListener('pointerup', (e) => {
      e.stopPropagation();
      clearTimeout(hold);
      if (el.dataset.slot === 'w') {
        if (!dropped) game.stowWeapon();
      }
      else if (el.dataset.slot === 't') game.toggleTorch();
      else if (!dropped) game.useSlot(Number(el.dataset.slot));
    });
    el.addEventListener('pointercancel', () => clearTimeout(hold));
  };
  document.querySelectorAll<HTMLButtonElement>('#slots .slot').forEach(wireSlot);
  hud.onNewSlot = wireSlot;

  // ----- death -----
  $('btn-retry').onclick = () => {
    if (!game.retry()) return;
    show('dead', false);
    input.enabled = true;
  };
  const toTitle = () => {
    if (coop.net.active) coop.leaveGame();
    coopHud(false);
    showHud(false);
    input.enabled = false;
    input.reset();
    game.cancelInput();
    minimapEl.classList.remove('big');
    panels.forEach((id) => show(id, false));
    // a fresh floor behind the menu; the saved run (if any) is left alone
    game.state = 'title';
    game.newGame();
    game.state = 'title';
    show('title');
    refreshMenu();
  };
  $('btn-menu').onclick = () => {
    if (!game.inCoop) game.abandonAfterDeath();
    toTitle();
  };

  // ----- co-op (v0.6, §12) -----
  const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  let lobbyDiff: Difficulty = pickDiff;
  const coopStatus = (text: string, bad = false) => {
    $('coop-status').textContent = text;
    $('coop-status').classList.toggle('bad', bad);
  };
  const chatLog = $('chat-log');
  const addChat = (from: string, text: string, kind: 'chat' | 'ping' | 'info' = 'chat') => {
    const d = document.createElement('div');
    d.className = kind;
    d.innerHTML = from ? `<b>${esc(from)}:</b> ${esc(text)}` : esc(text);
    chatLog.appendChild(d);
    while (chatLog.children.length > 6) chatLog.firstElementChild!.remove();
    window.setTimeout(() => d.classList.add('old'), 9000);
    window.setTimeout(() => d.remove(), 10000);
    if (from && from !== coop.name && $('chat-bar').classList.contains('hidden')) $('btn-chat').classList.add('unread');
    if (from && from !== coop.name) ambience.pickup();
  };
  const coop = new Coop({
    roster: (list) => {
      const ul = $('coop-players');
      ul.innerHTML = '';
      for (const r of list) {
        const li = document.createElement('li');
        li.innerHTML = `${esc(r.name)}<small>${[r.host ? 'host' : '', r.you ? 'you' : ''].filter(Boolean).join(' · ')}</small>`;
        ul.appendChild(li);
      }
      const host = coop.role === 'host';
      show('coop-go', host);
      ($('coop-go') as HTMLButtonElement).disabled = list.length < 2;
      $('coop-go').textContent = list.length < 2 ? 'Waiting for players…' : `Start with ${list.length} players`;
      if (!host) coopStatus('Connected. Waiting for the host to start…');
    },
    chat: (from, text, kind) => addChat(from, text, kind),
    closed: (why) => {
      toast(why);
      if (isOpen('coop')) {
        coopStatus(why, true);
        lobbyMode(false);
      } else if (game.state !== 'title') toTitle();
    },
    voice: (on, talking) => {
      $('btn-mic').classList.toggle('on', on);
      talkers = talking;
    },
  });
  let talkers: string[] = [];
  const lobbyMode = (inRoom: boolean) => {
    show('coop-start-box', !inRoom);
    show('coop-room', inRoom);
    if (!inRoom) show('coop-go', false);
  };
  const buildLobbyDiff = () => {
    const box = $('coop-diff');
    box.innerHTML = '';
    (Object.keys(DIFFICULTY) as Difficulty[]).forEach((d) => {
      const b = document.createElement('button');
      b.textContent = DIFFICULTY[d].name;
      b.classList.toggle('sel', d === lobbyDiff);
      b.onclick = () => {
        lobbyDiff = d;
        buildLobbyDiff();
      };
      box.appendChild(b);
    });
  };
  const nameInput = $<HTMLInputElement>('coop-name');
  const myName = () => {
    const n = nameInput.value.trim().slice(0, 16) || 'Hero';
    try {
      localStorage.setItem('ld.name', n);
    } catch {
      /* ignore */
    }
    return n;
  };
  $('m-coop').onclick = () => {
    if (!ready) return;
    try {
      nameInput.value = localStorage.getItem('ld.name') ?? `Hero${Math.floor(Math.random() * 90 + 10)}`;
    } catch {
      nameInput.value = 'Hero';
    }
    lobbyMode(coop.net.active);
    coopStatus('');
    buildLobbyDiff();
    show('coop');
  };
  $('coop-host').onclick = async () => {
    coopStatus('Opening a room…');
    try {
      const code = await coop.host(myName());
      $('coop-code-show').textContent = code;
      $('coop-room-hint').textContent = 'Tell your friends this code. They tap Co-op, then Join.';
      show('coop-host-only', true);
      lobbyMode(true);
      coopStatus('Waiting for players to join…');
    } catch (e) {
      coopStatus((e as Error).message, true);
    }
  };
  $('coop-join').onclick = async () => {
    const code = $<HTMLInputElement>('coop-code').value.trim().toUpperCase();
    if (code.length !== 5) {
      coopStatus('Room codes have 5 letters', true);
      return;
    }
    coopStatus('Joining…');
    try {
      await coop.join(code, myName());
      $('coop-code-show').textContent = code;
      $('coop-room-hint').textContent = 'The host picks the difficulty and starts the game.';
      show('coop-host-only', false);
      lobbyMode(true);
      coopStatus('Connected. Waiting for the host to start…');
    } catch (e) {
      coopStatus((e as Error).message, true);
    }
  };
  $('coop-back').onclick = () => {
    if (coop.net.active) coop.leaveGame();
    show('coop', false);
  };
  $('coop-go').onclick = () => {
    if (coop.role !== 'host') return;
    goFullscreen();
    ambience.start(settings.volume);
    coop.start(lobbyDiff, pickKit);
  };
  const coopHud = (on: boolean) => {
    document.querySelectorAll<HTMLElement>('.coop-only').forEach((el) => el.classList.toggle('hidden', !on));
    show('team', on);
    show('chat-log', on);
    if (!on) show('chat-bar', false);
  };
  const onCoopEvent = (e: 'start' | 'floor' | 'wipe' | 'end') => {
    switch (e) {
      case 'start':
        goFullscreen();
        ambience.start(settings.volume);
        panels.forEach((id) => show(id, false));
        show('title', false);
        showHud(true);
        coopHud(true);
        input.enabled = true;
        hud.showBanner('FLOOR 1 · CO-OP', 'Find 3 Rune Stones together. When the bell tolls, stand on a blue sigil.', 4.5);
        addChat('', `${coop.count} players in the labyrinth. Tap 💬 to talk, 🎤 for voice.`, 'info');
        break;
      case 'floor':
        show('rest', false);
        show('dead', false);
        $('fade').classList.remove('on');
        input.enabled = true;
        break;
      case 'wipe':
        addChat('', 'The whole team has fallen.', 'info');
        break;
      case 'end':
        toTitle();
        break;
    }
  };
  // the team list: names, health, who is down or talking
  window.setInterval(() => {
    const giveTo = game.giveTarget;
    $('give-hint').classList.toggle('show', !!giveTo);
    if (giveTo) $('give-hint').textContent = `Hold an item to give it to ${giveTo.name}${giveTo.down ? ' (a Medkit gets them up)' : ''}`;
    if (!game.inCoop) return;
    const box = $('team');
    const rows: string[] = [];
    for (const m of coop.mates.values()) {
      const cls = m.dead ? 'dead' : m.down ? 'down' : '';
      const talk = talkers.includes(m.name) ? ' talk' : '';
      const pct = m.dead ? 0 : Math.max(0, Math.min(100, (m.hp / Math.max(1, m.max)) * 100));
      rows.push(`<div class="mate ${cls}${talk}"><span>${esc(m.name)}${m.down && !m.dead ? ' ✚' : ''}</span><div class="hpb"><i style="width:${pct}%"></i></div></div>`);
    }
    box.innerHTML = rows.join('');
  }, 250);
  tap($('btn-chat'), () => {
    const bar = $('chat-bar');
    const open = bar.classList.contains('hidden');
    show('chat-bar', open);
    $('btn-chat').classList.remove('unread');
    input.reset();
    if (open) window.setTimeout(() => $('chat-input').focus(), 50);
  });
  $('chat-bar').addEventListener('pointerdown', (e) => e.stopPropagation());
  $('chat-chips').querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      coop.say(b.textContent ?? '', 'ping');
      show('chat-bar', false);
    };
  });
  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = $<HTMLInputElement>('chat-input');
    coop.say(inp.value);
    inp.value = '';
    inp.blur();
    show('chat-bar', false);
  });
  tap($('btn-mic'), () => {
    coop.toggleVoice().catch(() => toast('The microphone is blocked. Allow it in your phone settings to use voice chat.'));
  });

  // ----- settings -----
  let before: Game['state'] = 'play';
  const leaveBtn = $('btn-leave');
  let leaveArmed = false;
  let leaveTimer = 0;
  const disarmLeave = () => {
    leaveArmed = false;
    leaveBtn.textContent = 'Leave run';
    leaveBtn.classList.remove('danger');
  };
  const settingsOpen = () => !$('settings').classList.contains('hidden');
  const openSettings = () => {
    if (settingsOpen()) return;
    refreshSettings();
    disarmLeave();
    const inRun = game.state !== 'title';
    show('btn-leave', inRun);
    show('btn-newmaze', inRun && game.retries !== 0 && !game.isGuest);
    $('btn-close').textContent = inRun ? 'Resume' : 'Close';
    $('settings').classList.remove('hidden');
    input.enabled = false;
    input.reset();
    game.cancelInput();
    before = game.state;
    if (game.state === 'play') game.state = 'pause';
  };
  const closeSettings = () => {
    $('settings').classList.add('hidden');
    if (game.state === 'title') return;
    input.enabled = true;
    if (game.state === 'pause') game.state = before === 'play' ? 'play' : before;
  };
  tap($('btn-settings'), openSettings);
  $('btn-close').onclick = closeSettings;
  // Leave the run (two taps, so it can't happen by accident)
  leaveBtn.onclick = () => {
    if (!leaveArmed) {
      leaveArmed = true;
      leaveBtn.textContent = game.inCoop ? 'Tap again: leave the co-op game' : 'Tap again: leave (saved at floor start)';
      leaveBtn.classList.add('danger');
      clearTimeout(leaveTimer);
      leaveTimer = window.setTimeout(disarmLeave, 3000);
      return;
    }
    disarmLeave();
    $('settings').classList.add('hidden');
    toTitle();
  };
  // Restart floor: costs a retry on Hard (§2); not offered on Hardcore
  $('btn-newmaze').onclick = () => {
    if (!game.retry()) return;
    closeSettings();
    toast(game.retries > 0 ? `The floor forms anew… (${game.retries} retries left)` : 'The floor forms anew…');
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

  // Android Back button: close what is open, pause while playing, leave from the title.
  // Returns 'exit' when the app should go to the background.
  const onBack = (): 'done' | 'exit' => {
    if (!$('voice').classList.contains('hidden')) $('voice-close').click();
    else if (settingsOpen()) closeSettings();
    else if (isOpen('how')) show('how', false);
    else if (isOpen('records')) show('records', false);
    else if (isOpen('newrun')) show('newrun', false);
    else if (isOpen('rest') || isOpen('victory') || isOpen('dead')) return 'done';
    else if (minimapEl.classList.contains('big')) minimapEl.classList.remove('big');
    else if (game.state === 'play') openSettings();
    else if (!$('title').classList.contains('hidden')) return 'exit';
    return 'done';
  };
  if (Capacitor.isNativePlatform()) {
    void App.addListener('backButton', () => {
      if (onBack() === 'exit') void App.minimizeApp();
    });
  }
  // the light Android wrapper (no Capacitor) calls this from its own Back handler
  (window as unknown as { __ldBack: () => string }).__ldBack = onBack;

  // for automated tests
  (window as unknown as { __game: Game }).__game = game;
}

boot();
