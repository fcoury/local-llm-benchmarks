import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<300;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for(let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<300;i++) m.runFrame();
// find who writes E0E3: wrap cpu.wr8
const origWr = m.cpu.wr8.bind(m.cpu);
let writes=[];
m.cpu.wr8 = function(a,v){ if(a===0xE0E3) writes.push({pc:this.pc.toString(16), v, now:m.now, frame:m.frameCount}); return origWr(a,v); };
for (let f=0; f<400; f++) m.runFrame();
console.log(writes.slice(0,10).map(w=>JSON.stringify(w)).join('\n'));
