import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/raven.rom');
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.bootWithCart();
for (let f=0; f<400; f++) m.runFrame();
const v = m.vdp;
v.regs[4] = 0; v.render();
const rgb = Buffer.alloc(256*192*3);
for (let i=0;i<256*192;i++){ const p=v.fb[i]; rgb[i*3]=p&255; rgb[i*3+1]=(p>>8)&255; rgb[i*3+2]=(p>>16)&255; }
fs.writeFileSync(root + '/msx/test/raven_title.ppm', Buffer.concat([Buffer.from('P6\n256 192\n255\n'), rgb]));
