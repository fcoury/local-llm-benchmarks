import { Z80 } from '../emu/z80.js';
function t(bytes, init={}) { const c=new Z80(); c.mem=new Uint8Array(65536); c.pc=0x100; c.sp=0x2000; Object.assign(c,init); bytes.forEach((b,i)=>c.mem[0x100+i]=b); return c.step(); }
for (const [name,b] of [['RLC B',[0xCB,0x00]],['RLC (HL)',[0xCB,0x06]],['BIT 0,B',[0xCB,0x40]],['BIT 0,(HL)',[0xCB,0x46]],['RES 0,B',[0xCB,0x80]],['RES 0,(HL)',[0xCB,0x86]],['SET 0,B',[0xCB,0xC0]],['SET 0,(HL)',[0xCB,0xC6]]]) console.log(name, t(b));
