import { ITEMS, TORCH_BURN, WEAPONS } from '@ld/shared';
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
  private slots = [...document.querySelectorAll<HTMLButtonElement>('#slots .slot')];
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
    const tf = Math.round((torch / TORCH_BURN) * 100);
    this.set('torch', `${tf}`, () => (this.torchFill.style.width = `${tf}%`));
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

  inventory(inv: Inventory): void {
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
    inv.pack.forEach((s, i) => {
      const key = s ? `${s.kind}|${s.count}` : '-';
      this.set(`slot-${i}`, key, () => {
        const el = this.slots[i + 1];
        el.querySelector('.icon')!.textContent = s ? ITEMS[s.kind].icon : '';
        el.querySelector('.sub')!.textContent = s && s.count > 1 ? `×${s.count}` : '';
        el.classList.toggle('rune', s?.kind === 'rune');
        el.title = s ? ITEMS[s.kind].name : 'Empty';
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
  throwable(kind: 'grenade' | 'firestick' | null, aiming: boolean): void {
    this.set('throw', `${kind}|${aiming}`, () => {
      this.throwBtn.classList.toggle('hidden', !kind);
      this.throwBtn.classList.toggle('on', aiming);
      if (kind) this.throwBtn.textContent = ITEMS[kind].icon;
    });
  }

  /** The tutorial arrow toward the nearest sigil (angle: radians, left positive), or null to hide it. */
  guide(angle: number | null): void {
    const deg = angle === null ? null : Math.round((angle * 180) / Math.PI / 5) * 5;
    this.set('guide', `${deg}`, () => {
      this.guideEl.classList.toggle('hidden', deg === null);
      if (deg !== null) this.guideEl.querySelector('i')!.style.transform = `rotate(${-deg}deg)`;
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
  }

  reset(): void {
    this.last.clear();
    this.hurtLevel = this.dmgLevel = 0;
    this.hurt.style.opacity = '0';
    this.dmgDir.style.opacity = '0';
    this.banner.classList.remove('show');
  }
}
