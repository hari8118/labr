// Generates the Android launcher icons and splash screens (run: node tools/gen-android-art.cjs).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const RES = path.join(__dirname, '../packages/client/android/app/src/main/res');

function draw(kind, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const s = Math.min(w, h);
  const cx = w / 2;
  const cy = h / 2;
  // A carved stone labyrinth seen from above, a torch burning on a blue sigil in its heart.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const maze = (r) => {
    // three square rings with gaps, like a labyrinth floor plan
    const rings = [
      [1.0, [0.62, 2.2, 3.9]],
      [0.72, [1.3, 3.1, 5.2]],
      [0.44, [0.2, 2.6, 4.4]],
    ];
    const stroke = (lw, style, off) => {
      g.lineWidth = lw;
      g.strokeStyle = style;
      g.lineCap = 'square';
      for (const [k, gaps] of rings) {
        const h = r * k;
        // walk the square perimeter in 8 segments, leaving some open
        const pts = [
          [-h, -h], [0, -h], [h, -h], [h, 0], [h, h], [0, h], [-h, h], [-h, 0], [-h, -h],
        ];
        for (let i = 0; i < 8; i++) {
          if (gaps.some((gp) => Math.floor(gp) === i)) {
            // half a segment open: a doorway
            const [ax, ay] = pts[i];
            const [bx, by] = pts[i + 1];
            g.beginPath();
            g.moveTo(cx + ax + off, cy + ay + off);
            g.lineTo(cx + ax + (bx - ax) * 0.45 + off, cy + ay + (by - ay) * 0.45 + off);
            g.stroke();
            continue;
          }
          g.beginPath();
          g.moveTo(cx + pts[i][0] + off, cy + pts[i][1] + off);
          g.lineTo(cx + pts[i + 1][0] + off, cy + pts[i + 1][1] + off);
          g.stroke();
        }
        // a spur wall into the next ring
        const sp = r * 0.14;
        g.beginPath();
        g.moveTo(cx + off, cy - h + off);
        g.lineTo(cx + off, cy - h + sp + off);
        g.moveTo(cx + h + off, cy + off);
        g.lineTo(cx + h - sp + off, cy + off);
        g.stroke();
      }
    };
    const lw = r * 0.12;
    stroke(lw * 1.25, 'rgba(0,0,0,0.75)', lw * 0.35); // cast shadow
    const sg = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    sg.addColorStop(0, '#b9bcc0');
    sg.addColorStop(0.5, '#8a8e93');
    sg.addColorStop(1, '#5d6166');
    stroke(lw, sg, 0);
    stroke(lw * 0.28, 'rgba(255,255,255,0.22)', -lw * 0.3); // top bevel
  };
  const torch = (r) => {
    // sigil glow under the torch
    g.save();
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, r * 1.25);
    glow.addColorStop(0, 'rgba(255,170,70,0.55)');
    glow.addColorStop(0.5, 'rgba(255,120,40,0.18)');
    glow.addColorStop(1, 'rgba(255,120,40,0)');
    g.fillStyle = glow;
    g.fillRect(cx - r * 1.3, cy - r * 1.3, r * 2.6, r * 2.6);
    g.strokeStyle = '#8fb2ff';
    g.shadowColor = '#4f7dff';
    g.shadowBlur = r * 0.35;
    g.lineWidth = r * 0.07;
    g.beginPath();
    g.ellipse(cx, cy + r * 0.52, r * 0.55, r * 0.2, 0, 0, Math.PI * 2);
    g.stroke();
    g.restore();
    // handle
    const hg = g.createLinearGradient(cx - r * 0.1, 0, cx + r * 0.1, 0);
    hg.addColorStop(0, '#3a2414');
    hg.addColorStop(0.5, '#8a5a32');
    hg.addColorStop(1, '#3a2414');
    g.fillStyle = hg;
    g.beginPath();
    g.moveTo(cx - r * 0.11, cy + r * 0.02);
    g.lineTo(cx + r * 0.11, cy + r * 0.02);
    g.lineTo(cx + r * 0.06, cy + r * 0.55);
    g.lineTo(cx - r * 0.06, cy + r * 0.55);
    g.fill();
    g.fillStyle = '#c9a24a';
    g.fillRect(cx - r * 0.15, cy - r * 0.02, r * 0.3, r * 0.09);
    // flame
    const fl = (scale, color, blur) => {
      g.save();
      g.shadowColor = '#ff7a1e';
      g.shadowBlur = blur;
      g.fillStyle = color;
      const top = cy - r * 0.95 * scale;
      const base = cy;
      g.beginPath();
      g.moveTo(cx, top);
      g.bezierCurveTo(cx + r * 0.42 * scale, cy - r * 0.42 * scale, cx + r * 0.36 * scale, base, cx, base);
      g.bezierCurveTo(cx - r * 0.36 * scale, base, cx - r * 0.42 * scale, cy - r * 0.42 * scale, cx, top);
      g.fill();
      g.restore();
    };
    fl(1, '#ff5a14', r * 0.6);
    fl(0.78, '#ff9a2e', 0);
    fl(0.5, '#ffe07a', 0);
  };
  const emblem = (r) => {
    maze(r);
    torch(r * 0.42);
  };
  const stone = () => {
    const grad = g.createRadialGradient(cx, cy * 0.9, 0, cx, cy, s * 0.75);
    grad.addColorStop(0, '#2b2f36');
    grad.addColorStop(0.6, '#15171b');
    grad.addColorStop(1, '#07080a');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    // grain
    for (let i = 0; i < (w * h) / 40; i++) {
      g.fillStyle = `rgba(255,255,255,${rnd() * 0.035})`;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * s * 0.01, 1 + rnd() * s * 0.01);
    }
  };
  const rim = (round) => {
    const gg = g.createLinearGradient(0, 0, w, h);
    gg.addColorStop(0, '#f3d58a');
    gg.addColorStop(0.5, '#a8792a');
    gg.addColorStop(1, '#f0cd7a');
    g.strokeStyle = gg;
    g.lineWidth = s * 0.035;
    g.beginPath();
    if (round) g.arc(cx, cy, s / 2 - s * 0.03, 0, Math.PI * 2);
    else g.roundRect(s * 0.03, s * 0.03, w - s * 0.06, h - s * 0.06, s * 0.16);
    g.stroke();
  };
  if (kind === 'legacy') {
    g.beginPath();
    g.roundRect(0, 0, w, h, s * 0.18);
    g.clip();
    stone();
    emblem(s * 0.36);
    rim(false);
  } else if (kind === 'round') {
    g.beginPath();
    g.arc(cx, cy, s / 2, 0, Math.PI * 2);
    g.clip();
    stone();
    emblem(s * 0.34);
    rim(true);
  } else if (kind === 'foreground') {
    emblem(s * 0.27); // adaptive icon safe zone is the middle 66%
  } else {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    emblem(s * 0.15);
    g.fillStyle = '#e9d6b4';
    g.textAlign = 'center';
    g.font = `bold ${s * 0.075}px Georgia, serif`;
    g.fillText('LABYRINTH', cx, cy + s * 0.27);
    g.fillStyle = '#ff9a46';
    g.font = `bold ${s * 0.05}px Georgia, serif`;
    g.fillText('D U N G E O N', cx, cy + s * 0.35);
  }
  return c.toDataURL('image/png');
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const jobs = [];
  for (const [dir, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
    jobs.push([`mipmap-${dir}/ic_launcher.png`, 'legacy', size, size]);
    jobs.push([`mipmap-${dir}/ic_launcher_round.png`, 'round', size, size]);
    jobs.push([`mipmap-${dir}/ic_launcher_foreground.png`, 'foreground', size * 2.25, size * 2.25]);
  }
  for (const d of fs.readdirSync(RES)) {
    const f = path.join(RES, d, 'splash.png');
    if (fs.existsSync(f)) {
      const buf = fs.readFileSync(f);
      jobs.push([`${d}/splash.png`, 'splash', buf.readUInt32BE(16), buf.readUInt32BE(20)]);
    }
  }
  for (const [file, kind, w, h] of jobs) {
    const url = await page.evaluate(`(${draw.toString()})(${JSON.stringify(kind)}, ${w}, ${h})`);
    fs.writeFileSync(path.join(RES, file), Buffer.from(url.split(',')[1], 'base64'));
  }
  fs.writeFileSync(
    path.join(RES, 'values/ic_launcher_background.xml'),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#15171B</color>\n</resources>\n',
  );
  console.log(`wrote ${jobs.length} images`);
  await browser.close();
})();
