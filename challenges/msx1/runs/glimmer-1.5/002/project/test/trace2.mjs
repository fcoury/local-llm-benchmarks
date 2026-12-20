import { Machine } from '../emulator.js';
import { readFileSync } from 'fs';
const m=new Machine(); m.loadBIOS(readFileSync('bios/expert_1.1_basic-bios1.rom')); m.reset();
for(let f=0; f<120; f++){
  m.runFrame();
  console.log(f, 'PC', m.cpu.PC.toString(16), 'SP', m.cpu.SP.toString(16), 'slot', m.slotReg.toString(16), 'halted', m.cpu.halted, 'VDP', [...m.vdp.regs].map(x=>x.toString(16)), 'VRAMnz', m.vdp.vram.filter(v=>v!==0).length, 'A', m.cpu.A.toString(16), 'HL', m.cpu.hl.toString(16));
}
