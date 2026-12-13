/**
 * Wraps every .glb in a folder as a .json file, {"glb": "<base64>"}, for web hosts that refuse
 * .glb files (the game decodes it, see fetchModel in packages/client/src/assets/Models.ts).
 * About a third bigger, so the Android app keeps the .glb files.
 *
 *   MODEL_EXT=json npm run build && node tools/glb-to-json.mjs packages/client/dist/models
 */
import { readdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: node tools/glb-to-json.mjs <folder>');
for (const f of readdirSync(dir).filter((n) => n.endsWith('.glb'))) {
  const b = readFileSync(join(dir, f));
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(`${f} is not a GLB`);
  const out = join(dir, f.replace(/\.glb$/, '.json'));
  writeFileSync(out, JSON.stringify({ glb: b.toString('base64') }));
  unlinkSync(join(dir, f));
  console.log(`${f} -> ${out}`);
}
