// offline experiment: render G2 from dumped state with configurable formulas
import fs from 'node:fs';
import { PAL } from '../emu/vdp.js';
const st = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const v = Buffer.from(st.vram, 'base64');
const r = st.regs;
const [formulaSet='A', out='test/exp'] = process.argv.slice(3);
const fb = new Uint32Array(256*192);
const bg = PAL[r[7]&0x0f];
const nameBase = (r[2] & 0x0f) << 10;
const G2 = (r[0]&2)!==0;
function render(cfg){
  for (let row=0; row<24; row++) {
    const third = (row>>3)&3;
    let bank, cbank, pbase, cbase, cbankOff, pbankOff;
    if (cfg==='A') { // current
      pbase = (r[4]&4)?0x2000:0; bank=third*0x800;
      cbase = (r[3]&0x80)?0x2000:((r[3]&0x7f)<<6); cbank=third*0x800;
    } else if (cfg==='B') { // plain datasheet
      pbase = (r[4]&7)<<11; bank=third*0x800;
      cbase = ((r[3]<<6)&0x3fff); cbank=third*0x800;
    } else if (cfg==='C') { // pbase plain r4<<11, cbase (r3&0x7f)<<6|0x2000?
      pbase = (r[4]&7)<<11; bank=third*0x800;
      cbase = ((r[3]&0x7f)<<6)|0x2000; cbank=third*0x800;
    } else if (cfg==='D') { // pbase (r4&4)?0x2000:0; cbase = ((r[3]&0x7f)<<6)
      pbase = (r[4]&4)?0x2000:0; bank=third*0x800;
      cbase = ((r[3]&0x7f)<<6); cbank=third*0x800;
    } else if (cfg==='E') { // pbase 0x2000, cbase 0
      pbase = (r[4]&4)?0x2000:0; bank=third*0x800;
      cbase = 0; cbank=third*0x800;
    } else if (cfg==='F') { // pbase 0x2000, cbase (r[3]&0x7f)<<6=0x1FC0 with bank = third*0x800? same as D; try pattern with no blocks
      pbase = (r[4]&4)?0x2000:0; bank=0;
      cbase = ((r[3]&0x7f)<<6); cbank=0;
    } else if (cfg==='G') { // pbase 0x2000, cbase 0x2000
      pbase = (r[4]&4)?0x2000:0; bank=third*0x800;
      cbase = 0x2000; cbank=third*0x800;
    } else if (cfg==='H') { // pbase = (r4&4)?0x2000:0 + third*0x800; cbase=(r3&0x80)?0x2000:0
      pbase = (r[4]&4)?0x2000:0; bank=third*0x800;
      cbase = (r[3]&0x80)?0x2000:0; cbank=third*0x800;
    }
    for (let col=0; col<32; col++) {
      const ch = v[(nameBase + row*32 + col) & 0x3fff];
      const pat = (pbase + bank + ch*8) & 0x3fff;
      const cidx = (cbase + cbank + ch*8) & 0x3fff;
      for (let y=0; y<8; y++){
        const pd = v[(pat+y)&0x3fff];
        const cb = v[(cidx+y)&0x3fff];
        const fc = cb>>4, bc = cb&0xf;
        const c1 = fc===0?bg:PAL[fc], c2 = bc===0?bg:PAL[bc];
        const py=row*8+y, base=py*256+col*8;
        for (let x=0;x<8;x++) fb[base+x]=((pd>>(7-x))&1)?c1:c2;
      }
    }
  }
}
render(formulaSet);
// write ppm
const rgb=Buffer.alloc(256*192*3);
for(let i=0;i<256*192;i++){const p=fb[i];rgb[i*3]=p&255;rgb[i*3+1]=(p>>8)&255;rgb[i*3+2]=(p>>16)&255;}
fs.writeFileSync(out+'.ppm', Buffer.concat([Buffer.from('P6\n256 192\n255\n'),rgb]));
console.log('wrote', out+'.ppm');
