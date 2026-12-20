import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/raven.rom');
m.installCart(rom, createMapper(rom, 'linear'), 1);
m.bootWithCart();
for (let f=0; f<3000; f++) m.runFrame();
const v = m.vdp.vram;
// colour table around char 0x41 blocks 0x2000 + ch*8
for (const ch of [0x41,0x42,0x53, 0x20, 0x00]) {
  console.log('ch', ch.toString(16), Array.from(v.subarray(0x2000+ch*8, 0x2000+ch*8+8)).map(x=>x.toString(16).padStart(2,'0')).join(' '));
}
// name rows full to see where things are
let lines=[];
for(let row=0;row<24;row++){ let s=''; for(let col=0;col<32;col++){ let c=v[0x1800+row*32+col]; s+= (c>=0x20&&c<0x7f)?String.fromCharCode(c):(c==0?' ':'#'); } lines.push(('r'+row).padEnd(3)+'|'+s+'|'); }
console.log(lines.join('\n'));
for (const ch of [0x53,0x48,0x3b]) {
  console.log('pat', ch.toString(16), Array.from(v.subarray(ch*8, ch*8+8)).map(x=>x.toString(16).padStart(2,'0')).join(' '), 'col', Array.from(v.subarray(0x2000+ch*8, 0x2000+ch*8+8)).map(x=>x.toString(16).padStart(2,'0')).join(' '));
}
// rendered px at char 'H' row0 col 19: py 0..7 px 19*8..
console.log('--- H rendered (row0 col19) ---');
for (let y=0;y<8;y++){ let s=''; for(let x=0;x<8;x++){ const p=m.vdp.fb[(0+y)*256+19*8+x]; s+= (p&0xffffff).toString(16).padStart(6,'0')+' '; } console.log('y',y,s); }
console.log('--- H pat bits ---');
for (let y=0;y<8;y++){ const pd=v[0x48*8+y]; console.log('y',y,pd.toString(2).padStart(8,'0'), 'col', v[0x2000+0x48*8+y].toString(16)); }
console.log('--- S rendered (row0 col0) ---');
for (let y=0;y<8;y++){ let s=''; for(let x=0;x<8;x++){ const p=m.vdp.fb[(0+y)*256+0*8+x]; s+= (p&0xffffff).toString(16).padStart(6,'0')+' '; } console.log('y',y,s); }
