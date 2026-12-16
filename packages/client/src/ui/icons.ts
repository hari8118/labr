/**
 * Drawn icons for the HUD and menus (premium look: no emoji, which differ from phone to phone).
 * Each is a 24×24 SVG with its own colours; `icon(name)` returns the markup.
 */

const FLAME = `<path d="M12 2.5c1.8 2.6 4.2 4.3 4.2 7.4a4.2 4.2 0 0 1-8.4 0c0-1.6.8-2.6 1.6-3.6.2 1.2.8 2 1.6 2.3-.3-2.3.1-4.2 1-6.1z" fill="url(#gF)"/><path d="M12 7.5c.9 1.3 2 2.2 2 3.7a2 2 0 0 1-4 0c0-1.2.9-2.2 2-3.7z" fill="#fff3c4"/>`;

const DEFS = `<defs>
<linearGradient id="gF" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset=".55" stop-color="#ff8a2a"/><stop offset="1" stop-color="#d2361a"/></linearGradient>
<linearGradient id="gM" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f7fa"/><stop offset="1" stop-color="#8d98a3"/></linearGradient>
<linearGradient id="gW" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#c58a4c"/><stop offset="1" stop-color="#7a4b22"/></linearGradient>
<linearGradient id="gR" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fc0ff"/><stop offset="1" stop-color="#3b5fd9"/></linearGradient>
<linearGradient id="gG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9be07a"/><stop offset="1" stop-color="#2e7d32"/></linearGradient>
<linearGradient id="gS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9e1d1"/><stop offset="1" stop-color="#9c907c"/></linearGradient>
</defs>`;

