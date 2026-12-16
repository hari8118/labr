import { bannerIn, bannerOut, bump, Floaters, gsap } from './anim';
import { ITEM_CHARGE, ITEMS, TORCH_BURN, VEST, WEAPONS, type WeaponKind } from '@ld/shared';
import { icon } from './icons';
import type { Inventory } from '../game/Inventory';

const $ = (id: string) => document.getElementById(id)!;

/** The in-game HUD (§14.2). Writes to the DOM only when a value changes. */
export class Hud {
  private last = new Map<string, string>();
  private hpFill = $('hp-fill');
  private hpLag = $('hp-lag');
  private hp = $('hp');
  private hpText = $('hp-text');
  private stFill = $('stamina-fill');
  private st = $('stamina');
  private stLabel = $('stamina-label');
  private torchFill = $('torch-fill');
  private shift = $('shift');
  private shiftBig = $('shift-big');
  private objective = $('objective');
  private use = $('btn-use');
  private attack = $('btn-attack');
  private sprint = $('btn-sprint');
  private vignette = $('vignette');
  private hurt = $('hurt');
  private banner = $('banner');
  private get slots(): HTMLButtonElement[] {
    return [...document.querySelectorAll<HTMLButtonElement>('#slots .slot:not(.offhand)')];
  }
  private offhand = document.querySelector<HTMLButtonElement>('#slots .slot.offhand')!;
  private armorBar = $('armorbar');
  private armorFill = $('armor-fill');
  private bossBar = $('boss');
  private bossFill = $('boss-fill');
  private nv = $('nv');
  private crouchBtn = $('btn-crouch');
  private tipEl = $('tip');
  private tipTimer = 0;
  private pips = [...document.querySelectorAll<HTMLElement>('#slots .slot.weapon .pips i')];
  private dmgDir = $('dmg-dir');
  private guideEl = $('guide');
  private throwBtn = $('btn-throw');
  private hurtLevel = 0;
  /** True while the cinematic shader draws the vignette and hurt glow (the page overlays stay off). */
  shaderFx = false;
  get hurtValue(): number {
    return this.hurtLevel;
  }
  private dmgLevel = 0;
  private bannerTimer = 0;

  private set(key: string, value: string, apply: () => void): void {
    if (this.last.get(key) === value) return;
    this.last.set(key, value);
    apply();
  }

  vitals(health: number, maxHealth: number, stamina: number, tired: boolean, exhausted: boolean, torch: number): void {
    const hp = Math.max(0, Math.ceil(health));
    this.set('hp', `${hp}`, () => {
      const f = Math.min(1, hp / maxHealth).toFixed(3);
      this.hpFill.style.transform = `scaleX(${f})`;
      this.hpLag.style.transform = `scaleX(${f})`;
      this.hpText.textContent = `${hp}`;
      this.hp.classList.toggle('low', hp <= 30);
    });
    const st = Math.round(stamina);
    this.set('st', `${st}|${tired}|${exhausted}`, () => {
      this.stFill.style.transform = `scaleX(${Math.min(1, st / 100).toFixed(3)})`;
      this.st.classList.toggle('tired', tired && !exhausted);
      this.st.classList.toggle('exhausted', exhausted);
      this.stLabel.textContent = exhausted ? 'EXHAUSTED' : tired ? 'TIRED' : '';
      this.sprint.classList.toggle('locked', exhausted);
    });
    // torch fuel (dimmed while the torch is put away: torch < 0)
    const tf = Math.round((Math.abs(torch) / TORCH_BURN) * 100);
    this.set('torch', `${tf}|${torch < 0}`, () => {
      this.torchFill.style.transform = `scaleX(${torch < 0 ? 1 : Math.min(1, tf / 100).toFixed(3)})`;
      this.torchFill.parentElement!.classList.toggle('away', torch < 0);
    });
    // tired / near-death darkens the edges of the screen
    const v = Math.max(exhausted ? 0.75 : tired ? 0.4 : 0, hp <= 30 ? 0.55 : 0);
    const vv = this.shaderFx ? 0 : v;
    this.set('vig', vv.toFixed(2), () => (this.vignette.style.opacity = vv.toFixed(2)));
  }

