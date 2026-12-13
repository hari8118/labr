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
  private hurtLevel = 0;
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
    const wkey = `${w}|${inv.durability}`;
    this.set('slot-w', wkey, () => {
      const el = this.slots[0];
      el.querySelector('.icon')!.textContent = WEAPON_ICON[w];
      el.querySelector('.sub')!.textContent = Number.isFinite(inv.durability) ? `${inv.durability}` : '';
      el.title = wd.name;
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

  damage(amount: number): void {
    this.hurtLevel = Math.min(1, this.hurtLevel + 0.35 + amount / 60);
  }

  showBanner(big: string, small = '', seconds = 3): void {
    this.banner.querySelector('.big')!.textContent = big;
    this.banner.querySelector('.small')!.textContent = small;
    this.banner.classList.add('show');
    this.bannerTimer = seconds;
  }

  update(dt: number): void {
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
    this.hurtLevel = 0;
    this.hurt.style.opacity = '0';
    this.banner.classList.remove('show');
  }
}
