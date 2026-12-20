import fs from 'node:fs';
import { launch, sleep } from '/tmp/cdp.mjs';

const outDir = '/private/tmp/msx-aa-inspect';
fs.mkdirSync(outDir, { recursive: true });
const b = await launch({ url: 'http://127.0.0.1:8080/' });
const ev = (expr) => b.evalJs(expr);
await ev(`(() => { const bs=document.getElementById('bios'); bs.value='cbios_msx1.rom'; bs.dispatchEvent(new Event('change')); const rs=document.getElementById('rom'); rs.value='antartic-adventure.rom'; rs.dispatchEvent(new Event('change')); document.getElementById('mapper').value='linear'; document.getElementById('load').click(); return true; })()`);
await sleep(500);
await ev(`document.getElementById('pause').click()`);
// boot BIOS+title to ~330 frames, then press 2 for 4 frames.
// current page has ~300 BIOS frames; step to the title then press '2' for 4 frames.
await b.step(30);
await b.saveCanvas(outDir + '/aa-title.png', 3);
await b.key('Digit2', true); await b.step(4); await b.key('Digit2', false);
await sleep(150);
// Now step until gameplay & crevasse. Dump all 220 frames and state.
const records = [];
for (let i = 0; i < 240; i++) {
  await b.step(1);
  const s = await b.state();
  records.push(s);
  if ([35, 55, 75, 95, 115, 135, 155, 175, 195, 215].includes(i)) await b.saveCanvas(`${outDir}/aa-${i}.png`, 3);
}
fs.writeFileSync(outDir + '/states.json', JSON.stringify(records, null, 2));
await b.close();
console.log('wrote', outDir);