  /** Shift timer: calm, warning (bell rang), or moving. */
  shiftTimer(seconds: number, phase: 'calm' | 'warn' | 'moving', urgent: boolean): void {
    const s = Math.max(0, Math.ceil(seconds));
    const text = phase === 'moving' ? '⟳ SHIFTING' : `⟳ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    this.set('shift', text + phase, () => {
      this.shift.textContent = text;
      this.shift.className = phase === 'calm' ? '' : phase;
    });
    const big = phase === 'warn' ? `${s}` : '';
    this.set('big', big + urgent, () => {
      this.shiftBig.classList.toggle('hidden', !big);
      this.shiftBig.classList.toggle('urgent', urgent);
      this.shiftBig.innerHTML = big ? `<b>${big}</b><span>Walls move · stand on a blue sigil</span>` : '';
    });
  }

  setObjective(text: string): void {
    this.set('obj', text, () => (this.objective.textContent = text));
  }

  /** Leather Vest points (hidden with no vest). */
  armor(points: number): void {
    const a = Math.round((points / VEST.points) * 100);
    this.set('armor', `${a}`, () => {
      this.armorBar.classList.toggle('hidden', a <= 0);
      this.armorFill.style.transform = `scaleX(${Math.min(1, a / 100).toFixed(3)})`;
    });
  }

  /** The Warden's health while it hunts you nearby (null hides it). */
  boss(fraction: number | null, stunned: boolean): void {
    const f = fraction === null ? -1 : Math.round(fraction * 100);
    this.set('boss', `${f}|${stunned}`, () => {
      this.bossBar.classList.toggle('hidden', f < 0);
      this.bossBar.classList.toggle('stunned', stunned);
      this.bossFill.style.transform = `scaleX(${(Math.max(0, f) / 100).toFixed(3)})`;
    });
  }

  /** The night-vision screen (green tint, scanlines). */
  nightVision(on: boolean): void {
    this.set('nv', `${on}`, () => this.nv.classList.toggle('on', on));
  }

  /** Hero portrait: a ring filling with kill shards toward the next skill point, a badge with unspent points. */
  shards(have: number, need: number, points: number): void {
    const deg = Math.round((have / need) * 72) * 5;
    this.set('shards', `${deg}|${points}`, () => {
      const el = document.getElementById('hero-btn')!;
      el.style.setProperty('--fill', `${deg}deg`);
      const badge = el.querySelector('b')!;
      badge.textContent = String(points);
      badge.classList.toggle('hidden', points <= 0);
      el.classList.toggle('points', points > 0);
    });
  }

  crouch(on: boolean): void {
    this.set('crouch', `${on}`, () => this.crouchBtn.classList.toggle('on', on));
  }

  /** A one-time tip at the bottom of the screen. */
  tip(text: string): void {
    this.tipEl.textContent = `💡 ${text}`;
    this.tipEl.classList.add('show');
    this.tipTimer = 7;
  }

  /** Mark the raised shield, worn goggles and readied throwable in the backpack. */
  slotsUsed(shield: number, goggles: number, ready: number): void {
    this.set('used', `${shield}|${goggles}|${ready}`, () => {
      this.slots.slice(1).forEach((el, i) => el.classList.toggle('active', i === shield || i === goggles || i === ready));
    });
  }

  /** The backpack has 3 slots, or 5 with a Satchel. */
  private ensureSlots(n: number): void {
    const bar = document.getElementById('slots')!;
    const have = bar.querySelectorAll('.slot:not(.offhand)').length - 1;
    for (let i = have; i > n; i--) {
      bar.querySelector(`.slot[data-slot="${i - 1}"]`)?.remove();
      this.last.delete(`slot-${i - 1}`);
    }
    for (let i = have; i < n; i++) {
      const b = document.createElement('button');
      b.className = 'slot';
      b.dataset.slot = String(i);
      b.innerHTML = '<span class="icon"></span><span class="sub"></span><span class="charge hidden"><i></i></span>';
      bar.appendChild(b);
      this.onNewSlot?.(b);
    }
  }

  /** main.ts wires up the tap/hold handlers of slots added later (the Satchel). */
  onNewSlot?: (el: HTMLButtonElement) => void;

  inventory(inv: Inventory): void {
    this.ensureSlots(inv.pack.length);
    const w = inv.weapon;
    const wd = WEAPONS[w];
    // durability as 5 pips (§14.2); fists never wear out
    const pips = Number.isFinite(inv.durability) ? Math.max(1, Math.ceil((inv.durability / wd.durability) * 5)) : 0;
    this.set('slot-w', `${w}|${pips}`, () => {
      const el = this.slots[0];
      el.querySelector('.icon')!.innerHTML = icon(w);
      this.pips.forEach((pip, i) => pip.classList.toggle('on', i < pips));
      el.classList.toggle('worn', pips > 0 && pips <= 1);
      el.querySelector('.pips')!.classList.toggle('hidden', pips === 0);
      el.title = Number.isFinite(inv.durability) ? `${wd.name} (${inv.durability} hits left)` : wd.name;
    });
    // the off hand: the torch (lit, lowered or out) and how many spares you carry
    const spare = inv.spareTorches;
    const fuel = Math.ceil((inv.torch / TORCH_BURN) * 10);
    const state = inv.torch <= 0 ? 'out' : inv.torchLit ? 'lit' : 'down';
    this.set('slot-t', `${state}|${fuel}|${spare}`, () => {
      const el = this.offhand;
      el.querySelector('.icon')!.innerHTML = icon('torch');
      el.querySelector('.sub')!.textContent = spare ? `+${spare}` : '';
      (el.querySelector('.charge i') as HTMLElement).style.width = `${fuel * 10}%`;
      el.classList.toggle('lit', state === 'lit');
      el.classList.toggle('down', state !== 'lit');
      el.title = state === 'out' ? 'No torch' : state === 'lit' ? 'Torch raised (tap to lower)' : 'Torch lowered (tap to raise)';
    });
    const slots = this.slots;
    inv.pack.forEach((s, i) => {
      const full = s ? (ITEMS[s.kind].slot === 'weapon' ? WEAPONS[s.kind as WeaponKind].durability : ITEM_CHARGE[s.kind]) : undefined;
      const charge = s && full ? Math.ceil(((s.charge ?? 0) / full) * 10) : -1;
      const key = s ? `${s.kind}|${s.count}|${charge}` : '-';
      this.set(`slot-${i}`, key, () => {
        const el = slots[i + 1];
        if (!el) return;
        el.querySelector('.icon')!.innerHTML = s ? icon(s.kind) : '';
        el.querySelector('.sub')!.textContent = s && s.count > 1 ? `×${s.count}` : '';
        const bar = el.querySelector<HTMLElement>('.charge');
        if (bar) {
          bar.classList.toggle('hidden', charge < 0);
          (bar.firstElementChild as HTMLElement).style.width = `${Math.max(0, charge) * 10}%`;
        }
        el.classList.toggle('rune', s?.kind === 'rune');
        el.classList.toggle('rare', !!s && ITEMS[s.kind].tier === 'rare' && s.kind !== 'rune');
        el.title = s ? `${ITEMS[s.kind].name}: ${ITEMS[s.kind].hint}` : 'Empty';
      });
    });
  }

  /** Level badge and experience bar (§8.4). */
  private shownLevel = 0;
  xp(level: number, frac: number, points: number): void {
    const f = Math.round(Math.min(1, frac) * 100);
    this.set('xp', `${level}|${f}|${points}`, () => {
      if (this.shownLevel && level > this.shownLevel) bump(document.getElementById('level')!, 1.6);
      this.shownLevel = level;
      (document.getElementById('xp-fill') as HTMLElement).style.transform = `scaleX(${(f / 100).toFixed(3)})`;
      const lv = document.getElementById('level')!;
      lv.textContent = `LV ${level}${points ? ' ★' : ''}`;
      lv.classList.toggle('points', points > 0);
      lv.title = points ? `${points} skill point${points > 1 ? 's' : ''}: tap to open your Hero skills` : `Level ${level}: tap for your Hero skills`;
    });
  }

  private popTimer = 0;
  /** A small "+15 XP" line under the bars. */
  xpPop(text: string): void {
    const el = document.getElementById('xp-pop');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    window.clearTimeout(this.popTimer);
    this.popTimer = window.setTimeout(() => el.classList.remove('show'), 1800);
  }

  private floaters = new Floaters(document.getElementById('floaters')!);
  /** Floating combat text at a screen position (CSS pixels). */
  floatText(x: number, y: number, text: string, cls = '', big = false): void {
    this.floaters.show(x, y, text, cls, big);
  }

  /** An ability button: hidden until unlocked, a cooldown wedge, glowing when ready or active. */
  ability(id: 'dash' | 'stone', unlocked: boolean, cooldown: number, active: boolean): void {
    const deg = Math.round(Math.max(0, Math.min(1, cooldown)) * 72) * 5;
    this.set(`ab-${id}`, `${unlocked}|${deg}|${active}`, () => {
      const el = document.getElementById(id === 'dash' ? 'btn-dash' : 'btn-stone')!;
      const was = el.classList.contains('ready');
      el.classList.toggle('hidden', !unlocked);
      el.style.setProperty('--cd', `${deg}deg`);
      el.classList.toggle('ready', unlocked && deg === 0 && !active);
      el.classList.toggle('active', active);
      if (!was && unlocked && deg === 0 && !active) bump(el, 1.2);
      if (id === 'stone') document.getElementById('stonefx')!.classList.toggle('on', active);
    });
  }

  /** A quick full-screen flash (a jumpscare, a curse). */
  flashColor(color: string, strength: number): void {
    const el = document.getElementById('flash');
    if (!el) return;
    el.style.background = color;
    el.style.transition = 'none';
    el.style.opacity = String(strength);
    void el.offsetWidth;
    el.style.transition = 'opacity 0.6s ease-out';
    el.style.opacity = '0';
  }

  flashSlot(index: number): void {
    const el = this.slots[index + 1] ?? this.slots[0];
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }

  /** Contextual action button ("Pick up Sword", "Place runes", "Descend"). */
  action(label: string | null): void {
    this.set('use', label ?? '', () => {
      this.use.classList.toggle('hidden', !label);
      this.use.querySelector('span')!.textContent = label ?? '';
    });
  }

  attackReady(ready: boolean): void {
    this.set('atk', `${ready}`, () => this.attack.classList.toggle('cool', !ready));
  }

  /** Red screen edges, and an arc on the side the hit came from (angle: radians, left positive). */
  damage(amount: number, angle: number | null = null): void {
    this.hurtLevel = Math.min(1, this.hurtLevel + 0.35 + amount / 60);
    if (angle !== null) {
      this.dmgDir.style.transform = `rotate(${((-angle * 180) / Math.PI).toFixed(0)}deg)`;
      this.dmgLevel = 1;
      this.dmgDir.style.opacity = '1';
    }
  }

  /** The attack button fills up while a heavy attack charges. */
  attackCharge(level: number): void {
    const k = level <= 0 ? 0 : Math.round(level * 20) / 20;
    this.set('charge', `${k}`, () => {
      this.attack.style.setProperty('--charge', `${k * 360}deg`);
      this.attack.classList.toggle('charging', k > 0);
      this.attack.classList.toggle('charged', k >= 1);
    });
  }

  /** The Throw button shows what it will throw, and hides when there is nothing. */
  throwable(kind: 'grenade' | 'firestick' | 'flare' | null, aiming: boolean): void {
    this.set('throw', `${kind}|${aiming}`, () => {
      this.throwBtn.classList.toggle('hidden', !kind);
      this.throwBtn.classList.toggle('on', aiming);
      if (kind) this.throwBtn.innerHTML = icon(kind);
    });
  }

  /** The guide arrow (tutorial sigil, compass): angle in radians, left positive; null hides it. */
  guide(angle: number | null, label = 'Nearest sigil'): void {
    const deg = angle === null ? null : Math.round((angle * 180) / Math.PI / 5) * 5;
    this.set('guide', `${deg}|${label}`, () => {
      this.guideEl.classList.toggle('hidden', deg === null);
      if (deg !== null) this.guideEl.querySelector('i')!.style.transform = `rotate(${-deg}deg)`;
      this.guideEl.querySelector('span')!.textContent = label;
    });
  }

  showBanner(big: string, small = '', seconds = 3): void {
    this.banner.querySelector('.big')!.textContent = big;
    this.banner.querySelector('.small')!.textContent = small;
    bannerIn(this.banner);
    this.bannerTimer = seconds;
  }

  update(dt: number): void {
    if (this.dmgLevel > 0) {
      this.dmgLevel = Math.max(0, this.dmgLevel - dt * 1.1);
      this.dmgDir.style.opacity = this.dmgLevel.toFixed(2);
    }
    if (this.hurtLevel > 0) {
      this.hurtLevel = Math.max(0, this.hurtLevel - dt * 1.6);
      this.hurt.style.opacity = this.shaderFx ? '0' : this.hurtLevel.toFixed(2);
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) bannerOut(this.banner);
    }
    if (this.tipTimer > 0) {
      this.tipTimer -= dt;
      if (this.tipTimer <= 0) this.tipEl.classList.remove('show');
    }
  }

  reset(): void {
    this.last.clear();
    this.hurtLevel = this.dmgLevel = 0;
    this.hurt.style.opacity = '0';
    this.dmgDir.style.opacity = '0';
    gsap.killTweensOf(this.banner);
    this.banner.style.opacity = '0';
    this.tipEl.classList.remove('show');
    this.tipTimer = 0;
  }
}
