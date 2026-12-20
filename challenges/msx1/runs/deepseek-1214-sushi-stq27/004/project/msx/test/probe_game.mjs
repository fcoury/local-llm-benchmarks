import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const romFile = process.argv[2];
const mapperName = process.argv[3] || 'linear';
const frames = +(process.argv[4] || 400);
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/' + romFile);
m.installCart(rom, createMapper(rom, mapperName), 1);
m.bootWithCart();
for (let f=0; f<frames; f++) m.runFrame();
const v = m.vdp, r = v.regs, c = m.cpu;
console.log('pc', c.pc.toString(16), 'regs', Array.from(r).map(x=>x.toString(16).padStart(2,'0')).join(' '));
const nameBase = (r[2] & 0x0f) << 10;
const m3 = !!(r[0] & 2);
const cols = m3 ? 40 : 32;
let out = '';
for (let row = 0; row < 24; row++) {
  let s = '';
  for (let col = 0; col < cols; col++) {
    const ch = v.vram[(nameBase + row * cols + col) & 0x3fff];
    s += ch >= 0x20 && ch < 0x7f ? String.fromCharCode(ch) : '.';
  }
  out += s.replace(/\.+$/, '') + '\n';
}
console.log(out);
// save image
const rgb = Buffer.alloc(256*192*3);
for (let i=0;i<256*192;i++){ const p=v.fb[i]; rgb[i*3]=p&255; rgb[i*3+1]=(p>>8)&255; rgb[i*3+2]=(p>>16)&255; }
fs.writeFileSync(root + '/msx/test/probe.ppm', Buffer.concat([Buffer.from('P6\n256 192\n255\n'), rgb]));
