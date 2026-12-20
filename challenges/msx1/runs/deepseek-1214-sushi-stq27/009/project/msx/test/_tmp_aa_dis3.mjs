import fs from 'node:fs';
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
// linear mapper: 4000-7FFF = rom[0..0x3FFF], so pc 4043 = rom[0x43]
const hex=(off,n)=>Array.from(rom.slice(off,off+n)).map(x=>x.toString(16).padStart(2,'0')).join(' ');
for (let off=0x3e; off<0x50; off+=1) {}
console.log('rom 0x40:', hex(0x40,16));
console.log('rom 0x40..0x50 as bytes:', Array.from(rom.slice(0x40,0x50)).map(x=>x.toString(16)).join(' '));
console.log('rom 0x3e..0x68:', hex(0x3e,0x2c));
