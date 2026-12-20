import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
function shot(m,name){const rgb=Buffer.alloc(256*192*3);for(let i=0;i<256*192;i++){const p=m.vdp.fb[i];rgb[i*3]=p&255;rgb[i*3+1]=(p>>8)&255;rgb[i*3+2]=(p>>16)&255;}fs.writeFileSync('/tmp/'+name+'.ppm',Buffer.concat([Buffer.from('P6\n256 192\n255\n'),rgb]));}
const m=new MSX(); const b=fs.readFileSync('bios/cbios_msx1.rom'),r=fs.readFileSync('rom/magical-tree.rom');
m.installBios(b);m.installCart(r,createMapper(r,'linear'),1);m.bootWithCart();
for(let f=0;f<450;f++)m.runFrame();
function tap(row,bit,n=4,after=8){m.keyboard.setKey(row,bit,true);for(let i=0;i<n;i++)m.runFrame();m.keyboard.setKey(row,bit,false);for(let i=0;i<after;i++)m.runFrame();}
tap(8,1); tap(8,1); tap(8,2); for(let i=0;i<200;i++)m.runFrame(); shot(m,'mtc_start');
// Run right via bit 3 (per manual? test), bit 1, bit 2, bit 4, bit 5, bit 6, bit 7, bit 0 each for 90 frames, capture after.
for(const bit of [3,1,2,4,5,6,7,0]){ tap(8,bit,90,20); shot(m,'mtc_bit'+bit); console.log('bit',bit,'pc',m.cpu.pc.toString(16)); }
