import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync(new URL('../../bios/cbios_msx1.rom', import.meta.url));
const aa = fs.readFileSync(new URL('../../rom/antartic-adventure.rom', import.meta.url));
const m = new MSX(); m.installBios(bios); m.installCart(aa, createMapper(aa, 'linear'), 1); m.reset(); m.bootWithCart();
const sat = m.vdp.vram.subarray((m.vdp.regs[5] & 0x7f) << 7);
function dumpSprites() {
  const satBase = (m.vdp.regs[5] & 0x7f) << 7;
  const rows = [];
  for (let i = 0; i < 32; i++) {
    const a = satBase + i * 4;
    rows.push([m.vdp.vram[a], m.vdp.vram[a + 1], m.vdp.vram[a + 2], m.vdp.vram[a + 3]]);
  }
  return rows;
}
// Start as keyboard 2-player: tap Digit2 at frame around title. trace frame, watch inputs.
let phase = 0;
let fallStart = -1;
for (let f = 0; f < 1100; f++) {
  if (phase === 0 && f === 260) { m.keyboard.setKey(0, 2, true); }
  if (phase === 0 && f === 263) { m.keyboard.setKey(0, 2, false); phase = 1; fallStart = f; }
  m.runFrame();
  if (f % 10 === 0 && f >= 240 && f <= 420) {
    const sp = dumpSprites().slice(0, 8).map((r) => r.join(',')).join(' | ');
    console.log(f, 'pc', m.cpu.pc.toString(16), 'regs', Array.from(m.vdp.regs).map((x) => x.toString(16).padStart(2, '0')).join(' '), 'sprites', sp);
  }
}
fs.writeFileSync('/tmp/aa-0.bin', m.vdp.fb);
