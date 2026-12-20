import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m = new MSX(); m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const rom = fs.readFileSync('rom/antartic-adventure.rom');
m.installCart(rom, createMapper(rom, 'linear'), 1); m.reset(); m.bootWithCart();
function rgb() { const b=Buffer.alloc(256*192*3); for(let i=0;i<256*192;i++){const p=m.vdp.fb[i]; b[i*3]=p&255;b[i*3+1]=(p>>8)&255;b[i*3+2]=(p>>16)&255;} return Buffer.concat([Buffer.from('P6\n256 192\n255\n'), b]); }
function sp() { const v=m.vdp.vram, sb=(m.vdp.regs[5]&0x7f)<<7, r=[]; for(let i=0;i<24;i++){const a=sb+i*4; if(v[a]===0xd0)break; r.push(`${i}:(${v[a]},${v[a+1]},p${v[a+2].toString(16)},c${v[a+3].toString(16)})`);} return r.join(' '); }
function save(frame, name){ fs.writeFileSync(`/tmp/${name}.ppm`, rgb()); console.log(frame,name,sp()); }
let f=0;
for(const t of [300,330,350,360,370,380,390,400]){ while(f<t){m.runFrame();f++;} if(t>=350)save(f,'aa_demo_'+t); }
// Now input 2 for keyboard gameplay.
while(f<430){m.runFrame();f++;}
m.keyboard.setKey(0,2,true);
while(f<436){m.runFrame();f++;}
m.keyboard.setKey(0,2,false);
let saves=0;
for(;f<1500;f++){
 m.runFrame();
 const v=m.vdp.vram, sb=(m.vdp.regs[5]&0x7f)<<7;
 // print sealish sprites (pattern e0 or d4?) every 20 frames, and save snapshots
 if(f%20===0) {
  let interesting=[]; for(let i=0;i<24;i++){const a=sb+i*4;const p=v[a+2], c=v[a+3]&15, y=v[a],x=v[a+1]; if(p===0xe0 || p===0x90 || p===0xa0 || c===8) interesting.push(`${i}:${y},${x},p${p.toString(16)},c${v[a+3].toString(16)}`);}
  if(interesting.length && f<1200) console.log(f, interesting.join(' | '));
  if((f>=730 && f<=850 && f%10===0) || (f>850 && f<=1000 && f%25===0)) save(f,'aa_play_'+f);
 }
}