const PATHS: Record<string, string> = {
  torch: `<path d="M10.6 12.5h2.8l-.6 9.2h-1.6z" fill="url(#gW)"/><rect x="9.8" y="11.2" width="4.4" height="2" rx=".6" fill="#5b4a3a"/>${FLAME}`,
  firestick: `<path d="M5 20.5 13 12" stroke="url(#gW)" stroke-width="2.6" stroke-linecap="round"/><g transform="translate(3.5 -1.5) rotate(45 12 10) scale(.8)">${FLAME}</g>`,
  fists: `<path d="M7 11.5V8.2a1.4 1.4 0 0 1 2.8 0V7a1.4 1.4 0 0 1 2.8 0v.6a1.4 1.4 0 0 1 2.8 0v1a1.4 1.4 0 0 1 2.8 0v5.2c0 3.6-2.4 6.4-5.8 6.4h-.8c-2.6 0-4.2-1.4-5.2-3.4L5 14a1.4 1.4 0 0 1 2-1.8z" fill="#e8c4a0" stroke="#8a5a3a" stroke-width="1"/>`,
  bat: `<path d="M4.5 20.8 6 19.3" stroke="#5b3a1e" stroke-width="3" stroke-linecap="round"/><path d="M6.2 18.6 18.4 4.6c.9-1 2.3.3 1.5 1.3L8 19.8z" fill="url(#gW)" stroke="#5b3a1e" stroke-width=".8"/>`,
  sword: `<path d="M18.8 3.2 20.8 3.2 20.8 5.2 10.6 15.4 8.6 13.4z" fill="url(#gM)" stroke="#55606b" stroke-width=".7"/><path d="M6.4 12.8l4.8 4.8M5 19l3-3" stroke="#c9a24a" stroke-width="2.2" stroke-linecap="round"/><circle cx="4.5" cy="19.5" r="1.4" fill="#c9a24a"/>`,
  grenade: `<circle cx="11" cy="14" r="6.6" fill="#3e4a3a" stroke="#1d241b" stroke-width="1"/><path d="M8 11.5a3.6 3.6 0 0 1 3-2" stroke="#7d8f73" stroke-width="1.4" stroke-linecap="round" fill="none"/><rect x="9.6" y="5.6" width="3" height="2.6" rx=".6" fill="#8d98a3"/><path d="M13 6.4c2-2.4 4.6-2.6 6-1.4" stroke="#c9a24a" stroke-width="1.3" fill="none"/><circle cx="19.4" cy="4.6" r="1.4" fill="#ffb347"/>`,
  flare: `<rect x="9.6" y="9" width="4.8" height="12" rx="1.2" fill="#b3261e" stroke="#5e0f0b" stroke-width=".8"/><rect x="9.6" y="12" width="4.8" height="1.4" fill="#f2e6d9"/><path d="M12 2c2 2 3 3.4 3 5a3 3 0 0 1-6 0c0-1.6 1-3 3-5z" fill="#ff4b3a"/><path d="M12 4.6c.8.9 1.3 1.6 1.3 2.4a1.3 1.3 0 0 1-2.6 0c0-.8.5-1.5 1.3-2.4z" fill="#ffd0c0"/>`,
  medkit: `<rect x="3.5" y="7" width="17" height="13" rx="2.4" fill="#f2efe9" stroke="#9c9488" stroke-width="1"/><path d="M9 7V5.2c0-.7.5-1.2 1.2-1.2h3.6c.7 0 1.2.5 1.2 1.2V7" stroke="#9c9488" stroke-width="1.4" fill="none"/><path d="M12 10v7M8.5 13.5h7" stroke="#d32f2f" stroke-width="2.8" stroke-linecap="round"/>`,
  herbs: `<path d="M12 21V10" stroke="#3d6b2a" stroke-width="1.6" stroke-linecap="round"/><path d="M12 12c-4-.2-6.5-2.6-6.8-6.4 3.8.2 6.4 2.5 6.8 6.4zM12 15.5c4-.2 6.5-2.6 6.8-6.4-3.8.2-6.4 2.5-6.8 6.4zM12 10c-1.6-2-1.6-4.4 0-6.6 1.6 2.2 1.6 4.6 0 6.6z" fill="url(#gG)"/>`,
  flint: `<path d="M5 15.5 9 8l7 1.5 3 6-6 4.5z" fill="#6f747a" stroke="#3a3d41" stroke-width="1"/><path d="M9 8l2.5 6 7.5 1.5M11.5 14 13 20" stroke="#4d5156" stroke-width=".8" fill="none"/><path d="M17 3.5l.7 2 2-.6-1.4 1.6 1.4 1.6-2-.6-.7 2-.6-2-2 .6 1.4-1.6L14.4 4.9l2 .6z" fill="#ffd36b"/>`,
  goggles: `<path d="M2.5 10.5c2-1.4 17-1.4 19 0" stroke="#2d2d2d" stroke-width="1.8" fill="none"/><rect x="3.5" y="9" width="7.4" height="6.6" rx="3.2" fill="#2b2f2b" stroke="#111" stroke-width="1"/><rect x="13.1" y="9" width="7.4" height="6.6" rx="3.2" fill="#2b2f2b" stroke="#111" stroke-width="1"/><circle cx="7.2" cy="12.3" r="2.2" fill="#55ff7a"/><circle cx="16.8" cy="12.3" r="2.2" fill="#55ff7a"/><circle cx="6.4" cy="11.5" r=".7" fill="#e9ffe9"/><circle cx="16" cy="11.5" r=".7" fill="#e9ffe9"/><path d="M10.9 12h2.2" stroke="#111" stroke-width="1.6"/>`,
  chalk: `<path d="M5 17.5 15.5 7l3 3L8 20.5H5z" fill="#f3f0e8" stroke="#a9a295" stroke-width="1"/><path d="M15.5 7l1.5-1.5a1.2 1.2 0 0 1 1.7 0l1.3 1.3a1.2 1.2 0 0 1 0 1.7L18.5 10" fill="#d8d2c4"/><path d="M3.5 22h8" stroke="#f3f0e8" stroke-width="1.2" stroke-dasharray="1.6 1.4"/>`,
  compass: `<circle cx="12" cy="12" r="8.8" fill="#2c2620" stroke="#c9a24a" stroke-width="1.8"/><path d="M12 5.2 14.2 12H9.8z" fill="#e53935"/><path d="M12 18.8 9.8 12h4.4z" fill="#e8e2d4"/><circle cx="12" cy="12" r="1.2" fill="#c9a24a"/>`,
  mapscroll: `<path d="M6 4.5h11.5c1 0 1.5.8 1.5 1.6V18H7.5" fill="#e8d6ae" stroke="#8a6a3a" stroke-width="1"/><path d="M6 4.5c-1.2 0-2 .8-2 2s.8 2 2 2h1.5V19.5c0 1 .8 1.6 1.6 1.6H19c1 0 1.8-.8 1.8-1.6V18" fill="#d9c493" stroke="#8a6a3a" stroke-width="1"/><path d="M10 8.5l2 2 2.5-1 2 2.5M10.5 14.5h5.5" stroke="#8a3a2a" stroke-width="1" stroke-linecap="round" fill="none"/><path d="M15.5 13.5l1.2 1.2M16.7 13.5l-1.2 1.2" stroke="#c62828" stroke-width="1"/>`,
  satchel: `<path d="M4.5 9.5h15l-1 10.5c0 .6-.5 1-1 1H6.5c-.5 0-1-.4-1-1z" fill="url(#gW)" stroke="#4a2e14" stroke-width="1"/><path d="M8.5 9.5V7a3.5 3.5 0 0 1 7 0v2.5" stroke="#4a2e14" stroke-width="1.6" fill="none"/><path d="M4.5 9.5h15v4.5h-15z" fill="#8a5a2c" stroke="#4a2e14" stroke-width="1"/><rect x="10.6" y="12.6" width="2.8" height="2.8" rx=".5" fill="#c9a24a"/>`,
  vest: `<path d="M8 3.5 5 6v14.5h6V11L8 3.5zM16 3.5 19 6v14.5h-6V11l3-7.5z" fill="#7a5230" stroke="#3e2915" stroke-width="1"/><path d="M8 3.5c1 2 2.4 3 4 3s3-1 4-3" stroke="#3e2915" stroke-width="1" fill="none"/><path d="M6.5 14h3M14.5 14h3M6.5 17h3M14.5 17h3" stroke="#c9a24a" stroke-width=".9"/>`,
  shield: `<path d="M12 2.8 19.5 5.5v6c0 4.8-3.2 8.2-7.5 9.8-4.3-1.6-7.5-5-7.5-9.8v-6z" fill="url(#gW)" stroke="#4a2e14" stroke-width="1.2"/><path d="M12 2.8v18.5M4.5 10.5h15" stroke="#4a2e14" stroke-width="1"/><circle cx="12" cy="10.5" r="2" fill="url(#gM)"/>`,
  phoenix: `<path d="M12 21.5c-.6-4.4.4-8.2 3-11.4 1.8-2.2 3.6-3.6 5.5-4.6-.8 3.4-2.4 6.2-4.6 8.4 1.6-.4 3-.4 4.2 0-2.4 2.8-5.2 4.6-8.1 7.6z" fill="url(#gF)"/><path d="M12 21.5C9.8 17.2 6.6 14.4 3 13.2c1.5-.5 3-.6 4.4-.2C5.6 11.2 4.6 8.8 4.2 6c2.6 1.4 4.6 3.6 6 6.4" fill="#ff8a2a" opacity=".85"/>`,
  lore: `<path d="M6 21V8.5C6 5.5 8.7 3 12 3s6 2.5 6 5.5V21z" fill="url(#gS)" stroke="#6b6152" stroke-width="1"/><path d="M9 9.5h6M9 12.5h6M9 15.5h4" stroke="#6b6152" stroke-width="1.1" stroke-linecap="round"/>`,
  rune: `<path d="M12 2.5 19 12l-7 9.5L5 12z" fill="url(#gR)" stroke="#c9d8ff" stroke-width="1"/><path d="M12 7v10M9.5 10l2.5-2.5 2.5 2.5M9.5 14l2.5 2.5 2.5-2.5" stroke="#fff" stroke-width="1.1" fill="none" stroke-linecap="round"/>`,
  attack: `<path d="M4 4l9.5 9.5M20 4l-9.5 9.5" stroke="url(#gM)" stroke-width="2.6" stroke-linecap="round"/><path d="M4 4h3.4M4 4v3.4M20 4h-3.4M20 4v3.4" stroke="#e8eef4" stroke-width="1.6" stroke-linecap="round"/><path d="M11 16.5l-4 4M13 16.5l4 4M8.5 13.5l3.5 3.5M15.5 13.5 12 17" stroke="#c9a24a" stroke-width="2.2" stroke-linecap="round"/>`,
  sprint: `<circle cx="15" cy="4.5" r="2.2" fill="#e8e2d4"/><path d="M8.5 9.5 12 7.5l3.5 1.5 1.5 3.5 3 1M12 7.5l-1.5 6 3.5 3-1 5M10.5 13.5 7 17.5H3.5" stroke="#e8e2d4" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M2 8h3.5M1 11.5h3" stroke="#ff9a46" stroke-width="1.4" stroke-linecap="round"/>`,
  hero: `<path d="M12 2.5c-4 0-6.5 3.2-6.5 7.2 0 2 .5 3.6 1.3 4.8L5 21.5h14l-1.8-7c.8-1.2 1.3-2.8 1.3-4.8 0-4-2.5-7.2-6.5-7.2z" fill="#3a2f28" stroke="#d9c7a8" stroke-width="1.2"/><ellipse cx="12" cy="10.6" rx="3.3" ry="3.8" fill="#14100d"/><circle cx="10.7" cy="10.4" r=".75" fill="#ffd36b"/><circle cx="13.3" cy="10.4" r=".75" fill="#ffd36b"/>`,
  jump: `<circle cx="12" cy="4" r="2.2" fill="#e8e2d4"/><path d="M12 7.5v6M12 9l-4.5 2.5M12 9l4.5 2.5M12 13.5l-3.5 3.5M12 13.5l3.5 3.5" stroke="#e8e2d4" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M5 21.5h14" stroke="#8d98a3" stroke-width="1.2"/><path d="M4 18.5l2-2.5M20 18.5l-2-2.5" stroke="#ff9a46" stroke-width="1.4" stroke-linecap="round"/>`,
  crouch: `<circle cx="13.5" cy="6" r="2.2" fill="#e8e2d4"/><path d="M11 9.5l-2.5 4 4.5 2-1 5.5M8.5 13.5l-3 5.5M11 9.5l4 1.5 2 3" stroke="#e8e2d4" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M3 21.5h18" stroke="#8d98a3" stroke-width="1.2"/>`,
  chat: `<path d="M4 5.5h16c.8 0 1.5.7 1.5 1.5v8.5c0 .8-.7 1.5-1.5 1.5H10l-4.5 3.5V17H4c-.8 0-1.5-.7-1.5-1.5V7c0-.8.7-1.5 1.5-1.5z" fill="#2c2620" stroke="#d9c7a8" stroke-width="1.3"/><path d="M7 10h10M7 13h6" stroke="#d9c7a8" stroke-width="1.4" stroke-linecap="round"/>`,
  mic: `<rect x="9" y="2.5" width="6" height="11" rx="3" fill="#d9c7a8"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M8.5 21h7" stroke="#d9c7a8" stroke-width="1.6" stroke-linecap="round" fill="none"/>`,
  settings: `<path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6zm8.3 5.2-1.9-.3a6.8 6.8 0 0 1-.7 1.7l1.1 1.6-1.8 1.8-1.6-1.1c-.5.3-1.1.6-1.7.7l-.3 1.9h-2.6l-.3-1.9a6.8 6.8 0 0 1-1.7-.7l-1.6 1.1-1.8-1.8 1.1-1.6a6.8 6.8 0 0 1-.7-1.7l-1.9-.3v-2.6l1.9-.3c.1-.6.4-1.2.7-1.7L4.9 6.6l1.8-1.8 1.6 1.1c.5-.3 1.1-.6 1.7-.7l.3-1.9h2.6l.3 1.9c.6.1 1.2.4 1.7.7l1.6-1.1 1.8 1.8-1.1 1.6c.3.5.6 1.1.7 1.7l1.9.3z" fill="#d9c7a8"/>`,
  heart: `<path d="M12 20.5s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.8a4.2 4.2 0 0 1 7.5 2.7c0 5.4-7.5 10-7.5 10z" fill="#e53935"/>`,
  skull: `<path d="M12 3C7.6 3 4.5 6 4.5 10c0 2.4 1 4 2.5 5v3h10v-3c1.5-1 2.5-2.6 2.5-5 0-4-3.1-7-7.5-7z" fill="url(#gS)"/><circle cx="9" cy="11" r="2" fill="#1b1410"/><circle cx="15" cy="11" r="2" fill="#1b1410"/><path d="M9.5 18v2.5M12 18v2.5M14.5 18v2.5" stroke="#6b6152" stroke-width="1.2"/>`,
  dash: `<path d="M13.5 5.5 20 12l-6.5 6.5" stroke="#e8e2d4" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M8 5.5 14.5 12 8 18.5" stroke="#9fd0ff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity=".8"/><path d="M2.5 9h4M1.5 12h5M2.5 15h4" stroke="#9fd0ff" stroke-width="1.4" stroke-linecap="round" opacity=".7"/>`,
  eye: `<path d="M2 12c2.6-4.4 6-6.6 10-6.6s7.4 2.2 10 6.6c-2.6 4.4-6 6.6-10 6.6S4.6 16.4 2 12z" fill="#1b2a1b" stroke="#7dff9a" stroke-width="1.4"/><circle cx="12" cy="12" r="3.8" fill="#55ff7a"/><circle cx="12" cy="12" r="1.7" fill="#0b120b"/><circle cx="13.3" cy="10.7" r=".8" fill="#e9ffe9"/>`,
  stoneskin: `<path d="M12 2.5 20 6v6.2c0 4.6-3.4 8-8 9.3-4.6-1.3-8-4.7-8-9.3V6z" fill="#8d939a" stroke="#d9e4f0" stroke-width="1.2"/><path d="M8 7.5l3 3-2 4 3 3M15.5 7l-1.5 4 3 2.5" stroke="#4e555c" stroke-width="1.2" fill="none" stroke-linecap="round"/><path d="M12 2.5 20 6v6.2" stroke="#9fd0ff" stroke-width="1" fill="none" opacity=".9"/>`,
    star: `<path d="M12 2.8l2.6 5.6 6.1.7-4.5 4.1 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.1l6.1-.7z" fill="#ffd36b" stroke="#a87a1a" stroke-width=".8"/>`,
};

export type IconName = keyof typeof PATHS;

const cache = new Map<string, string>();

/**
 * The shared gradients live in one tiny SVG that is never display:none (gradients inside a hidden
 * SVG stop working in Chrome, so each icon can't carry its own copy safely).
 */
function installDefs(): void {
  if (typeof document === 'undefined' || document.getElementById('ico-defs')) return;
  const holder = document.createElement('div');
  holder.innerHTML = `<svg id="ico-defs" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">${DEFS}</svg>`;
  document.body.prepend(holder.firstElementChild!);
}
installDefs();

/** SVG markup for an icon (item kind, weapon or HUD button). Unknown names give an empty string. */
export function icon(name: string): string {
  let s = cache.get(name);
  if (s === undefined) {
    const body = PATHS[name];
    s = body ? `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>` : '';
    cache.set(name, s);
  }
  return s;
}
