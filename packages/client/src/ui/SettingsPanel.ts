import { saveSettings, settings, type Settings } from '../settings';

type Key = keyof Settings;

interface Control {
  key: Key;
  label: string;
  kind: 'select' | 'range' | 'check';
  options?: [string, string][];
  min?: number;
  max?: number;
  step?: number;
  note?: string;
}

const CONTROLS: Control[] = [
  {
    key: 'quality',
    label: 'Graphics quality',
    kind: 'select',
    options: [
      ['auto', 'Auto'],
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
      ['ultra', 'Ultra (flagships, PCs)'],
    ],
    note: 'Auto picks a level for this device and adjusts it while you play',
  },
  {
    key: 'fpsCap',
    label: 'FPS limit',
    kind: 'select',
    options: [
      ['0', 'Auto'],
      ['30', '30 (saves battery)'],
      ['60', '60'],
    ],
  },
  { key: 'brightness', label: 'Brightness', kind: 'range', min: 0.6, max: 1.8, step: 0.05 },
  { key: 'fov', label: 'Field of view (FPP)', kind: 'range', min: 65, max: 90, step: 1 },
  { key: 'sensitivity', label: 'Look sensitivity', kind: 'range', min: 0.4, max: 2.5, step: 0.05 },
  { key: 'invertY', label: 'Invert look up/down', kind: 'check' },
  { key: 'headBob', label: 'Head bob', kind: 'check' },
  { key: 'volume', label: 'Volume', kind: 'range', min: 0, max: 1, step: 0.05 },
  { key: 'showStats', label: 'Show FPS and performance stats', kind: 'check' },
  {
    key: 'mazeSize',
    label: 'Start on',
    kind: 'select',
    options: [
      ['floor1', 'Floor 1 (17×17)'],
      ['stress', 'Floor 6 stress test (29×29)'],
    ],
    note: 'Applies to the next new game (for testing speed on big floors)',
  },
];

/** Builds the settings form and reports every change. */
export function buildSettings(body: HTMLElement, onChange: (key: Key) => void): () => void {
  body.innerHTML = '';
  const refreshers: (() => void)[] = [];
  for (const c of CONTROLS) {
    const row = document.createElement('label');
    row.className = 'row';
    const name = document.createElement('span');
    name.textContent = c.label;
    row.appendChild(name);
    let input: HTMLInputElement | HTMLSelectElement;
    if (c.kind === 'select') {
      const sel = document.createElement('select');
      for (const [v, t] of c.options!) sel.add(new Option(t, v));
      sel.onchange = () => {
        const v = sel.value;
        (settings as unknown as Record<string, unknown>)[c.key] = c.key === 'fpsCap' ? Number(v) : v;
        saveSettings();
        onChange(c.key);
      };
      refreshers.push(() => (sel.value = String(settings[c.key])));
      input = sel;
    } else if (c.kind === 'range') {
      const r = document.createElement('input');
      r.type = 'range';
      r.min = String(c.min);
      r.max = String(c.max);
      r.step = String(c.step);
      r.oninput = () => {
        (settings as unknown as Record<string, unknown>)[c.key] = Number(r.value);
        saveSettings();
        onChange(c.key);
      };
      refreshers.push(() => (r.value = String(settings[c.key])));
      input = r;
    } else {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.onchange = () => {
        (settings as unknown as Record<string, unknown>)[c.key] = cb.checked;
        saveSettings();
        onChange(c.key);
      };
      refreshers.push(() => (cb.checked = Boolean(settings[c.key])));
      input = cb;
    }
    row.appendChild(input);
    if (c.note) {
      const n = document.createElement('small');
      n.textContent = c.note;
      row.appendChild(n);
    }
    body.appendChild(row);
  }
  const refresh = () => refreshers.forEach((r) => r());
  refresh();
  return refresh;
}
