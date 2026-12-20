// Tiny Z80 subroutine disassembler for tracing exact code paths.
import fs from 'node:fs';
const rom = fs.readFileSync(process.argv[2] || 'rom/antartic-adventure.rom');
const starts = (process.argv[3] || '').split(',').filter(Boolean).map((x) => parseInt(x, 16));
const lens = (process.argv[4] || '80').split(',').map(Number);
const r8 = ['B','C','D','E','H','L','(HL)','A'];
const rp = ['BC','DE','HL','SP'];
const cc = ['NZ','Z','NC','C','PO','PE','P','M'];
function dis(addr, n) {
  let pc = addr; const out=[];
  for (let k=0; k<n; k++) {
    const a=pc; const op=rom[pc++] ?? 0; let s='';
    const imm8=()=>rom[pc++]??0; const imm16=()=>{const lo=rom[pc++]??0,hi=rom[pc++]??0;return lo|(hi<<8);};
    if (op===0x00) s='NOP'; else if(op===0x10){const d=(imm8()<<24)>>24;s=`DJNZ ${(pc+d).toString(16)}`;}
    else if(op>=0x40&&op<=0x7f){if(op===0x76)s='HALT';else s=op<0x80?`LD ${r8[(op>>3)&7]},${r8[op&7]}`:s;}
    else if(op>=0x80&&op<=0xbf)s=`ALU${(op>>3)&7} ${r8[op&7]}`;
    else if(op===0x01||op===0x11||op===0x21||op===0x31)s=`LD ${rp[op>>4]},#${imm16().toString(16)}`;
    else if((op&0x0f)===0x01)s=`LD ${rp[(op>>4)&3]},#${imm16().toString(16)}`;
    else if(op>=0x04&&op<0x38&&(op&7)===4)s=`INC ${r8[(op>>3)&7]}`;
    else if(op>=0x05&&op<0x38&&(op&7)===5)s=`DEC ${r8[(op>>3)&7]}`;
    else if(op===0x03||op===0x13||op===0x23||op===0x33)s=`INC ${rp[op>>4]}`;
    else if(op===0x0b||op===0x1b||op===0x2b||op===0x3b)s=`DEC ${rp[op>>4]}`;
    else if(op>=0x40&&op<=0x7f)s=`LD ${r8[(op>>3)&7]},${r8[op&7]}`;
    else if(op>=0x80&&op<=0xbf)s=`ALU ${r8[op&7]}`;
    else if(op>=0xc0&&op<0x100&&(op&7)===0)s=`RET ${cc[(op>>3)&7]}`;
    else if(op>=0xc0&&op<0x100&&(op&0xf)===1)s=`POP ${['BC','DE','HL','AF'][op>>4]}`;
    else if(op>=0xc0&&op<0x100&&(op&0xf)===0x7)s=`RST ${op&0x38}`;
    else if(op>=0xc0&&op<0x100&&(op&0xf)===0x9)s=`RET`;
    else if(op>=0xc0&&op<0x100&&(op&0xf)===0x5)s=`PUSH ${['BC','DE','HL','AF'][op>>4]}`;
    else if(op>=0xc0&&op<0x100&&(op&0xf)===0xa)s=`JP ${cc[(op>>3)&7]},${imm16().toString(16)}`;
    else if(op===0xc3)s=`JP ${imm16().toString(16)}`; else if(op===0x18){const d=(imm8()<<24)>>24;s=`JR ${(pc+d).toString(16)}`;}
    else if(op>=0x20&&op<=0x38&&(op&7)===0)s=`JR ${cc[(op>>3)&7]},${imm16().toString(16)}`;
    else if(op>=0x20&&op<=0x38&&(op&7)===0)s=`JR ${cc[(op>>3)&7]}`;
    else if(op===0xcd)s=`CALL ${imm16().toString(16)}`; else if(op===0xc7||op===0xcf||op===0xd7||op===0xdf)s=`RST ${op&0x38}`;
    else if(op===0xc9)s='RET'; else if(op===0xc6)s=`ADD A,#${imm8().toString(16)}`;
    else if(op===0x3e)s=`LD A,#${imm8()}`; else if(op===0x22)s=`LD (${imm16().toString(16)}),HL`; else if(op===0x2a)s=`LD HL,(${imm16().toString(16)})`;
    else if(op===0xd3)s=`OUT (${imm8().toString(16)}),A`; else if(op===0xdb)s=`IN A,(${imm8().toString(16)})`;
    else if(op===0xfb)s='EI'; else if(op===0xf3)s='DI'; else s=`DB ${op.toString(16)}`;
    out.push(`${a.toString(16).padStart(4,'0')}: ${s}`);
  }
  return out.join('\n');
}
if (starts.length) for (let i=0;i<starts.length;i++) console.log(`--- ${starts[i].toString(16)} ---\n`+dis(starts[i],lens[i]||80));
else {
  const calls = new Map();
  for (let pc = 0; pc + 2 < rom.length; pc++) {
    if (rom[pc] === 0xcd) {
      const target = rom[pc + 1] | (rom[pc + 2] << 8);
      calls.set(target, (calls.get(target) || 0) + 1);
    }
  }
  console.log('CALL targets:');
  console.log([...calls.entries()].sort((a, b) => a[0] - b[0]).map(([a, n]) => `${a.toString(16)}:${n}`).join(' '));
}
