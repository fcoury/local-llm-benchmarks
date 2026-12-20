import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const bios = fs.readFileSync('../bios/cbios_msx1.rom');
const rom = fs.readFileSync('../rom/antartic-adventure.rom');
const m = new MSX(); m.installBios(bios); m.installCart(rom, createMapper(rom,'linear'), 1); m.bootWithCart();
for (let i=0;i<60*5;i++) m.runFrame();
m.keyboard.setKey(0,2,true); for (let i=0;i<3;i++) m.runFrame(); m.keyboard.setKey(0,2,false);
for (let i=0;i<60*8;i++) m.runFrame();
// sample E0E3 every frame for 40 frames
const vals=[];
for (let i=0;i<40;i++){ m.runFrame(); vals.push(m.ram[0xE0E3]); }
console.log('ram E0E3:', vals.join(','));
// trace instructions during one frame at 10s
const pcs=[]; const orig=m.cpu.step.bind(m.cpu);
let cnt=0, cyc=0;
m.cpu.step=function(){ const pc=m.cpu.pc; const r=orig(); pcs.push([pc, r]); cyc+=r; cnt++; return r; };
m.runFrame();
console.log('frame instructions',cnt,'cycles',cyc,'now',m.now);
// summarize: unique pcs and count
const h={}; for(const [pc,r] of pcs) h[pc]=(h[pc]||0)+1;
const top=Object.entries(h).sort((a,b)=>b[1]-a[1]).slice(0,25).map(([pc,c])=>pc.toString?pc.toString(16):Number(pc).toString(16)+':'+c);
console.log(top.join(' '));
// save first 200 instructions around where E0E3 changes (find prev value)
let prev=m.ram[0xE0E3];
m.cpu.step=orig;
const before=[];
for (let i=0;i<5;i++){
  const trail=[];
  m.cpu.step=function(){ const pc=m.cpu.pc,r=orig(); trail.push([pc,r]); return r; };
  m.runFrame(); m.cpu.step=orig;
  const v=m.ram[0xE0E3];
  console.log('frame',i,'val',prev,'->',v,'instr',trail.length,'cycles',trail.reduce((s,x)=>s+x[1],0));
  prev=v;
}
