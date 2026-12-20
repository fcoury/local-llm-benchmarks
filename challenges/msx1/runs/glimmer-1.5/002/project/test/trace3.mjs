import { Machine } from '../emulator.js';
import { readFileSync } from 'fs';
const m=new Machine(); m.loadBIOS(readFileSync('bios/expert_1.1_basic-bios1.rom')); m.reset();
// instrument
const origWP=m.writePort.bind(m); let log=[];
m.writePort=(p,v)=>{ if([0x98,0x99,0xa8,0xa9].includes(p)) log.push(`PC=${m.cpu.PC.toString(16)} OUT ${p.toString(16)} ${v.toString(16)} regs=[${[...m.vdp.regs].map(x=>x.toString(16))}] addr=${m.vdp.address.toString(16)} latch=${m.vdp.latchLow.toString(16)} regLatch=${m.vdp.regLatch}`); return origWP(p,v); };
for(let f=0; f<3; f++){ m.runFrame(); console.log('frame',f,'PC',m.cpu.PC.toString(16),'VDPregs',[...m.vdp.regs].map(x=>x.toString(16)),'VRAMnz',m.vdp.vram.filter(v=>v!==0).length); }
console.log(log.slice(0,120).join('\n'));
console.log('... total port writes', log.length);
