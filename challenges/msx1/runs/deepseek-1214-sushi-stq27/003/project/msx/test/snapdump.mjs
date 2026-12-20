// usage: node test/snapdump.mjs <romFile> <mapper> <frames> <dumpfile>
import fs from 'node:fs';
import { MSX, createMapper } from '../emu/machine.js';
const root = '/Users/LOCAL_USER/code/msx1-deepseek-1214-sushi-stq27';
const [romFile, mapperName='linear', frames='1500', dump='test/state.json'] = process.argv.slice(2);
const m = new MSX();
m.installBios(fs.readFileSync(root + '/bios/cbios_msx1.rom'));
const rom = fs.readFileSync(root + '/rom/' + romFile);
m.installCart(rom, createMapper(rom, mapperName), 1);
m.bootWithCart();
for (let f=0; f<+frames; f++) m.runFrame();
const st = { romFile, frames:+frames, regs: Array.from(m.vdp.regs), vram: Buffer.from(m.vdp.vram).toString('base64'), pc: m.cpu.pc };
fs.writeFileSync(dump, JSON.stringify(st));
console.log('saved', dump, 'regs', st.regs.map(x=>x.toString(16).padStart(2,'0')).join(' '));
