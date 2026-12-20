import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m = new MSX();
m.installBios(fs.readFileSync('/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27/bios/cbios_msx1.rom'));
const rom = fs.readFileSync('/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27/rom/raven.rom');
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.bootWithCart();
for (let f=0; f<400; f++) m.runFrame();
const v = m.vdp;
function dump(ch){
  let s='';
  for (let y=0;y<8;y++){ const b=v.vram[(ch*8+y)&0x3fff]; s += Array.from({length:8},(_,i)=>((b>>(7-i))&1)?'#':'.').join('') + '\n'; }
  return s;
}
for (const ch of [0x53,0x43,0x4f,0x00]) { console.log('char', ch.toString(16)); console.log(dump(ch)); }
let out='';
for (let row=0; row<24; row++){ let s=''; for(let c=0;c<40;c++){ const ch=v.vram[0x1800+row*40+c]; s+= String.fromCharCode(ch); } out += row.toString().padStart(2)+': '+JSON.stringify(s)+'\n'; }
console.log(out);
