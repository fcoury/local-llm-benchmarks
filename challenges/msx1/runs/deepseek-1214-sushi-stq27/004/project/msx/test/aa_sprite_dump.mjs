import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m=new MSX(); m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const aa=fs.readFileSync('rom/antartic-adventure.rom'); m.installCart(aa,createMapper(aa,'linear'),1); m.bootWithCart();
const target=+(process.argv[2]||700); let f=0;
for(;f<330;f++)m.runFrame(); m.keyboard.setKey(0,2,true); for(let i=0;i<4;i++){m.runFrame();f++;if(f===332)m.keyboard.setKey(0,2,false);} 
while(f<target){m.runFrame();f++;}
const r=m.vdp.regs, sb=(r[5]&0x7f)<<7, pb=(r[6]&7)<<11, v=m.vdp.vram;
const sat=[]; for(let i=0;i<16;i++){const p=sb+i*4;sat.push({i,y:v[p],x:v[p+1],pat:v[p+2],attr:v[p+3],col:v[p+3]&15, ec:v[p+3]&128});}
fs.writeFileSync('/tmp/aa_sat.json',JSON.stringify({f,regs:Array.from(r),sat,pb,sb}));
console.log('frame',f,'pc',m.cpu.pc.toString(16),'regs',Array.from(r).map(x=>x.toString(16)).join(' ')); console.log(sat.filter(s=>s.col).map(s=>`${s.i}:(${s.y},${s.x},p${s.pat},c${s.col})`).join('\n'));
