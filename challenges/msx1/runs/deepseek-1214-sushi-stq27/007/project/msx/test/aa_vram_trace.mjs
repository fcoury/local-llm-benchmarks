import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m = new MSX(); m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const aa = fs.readFileSync('rom/antartic-adventure.rom'); m.installCart(aa, createMapper(aa, 'linear'), 1); m.reset(); m.bootWithCart();
const v=m.vdp; const origR=v.render.bind(v); let shown=0;
function dump(name){
  const r=m.vdp.regs, sb=(r[5]&0x7f)<<7, pb=(r[6]&7)<<11, vv=m.vdp.vram;
  const data=[]; for(let i=0;i<32;i++) data.push(Array.from(vv.slice(sb+i*4,sb+i*4+4)));
  fs.writeFileSync('/tmp/'+name+'.json', JSON.stringify({regs:Array.from(r),sat:data,fb:Array.from(m.vdp.fb)}));
  console.log(name,'frame',m.frameCount,'pc',m.cpu.pc.toString(16),'regs',Array.from(r).map(x=>x.toString(16)).join(' '));
}
let f=0; for(;f<330;f++)m.runFrame(); m.keyboard.setKey(0,2,true); for(let i=0;i<5;i++){m.runFrame();f++;if(f===334)m.keyboard.setKey(0,2,false);}
for(;f<380;f++){m.runFrame(); if(f===550||f===560)dump('aa_dbg_'+f);}
// put number 2 press at expected place
