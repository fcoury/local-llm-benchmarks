import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
function shot(m, name) {
  const rgb = Buffer.alloc(256*192*3);
  for (let i=0;i<256*192;i++){const p=m.vdp.fb[i]; rgb[i*3]=p&255; rgb[i*3+1]=(p>>8)&255; rgb[i*3+2]=(p>>16)&255;}
  fs.writeFileSync('/tmp/'+name+'.ppm', Buffer.concat([Buffer.from('P6\n256 192\n255\n'), rgb]));
}
function runSeq(who) {
  const m=new MSX(); const b=fs.readFileSync('bios/cbios_msx1.rom'), r=fs.readFileSync('rom/magical-tree.rom');
  m.installBios(b); m.installCart(r,createMapper(r,'linear'),1); m.bootWithCart();
  let f=0; for(;f<330;f++) m.runFrame();
  shot(m, who+'_0title');
  m.keyboard.setKey(8,1,true); for(let i=0;i<4;i++)m.runFrame(); m.keyboard.setKey(8,1,false); for(let i=0;i<6;i++)m.runFrame(); shot(m,who+'_1down1');
  m.keyboard.setKey(8,1,true); for(let i=0;i<4;i++)m.runFrame(); m.keyboard.setKey(8,1,false); for(let i=0;i<6;i++)m.runFrame(); shot(m,who+'_2down2');
  m.keyboard.setKey(8,2,true); for(let i=0;i<4;i++)m.runFrame(); m.keyboard.setKey(8,2,false); for(let i=0;i<6;i++)m.runFrame(); shot(m,who+'_3space');
  for(let i=0;i<150;i++)m.runFrame(); shot(m,who+'_4after');
  m.keyboard.setKey(8,0,true); for(let i=0;i<8;i++)m.runFrame(); m.keyboard.setKey(8,0,false); for(let i=0;i<8;i++)m.runFrame(); shot(m,who+'_5rightA');
  m.keyboard.setKey(8,3,true); for(let i=0;i<8;i++)m.runFrame(); m.keyboard.setKey(8,3,false); for(let i=0;i<8;i++)m.runFrame(); shot(m,who+'_6rightB');
  console.log(who,'done pc',m.cpu.pc.toString(16));
}
runSeq('mt');
