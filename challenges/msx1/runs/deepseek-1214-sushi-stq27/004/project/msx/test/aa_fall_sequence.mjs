import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
function save(m, name) { const rgb=Buffer.alloc(256*192*3); for(let i=0;i<256*192;i++){const p=m.vdp.fb[i];rgb[i*3]=p&255;rgb[i*3+1]=(p>>8)&255;rgb[i*3+2]=(p>>16)&255;} fs.writeFileSync('/tmp/'+name+'.ppm',Buffer.concat([Buffer.from('P6\n256 192\n255\n'),rgb])); }
const m=new MSX(); m.installBios(fs.readFileSync('bios/cbios_msx1.rom')); const rom=fs.readFileSync('rom/antartic-adventure.rom'); m.installCart(rom,createMapper(rom,'linear'),1); m.reset(); m.bootWithCart();
let f=0; for(;f<430;f++)m.runFrame(); m.keyboard.setKey(0,2,true); for(let i=0;i<6;i++)m.runFrame(); m.keyboard.setKey(0,2,false);
for(;f<820;f++)m.runFrame();
// Record each frame from 820..875 to inspect exact per-frame fall/reappear.
for(let i=0;i<70;i++){m.runFrame(); f++; save(m,'aa_fall_'+f);}
console.log('done',f,m.cpu.pc.toString(16));
