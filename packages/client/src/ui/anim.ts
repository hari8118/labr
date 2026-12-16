import { gsap } from 'gsap';

/**
 * Smooth UI motion (v0.4), built on GSAP. Everything animates only opacity and transforms,
 * which the browser composites on the GPU without re-laying out the page, so it stays smooth
 * even while the 3D view is busy.
 */

gsap.defaults({ overwrite: 'auto' });

const pu = () => Number(getComputedStyle(document.documentElement).getPropertyValue('--pu')) || 1;

/** Open or close a full-screen overlay (menus, panels) with a fade and a springy panel. */
export function animateOverlay(el: HTMLElement, on: boolean): void {
  const inner = el.querySelector<HTMLElement>('.panel-inner');
  // already hidden or on its way out: leave the running fade alone
  if (!on && (el.classList.contains('hidden') || el.dataset.closing)) return;
  gsap.killTweensOf(el);
  if (inner) gsap.killTweensOf(inner);
  if (on) {
    delete el.dataset.closing;
    const wasHidden = el.classList.contains('hidden');
    el.classList.remove('hidden');
    if (!wasHidden) {
      gsap.set(el, { opacity: 1 });
      return;
    }
    gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: 'power1.out', clearProps: 'opacity' });
    if (inner) {
      const k = pu();
      gsap.fromTo(
        inner,
        { y: 22, scale: k * 0.94, opacity: 0 },
        { y: 0, scale: k, opacity: 1, duration: 0.34, ease: 'back.out(1.5)', clearProps: 'transform,opacity' },
      );
    }
    const items = el.querySelectorAll<HTMLElement>('.buttons button, .choice > button, .menu button');
    if (items.length && items.length < 40) {
      gsap.fromTo(
        items,
        { opacity: 0, y: 8 },
        { opacity: 1, y: 0, duration: 0.24, stagger: 0.025, delay: 0.08, ease: 'power2.out', clearProps: 'opacity,transform' },
      );
    }
  } else {
    el.dataset.closing = '1';
    if (inner) gsap.to(inner, { y: 10, opacity: 0, duration: 0.14, ease: 'power1.in' });
    gsap.to(el, {
      opacity: 0,
      duration: 0.16,
      ease: 'power1.in',
      onComplete: () => {
        el.classList.add('hidden');
        delete el.dataset.closing;
        gsap.set(el, { clearProps: 'opacity' });
        if (inner) gsap.set(inner, { clearProps: 'transform,opacity' });
      },
    });
  }
}

/** The big floor / level banner: rises and settles, then fades. */
export function bannerIn(el: HTMLElement): void {
  const big = el.querySelector<HTMLElement>('.big');
  const small = el.querySelector<HTMLElement>('.small');
  gsap.killTweensOf([el, big, small]);
  gsap.set(el, { opacity: 1 });
  if (big) gsap.fromTo(big, { opacity: 0, scale: 1.25, y: 8 }, { opacity: 1, scale: 1, y: 0, duration: 0.7, ease: 'expo.out' });
  if (small) gsap.fromTo(small, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.6, delay: 0.2, ease: 'power2.out' });
}

export function bannerOut(el: HTMLElement): void {
  gsap.to(el, { opacity: 0, duration: 0.6, ease: 'power1.in' });
}

/** A quick bounce for a value that changed (level badge, slot). */
export function bump(el: Element, k = 1.25): void {
  gsap.fromTo(el, { scale: k }, { scale: 1, duration: 0.45, ease: 'elastic.out(1, 0.45)', clearProps: 'transform' });
}

/** Toast: slides up, waits, slides away. */
export function toastIn(el: HTMLElement, seconds: number): void {
  gsap.killTweensOf(el);
  gsap.fromTo(el, { opacity: 0, y: 14, xPercent: -50 }, { opacity: 1, y: 0, xPercent: -50, duration: 0.28, ease: 'back.out(1.7)' });
  gsap.to(el, { opacity: 0, y: -6, duration: 0.3, delay: seconds, ease: 'power1.in' });
}

/**
 * Floating combat text (damage numbers, "BACKSTAB", "+XP"): a small pool of reused elements
 * so nothing is created during play.
 */
export class Floaters {
  private pool: HTMLElement[] = [];
  private next = 0;

  constructor(root: HTMLElement, size = 14) {
    for (let i = 0; i < size; i++) {
      const el = document.createElement('div');
      el.className = 'floater';
      root.appendChild(el);
      this.pool.push(el);
    }
  }

  /** Show `text` at screen position (x, y) in CSS pixels. */
  show(x: number, y: number, text: string, cls = '', big = false): void {
    const el = this.pool[this.next];
    this.next = (this.next + 1) % this.pool.length;
    gsap.killTweensOf(el);
    el.className = `floater ${cls}`;
    el.textContent = text;
    const drift = (Math.random() - 0.5) * 40;
    gsap.set(el, { x, y, xPercent: -50, yPercent: -50, opacity: 1, scale: big ? 1.6 : 1.2 });
    gsap.to(el, { scale: 1, duration: 0.25, ease: 'back.out(3)' });
    gsap.to(el, { x: x + drift, y: y - (big ? 70 : 50), duration: big ? 1.1 : 0.85, ease: 'power2.out' });
    gsap.to(el, { opacity: 0, duration: 0.35, delay: big ? 0.8 : 0.5, ease: 'power1.in' });
  }
}

export { gsap };
