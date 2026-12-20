import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const m = new MSX();m.installBios(fs.readFileSync('bios/cbios_msx1.rom'));
const r=fs.readFileSync('rom/raven.rom');m.installCart(r,createMapper(r,'linear'),1);m.bootWithCart();
const calls=[];
for(const fn of ['readControl','writeControl','writeData','readData']) {
  const orig=m.vdp[fn].bind(m.vdp);
  m.vdp[fn]=function(v){ calls.push([fn,v,m.vdp.waddr]); return orig(v); };
}
for(let f=0;f<270;f++){ m.runFrame(); if(f>=255&&f<263) console.log('frame',f,'pc',m.cpu.pc.toString(16),'calls',calls.length,'last',calls.slice(-5).map(x=>x.join(':')).join(' | ')); }
