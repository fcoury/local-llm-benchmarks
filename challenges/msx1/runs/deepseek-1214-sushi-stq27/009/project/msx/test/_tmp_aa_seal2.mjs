import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
const rgb=(x,y)=>{const p=m.vdp.fb[y*256+x];return [p&255,(p>>8)&255,(p>>16)&255];};
const isBlack=(x,y)=>{const c=rgb(x,y);return c[0]===0&&c[1]===0&&c[2]===0;};
const isDarkRed=(x,y)=>{const c=rgb(x,y);return c[0]===212&&c[1]===82&&c[2]===77;};
const samples=[];
for (let f=0; f<3000; f++) {
  m.runFrame();
  if (f%100===0) {
    let black=0, red=0;
    for (let y=136;y<166;y++) for(let x=164;x<209;x++){ if(isBlack(x,y)) black++; else if(isDarkRed(x,y)) red++; }
    samples.push(f+':b'+black+',r'+red);
  }
}
console.log(samples.join(' '));
