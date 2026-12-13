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
  const emblem = (r) => {
    // sigil ring
    g.save();
    g.strokeStyle = '#7fa2ff';
    g.shadowColor = '#5b86ff';
    g.shadowBlur = r * 0.25;
    g.lineWidth = r * 0.07;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = r * 0.04;
    g.beginPath();
    g.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
    g.stroke();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
      g.lineTo(cx + Math.cos(a) * r * 1.0, cy + Math.sin(a) * r * 1.0);
      g.stroke();
    }
    g.restore();
    // torch flame
    const fl = (scale, color) => {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(cx, cy - r * 0.62 * scale);
      g.bezierCurveTo(cx + r * 0.32 * scale, cy - r * 0.15 * scale, cx + r * 0.3 * scale, cy + r * 0.3 * scale, cx, cy + r * 0.36 * scale);
      g.bezierCurveTo(cx - r * 0.3 * scale, cy + r * 0.3 * scale, cx - r * 0.32 * scale, cy - r * 0.15 * scale, cx, cy - r * 0.62 * scale);
      g.fill();
    };
    g.save();
    g.shadowColor = '#ff8a2a';
    g.shadowBlur = r * 0.5;
    fl(1, '#ff7a1e');
    g.restore();
    fl(0.62, '#ffd25e');
    g.fillStyle = '#4a2c18';
    g.fillRect(cx - r * 0.06, cy + r * 0.3, r * 0.12, r * 0.42);
  };
  const stone = () => {
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, s * 0.75);
    grad.addColorStop(0, '#3a2a1e');
    grad.addColorStop(1, '#0c0806');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  };
  if (kind === 'legacy') {
    stone();
    emblem(s * 0.34);
  } else if (kind === 'round') {
    g.beginPath();
    g.arc(cx, cy, s / 2, 0, Math.PI * 2);
    g.clip();
    stone();
    emblem(s * 0.34);
  } else if (kind === 'foreground') {
    emblem(s * 0.24); // adaptive icon safe zone is the middle 66%
  } else {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    emblem(s * 0.13);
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
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1A120D</color>\n</resources>\n',
  );
  console.log(`wrote ${jobs.length} images`);
  await browser.close();
})();
