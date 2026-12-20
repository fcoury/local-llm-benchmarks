import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const biosFile = process.argv[2] || 'expert_1.0_basic-bios1.rom';
const romFile = process.argv[3];
const mapper = process.argv[4] || 'linear';
const frames = +(process.argv[5] || 300);
const m = new MSX();
const bios = fs.readFileSync(root + '/bios/' + biosFile);
m.installBios(bios);
if (romFile) {
  const rom = fs.readFileSync(root + '/rom/' + romFile);
  m.installCart(rom, createMapper(rom, mapper), 1);
  m.bootWithCart();
} else m.bootWithoutCart();
console.log('slotReg', m.primarySlotReg.toString(16));
for (let f=0; f<frames; f++) m.runFrame();
const v=m.vdp, c=m.cpu, r=v.regs;
console.log('pc', c.pc.toString(16), 'regs', Array.from(r).map(x=>x.toString(16).padStart(2,'0')).join(' '));
const nameBase=(r[2]&0xf)<<10; const cols=(r[0]&2)?40:32;
let s='';
for (let row=0;row<24;row++){ let line=''; for(let col=0;col<cols;col++){ const ch=v.vram[(nameBase+row*cols+col)&0x3fff]; line += ch>=0x20&&ch<0x7f?String.fromCharCode(ch):'.'; } s+=line.replace(/\.+$/,'')+'\n'; }
console.log(s);
const rgb = Buffer.alloc(256*192*3);
for (let i=0;i<256*192;i++){ const p=v.fb[i]; rgb[i*3]=p&255; rgb[i*3+1]=(p>>8)&255; rgb[i*3+2]=(p>>16)&255; }
fs.writeFileSync(root + '/msx/test/probe.ppm', Buffer.concat([Buffer.from('P6\n256 192\n255\n'), rgb]));
