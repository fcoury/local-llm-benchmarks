// usage: node test/snap.mjs <biosFile> <romFile|-> <mapper> <frames> <out.png> [keys?]
import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const [biosFile, romFile, mapperName='linear', frames='300', out='test/probe.png'] = process.argv.slice(2);
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/' + biosFile));
if (romFile !== '-') {
  const rom = fs.readFileSync(root + '/rom/' + romFile);
  m.installCart(rom, createMapper(rom, mapperName), 1);
  m.bootWithCart();
} else m.bootWithoutCart();
for (let f=0; f<+frames; f++) m.runFrame();
const v=m.vdp,r=v.regs,c=m.cpu;
console.log('pc',c.pc.toString(16),'regs',Array.from(r).map(x=>x.toString(16).padStart(2,'0')).join(' '), 'mode', (r[1]&0x10)?'TEXT':(r[1]&0x08)?'MULTI':(r[0]&0x02)?'G2':'G1');
const rgb=Buffer.alloc(256*192*3);
for(let i=0;i<256*192;i++){const p=v.fb[i];rgb[i*3]=p&255;rgb[i*3+1]=(p>>8)&255;rgb[i*3+2]=(p>>16)&255;}
fs.writeFileSync(root+'/msx/test/'+out.replace(/\.png$/,'.ppm'), Buffer.concat([Buffer.from('P6\n256 192\n255\n'),rgb]));
console.log('wrote ppm');
