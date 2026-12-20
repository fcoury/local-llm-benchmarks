import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<240;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<6;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
const isBlack=(x,y)=>{const p=m.vdp.fb[y*256+x];return (p&255)===0&&((p>>8)&255)===0&&((p>>16)&255)===0;};
function counts(){ let below=0,pe=0; for(let y=183;y<192;y++) for(let x=110;x<148;x++) if(isBlack(x,y)) below++; for(let y=160;y<183;y++) for(let x=110;x<148;x++) if(isBlack(x,y)) pe++; return {below,pe}; }
// run with Right held at some window and see where penguin appears (pe>100) and below=0
let hits=[];
for (let f=0; f<2500; f++) {
  if (f===700) m.keyboard.setKey(8,7,true);
  if (f===800) m.keyboard.setKey(8,7,false);
  m.runFrame();
  const c=counts();
  if (c.pe>100) hits.push(f+':below'+c.below+',pe'+c.pe);
}
console.log(hits.slice(0,40).join(' ') || 'none');
