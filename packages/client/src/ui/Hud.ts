import { ITEM_CHARGE, ITEMS, TORCH_BURN, VEST, WEAPONS } from '@ld/shared';
import type { Inventory } from '../game/Inventory';

const $ = (id: string) => document.getElementById(id)!;
const WEAPON_ICON: Record<string, string> = { fists: '✊', bat: '🏏', sword: '🗡', firestick: '🔥' };

/** The in-game HUD (§14.2). Writes to the DOM only when a value changes. */
export class Hud {
  private last = new Map<string, string>();
  private hpFill = $('hp-fill');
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
    return [...document.querySelectorAll<HTMLButtonElement>('#slots .slot')];
  }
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
      this.hpFill.style.width = `${(hp / maxHealth) * 100}%`;
      this.hpText.textContent = `${hp}`;
      this.hp.classList.toggle('low', hp <= 30);
    });
    const st = Math.round(stamina);
    this.set('st', `${st}|${tired}|${exhausted}`, () => {
      this.stFill.style.width = `${st}%`;
      this.st.classList.toggle('tired', tired && !exhausted);
      this.st.classList.toggle('exhausted', exhausted);
      this.stLabel.textContent = exhausted ? 'EXHAUSTED' : tired ? 'TIRED' : '';
      this.sprint.classList.toggle('locked', exhausted);
    });
    // torch fuel (dimmed while the torch is put away: torch < 0)
    const tf = Math.round((Math.abs(torch) / TORCH_BURN) * 100);
    this.set('torch', `${tf}|${torch < 0}`, () => {
      this.torchFill.style.width = `${torch < 0 ? 100 : tf}%`;
      this.torchFill.parentElement!.classList.toggle('away', torch < 0);
    });
    // tired / near-death darkens the edges of the screen
    const v = Math.max(exhausted ? 0.75 : tired ? 0.4 : 0, hp <= 30 ? 0.55 : 0);
    this.set('vig', v.toFixed(2), () => (this.vignette.style.opacity = v.toFixed(2)));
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
      this.armorFill.style.width = `${a}%`;
    });
  }

  /** The Warden's health while it hunts you nearby (null hides it). */
  boss(fraction: number | null, stunned: boolean): void {
    const f = fraction === null ? -1 : Math.round(fraction * 100);
    this.set('boss', `${f}|${stunned}`, () => {
      this.bossBar.classList.toggle('hidden', f < 0);
      this.bossBar.classList.toggle('stunned', stunned);
      this.bossFill.style.width = `${Math.max(0, f)}%`;
    });
  }

  /** The night-vision screen (green tint, scanlines). */
  nightVision(on: boolean): void {
    this.set('nv', `${on}`, () => this.nv.classList.toggle('on', on));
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
    const have = bar.querySelectorAll('.slot').length - 1;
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
      el.querySelector('.icon')!.textContent = WEAPON_ICON[w];
      this.pips.forEach((pip, i) => pip.classList.toggle('on', i < pips));
      el.classList.toggle('worn', pips > 0 && pips <= 1);
      el.querySelector('.pips')!.classList.toggle('hidden', pips === 0);
      el.title = Number.isFinite(inv.durability) ? `${wd.name} (${inv.durability} hits left)` : wd.name;
    });
    const slots = this.slots;
    inv.pack.forEach((s, i) => {
      const full = s ? ITEM_CHARGE[s.kind] : undefined;
      const charge = s && full ? Math.ceil(((s.charge ?? 0) / full) * 10) : -1;
      const key = s ? `${s.kind}|${s.count}|${charge}` : '-';
      this.set(`slot-${i}`, key, () => {
        const el = slots[i + 1];
        if (!el) return;
        el.querySelector('.icon')!.textContent = s ? ITEMS[s.kind].icon : '';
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
      if (kind) this.throwBtn.textContent = ITEMS[kind].icon;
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
    this.banner.classList.add('show');
    this.bannerTimer = seconds;
  }

  update(dt: number): void {
    if (this.dmgLevel > 0) {
      this.dmgLevel = Math.max(0, this.dmgLevel - dt * 1.1);
      this.dmgDir.style.opacity = this.dmgLevel.toFixed(2);
    }
    if (this.hurtLevel > 0) {
      this.hurtLevel = Math.max(0, this.hurtLevel - dt * 1.6);
      this.hurt.style.opacity = this.hurtLevel.toFixed(2);
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.classList.remove('show');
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
    this.banner.classList.remove('show');
    this.tipEl.classList.remove('show');
    this.tipTimer = 0;
  }
}
