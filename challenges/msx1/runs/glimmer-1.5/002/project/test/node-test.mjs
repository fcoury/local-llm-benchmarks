import { Machine } from '../emulator.js';
import { readFileSync } from 'fs';

const biosPath = process.argv[2] || 'bios/expert_1.1_basic-bios1.rom';
const cartPath = process.argv[3] || '';
const frames = parseInt(process.argv[4] || '30');

const m = new Machine();
m.loadBIOS(readFileSync(biosPath));
if (cartPath) m.loadCart(readFileSync(cartPath), cartPath);
m.reset();
console.log('BIOS', biosPath, 'len', m.bios.length, 'cart', cartPath, m.cart ? m.cart.length : 0, 'numBanks', m.numBanks);
console.log('first bytes BIOS', [...m.bios.slice(0,16)].map(x=>x.toString(16).padStart(2,'0')).join(' '));
console.log('reset vec', m.readMem(0).toString(16), m.readMem(1).toString(16), m.readMem(2).toString(16), m.readMem(3).toString(16));

// trace first N instructions
let trace = [];
for (let i=0;i<200;i++){
  const pc=m.cpu.PC; const op=m.cpu.rd(pc);
  trace.push(pc.toString(16).padStart(4,'0')+':'+op.toString(16).padStart(2,'0')+' A='+m.cpu.A.toString(16)+' HL='+m.cpu.hl.toString(16)+' SP='+m.cpu.SP.toString(16));
  m.cpu.step();
  if (m.cpu.cycles>5000) break;
}
console.log(trace.join('\n'));
console.log('after trace PC', m.cpu.PC.toString(16), 'cycles', m.cpu.cycles, 'halted', m.cpu.halted, 'slotReg', m.slotReg.toString(16), 'VDP regs', [...m.vdp.regs], 'VRAM nonzero', m.vdp.vram.filter(v=>v!==0).length);

for (let f=0; f<frames; f++){
  m.runFrame();
  if (f%5===0 || f===frames-1) {
    console.log(`frame ${f} PC=${m.cpu.PC.toString(16)} cycles=${m.cpu.cycles} halted=${m.cpu.halted} slot=${m.slotReg.toString(16)} cartBank=${m.cartBank} VDPregs=[${[...m.vdp.regs].map(x=>x.toString(16))}] vramNZ=${m.vdp.vram.filter(v=>v!==0).length} status=${m.vdp.status.toString(16)}`);
  }
}
console.log('final PC', m.cpu.PC.toString(16), 'A', m.cpu.A.toString(16), 'SP', m.cpu.SP.toString(16), 'HL', m.cpu.hl.toString(16));
console.log('VRAM first 128:', [...m.vdp.vram.slice(0,128)].map(x=>x.toString(16).padStart(2,'0')).join(' '));
console.log('RAM C000 first 64:', [...Array(64)].map((_,i)=>m.readMem(0xc000+i).toString(16).padStart(2,'0')).join(' '));
console.log('RAM 6000 first 64:', [...Array(64)].map((_,i)=>m.readMem(0x6000+i).toString(16).padStart(2,'0')).join(' '));
