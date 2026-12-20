import { Machine } from '../emulator.js';
import { readFileSync } from 'fs';
const m=new Machine(); m.loadBIOS(readFileSync('bios/expert_1.1_basic-bios1.rom')); m.reset();
let lastPC=0, repeat=0;
for(let i=0;i<200000;i++){
  const pc=m.cpu.PC;
  // run one frame every 59657 cycles approx by using runFrame periodically? Simpler: step, and inject VDP status flags manually every 59657 steps via runFrame logic? Use m.runFrame for first 2 frames, then step manually with periodic status set.
  m.cpu.step();
  if(i%59657===0){ m.vdp.status|=0x80; m.vdp.status|=0x40; if(m.cpu.halted) m.cpu.halted=false; }
  if(pc===lastPC) repeat++; else repeat=0;
  if(repeat>5){
    console.log('repeat PC', pc.toString(16), 'i', i, 'A', m.cpu.A.toString(16), 'BC', m.cpu.bc.toString(16), 'DE', m.cpu.de.toString(16), 'HL', m.cpu.hl.toString(16), 'SP', m.cpu.SP.toString(16), 'slot', m.slotReg.toString(16), 'F', m.cpu.F.toString(16), 'halted', m.cpu.halted);
    // break after few
    if(repeat>20) break;
  }
  lastPC=pc;
  if(i%20000===0) console.log(i, 'PC', pc.toString(16), 'cycles', m.cpu.cycles);
}
console.log('done PC', m.cpu.PC.toString(16), 'cycles', m.cpu.cycles, 'slot', m.slotReg.toString(16), 'VDP', [...m.vdp.regs]);
