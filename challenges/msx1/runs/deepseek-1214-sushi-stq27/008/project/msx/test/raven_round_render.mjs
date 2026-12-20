import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const rom = fs.readFileSync('rom/raven.rom');
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.reset(); m.bootWithCart();
let f = 0;
for (; f < 300; f++) m.runFrame();
m.keyboard.setKey(8, 0, true);
for (let i = 0; i < 4; i++) { m.runFrame(); f++; }
m.keyboard.setKey(8, 0, false);
for (const T of [500, 515, 520, 523, 540, 560]) {
  while (f < T) { m.runFrame(); f++; }
  const rgb = Buffer.alloc(256 * 192 * 3);
  for (let i = 0; i < 256 * 192; i++) { const p=m.vdp.fb[i]; rgb[i*3]=p&255; rgb[i*3+1]=(p>>8)&255; rgb[i*3+2]=(p>>16)&255; }
  fs.writeFileSync('/tmp/raven_round_' + T + '.ppm', Buffer.concat([Buffer.from('P6\n256 192\n255\n'), rgb]));
  console.log(T, 'pc', m.cpu.pc.toString(16), 'regs', Array.from(m.vdp.regs).map(x => x.toString(16)).join(' '));
}
