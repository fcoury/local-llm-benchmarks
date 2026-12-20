import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
function shot(m, name) {
  const rgb = Buffer.alloc(256*192*3);
  for (let i=0;i<256*192;i++){const p=m.vdp.fb[i]; rgb[i*3]=p&255; rgb[i*3+1]=(p>>8)&255; rgb[i*3+2]=(p>>16)&255;}
  fs.writeFileSync('/tmp/'+name+'.ppm', Buffer.concat([Buffer.from('P6\n256 192\n255\n'), rgb]));
}
const m=new MSX(); const b=fs.readFileSync('bios/cbios_msx1.rom'), r=fs.readFileSync('rom/magical-tree.rom');
m.installBios(b); m.installCart(r,createMapper(r,'linear'),1); m.bootWithCart();
let f=0; for(;f<330;f++)m.runFrame();
// Wait additional 120 frames until PLAY SELECT is actually visible
for(let i=0;i<120;i++)m.runFrame();
shot(m,'mts_0menu');
const press=async(row,bit,frames=4)=>{m.keyboard.setKey(row,bit,true);for(let i=0;i<frames;i++)m.runFrame();m.keyboard.setKey(row,bit,false);for(let i=0;i<6;i++)m.runFrame();};
await press(8,1); shot(m,'mts_1down');
await press(8,1); shot(m,'mts_2down');
await press(8,2); shot(m,'mts_3space');
for(let i=0;i<120;i++)m.runFrame(); shot(m,'mts_4game');
await press(8,0); shot(m,'mts_5right');
await press(8,0,30); shot(m,'mts_6right30');
await press(8,3,30); shot(m,'mts_7rightB30');
await press(8,5,30); shot(m,'mts_8rightC30');
await press(8,4,30); shot(m,'mts_9rightD30');
await press(8,6,30); shot(m,'mts_10rightE30');
console.log('done pc',m.cpu.pc.toString(16));
