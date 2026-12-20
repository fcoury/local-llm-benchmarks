'use strict';
// MSX1 emulator from scratch: Z80, slot memory, TMS9928/9 VDP, AY-3-8910, keyboard, mappers
// No external code used.

// ---------- Z80 ----------
class Z80 {
  constructor(machine){ this.m=machine; this.reset(); }
  reset(){
    this.A=0; this.F=0; this.B=0; this.C=0; this.D=0; this.E=0; this.H=0; this.L=0;
    this.A2=0; this.F2=0; this.B2=0; this.C2=0; this.D2=0; this.E2=0; this.H2=0; this.L2=0;
    this.IX=0; this.IY=0; this.SP=0; this.PC=0;
    this.I=0; this.R=0; this.iff1=false; this.iff2=false; this.halted=false;
    this.cycles=0; this.im=1; this.memptr=0; this.pendingInt=false;
  }
  // flag helpers
  get S(){return (this.F&0x80)!==0} set S(v){this.F = v? this.F|0x80 : this.F&0x7f}
  get Z(){return (this.F&0x40)!==0} set Z(v){this.F = v? this.F|0x40 : this.F&0xbf}
  get Hf(){return (this.F&0x20)!==0} set Hf(v){this.F = v? this.F|0x20 : this.F&0xdf}
  get Pv(){return (this.F&0x10)!==0} set Pv(v){this.F = v? this.F|0x10 : this.F&0xef}
  get Nf(){return (this.F&0x04)!==0} set Nf(v){this.F = v? this.F|0x04 : this.F&0xfb}
  get Cf(){return (this.F&0x01)!==0} set Cf(v){this.F = v? this.F|0x01 : this.F&0xfe}
  setSZP(v){ this.S = v&0x80; this.Z = (v&0xff)===0; this.Pv = (v&0xff)===0; }
  setSZ(v){ this.S = v&0x80; this.Z = (v&0xff)===0; }
  get bc(){return (this.B<<8)|this.C} set bc(v){this.B=v>>8; this.C=v&0xff}
  get de(){return (this.D<<8)|this.E} set de(v){this.D=v>>8; this.E=v&0xff}
  get hl(){return (this.H<<8)|this.L} set hl(v){this.H=v>>8; this.L=v&0xff}
  get af(){return (this.A<<8)|this.F} set af(v){this.A=v>>8; this.F=v&0xff}
  get bc2(){return (this.B2<<8)|this.C2} set bc2(v){this.B2=v>>8; this.C2=v&0xff}
  get de2(){return (this.D2<<8)|this.E2} set de2(v){this.D2=v>>8; this.E2=v&0xff}
  get hl2(){return (this.H2<<8)|this.L2} set hl2(v){this.H2=v>>8; this.L2=v&0xff}
  get af2(){return (this.A2<<8)|this.F2} set af2(v){this.A2=v>>8; this.F2=v&0xff}
  // memory / io via machine
  rd(a){ return this.m.readMem(a & 0xffff); }
  wr(a,v){ this.m.writeMem(a & 0xffff, v & 0xff); }
  inP(p){ return this.m.readPort(p & 0xff); }
  outP(p,v){ this.m.writePort(p & 0xff, v & 0xff); }
  rd16(){ const lo=this.rd(this.PC); this.PC=(this.PC+1)&0xffff; const hi=this.rd(this.PC); this.PC=(this.PC+1)&0xffff; return lo|(hi<<8); }
  fetch(){ return this.rd(this.PC++ & 0xffff); } // PC already incremented by caller? we manage manually
  // Actually use explicit pc handling below
  push(v){ this.SP=(this.SP-1)&0xffff; this.wr(this.SP, v>>8); this.SP=(this.SP-1)&0xffff; this.wr(this.SP, v&0xff); }
  pop(){ const lo=this.rd(this.SP); this.SP=(this.SP+1)&0xffff; const hi=this.rd(this.SP); this.SP=(this.SP+1)&0xffff; return lo|(hi<<8); }
  interrupt(){ // IM1, vector 0x38
    if(!this.iff1){ return 0; }
    this.iff1=false; this.iff2=false; this.halted=false;
    this.push(this.PC); this.PC=0x38; this.cycles+=11; return 11;
  }
  // Execute one instruction. Returns cycles.
  step(){
    if(this.halted){ this.cycles+=4; return 4; }
    const op=this.rd(this.PC); this.PC=(this.PC+1)&0xffff;
    const c=this.exec(op); this.cycles+=c; return c;
  }
  // operand getters
  reg(n, ix, iy){ // n:0 B,1 C,2 D,3 E,4 H,5 L,6 (HL),7 A ; ix/iy = 'ix'|'iy'|null for HL displacement
    if(n===7) return this.A;
    if(n===6){
      if(ix==='ix'){ const d=this.fetchByte(); const addr=(this.IX + (d<128?d:d-256))&0xffff; return this.rd(addr); }
      if(ix==='iy'){ const d=this.fetchByte(); const addr=(this.IY + (d<128?d:d-256))&0xffff; return this.rd(addr); }
      return this.rd(this.hl);
    }
    if(n===0) return this.B; if(n===1) return this.C; if(n===2) return this.D; if(n===3) return this.E; if(n===4) return this.H; if(n===5) return this.L;
    return this.A;
  }
  setReg(n, v, ix, iy){
    v&=0xff;
    if(n===7){this.A=v; return;}
    if(n===6){
      if(ix==='ix'){ const d=this.fetchByte(); const addr=(this.IX + (d<128?d:d-256))&0xffff; this.wr(addr,v); return; }
      if(ix==='iy'){ const d=this.fetchByte(); const addr=(this.IY + (d<128?d:d-256))&0xffff; this.wr(addr,v); return; }
      this.wr(this.hl, v); return;
    }
    if(n===0) this.B=v; else if(n===1) this.C=v; else if(n===2) this.D=v; else if(n===3) this.E=v; else if(n===4) this.H=v; else if(n===5) this.L=v;
  }
  fetchByte(){ const b=this.rd(this.PC); this.PC=(this.PC+1)&0xffff; return b; }
  fetchWord(){ const lo=this.fetchByte(); const hi=this.fetchByte(); return lo|(hi<<8); }
  cond(cc){
    switch(cc){ case 0: return !this.Z; case 1: return this.Z; case 2: return !this.Cf; case 3: return this.Cf; case 4: return !this.Pv; case 5: return this.Pv; case 6: return !this.S; case 7: return this.S; }
    return false;
  }
  add8(a,b,carry){ const r=a+b+(carry?1:0); this.Z=(r&0xff)===0; this.S=r&0x80; this.Hf=((a&0xf)+(b&0xf)+(carry?1:0))>0xf; this.Pv = (((a^b^0) & ((a^r)&0x80))!==0) && false; // placeholder, fixed below
    // Pv for ADD: overflow if sign(a)==sign(b) and sign(r)!=sign(a)
    this.Pv = ((a<128)===(b<128)) && ((r&0x80)!==(a&0x80));
    this.Nf=false; this.Cf=r>0xff; return r&0xff; }
  sub8(a,b,carry){ const r=a-b-(carry?1:0); this.Z=(r&0xff)===0; this.S=r&0x80; this.Hf=((a&0xf)-(b&0xf)-(carry?1:0))<0; this.Pv=((a<128)!==(b<128)) && ((r&0x80)!==(a&0x80)); this.Nf=true; this.Cf=r<0; return r&0xff; }
  alu(op, v){ // op: 0 add,1 adc,2 sub,3 sbc,4 and,5 xor,6 or,7 cp
    switch(op){
      case 0: this.A=this.add8(this.A,v,0); break;
      case 1: this.A=this.add8(this.A,v,this.Cf?1:0); break;
      case 2: this.A=this.sub8(this.A,v,0); break;
      case 3: this.A=this.sub8(this.A,v,this.Cf?1:0); break;
      case 4: this.A&=v; this.Hf=true; this.Nf=false; this.Cf=false; this.setSZP(this.A); break;
      case 5: this.A^=v; this.Hf=false; this.Nf=false; this.Cf=false; this.setSZP(this.A); break;
      case 6: this.A|=v; this.Hf=false; this.Nf=false; this.Cf=false; this.setSZP(this.A); break;
      case 7: this.sub8(this.A,v,0); break; // discard result
    }
  }
  inc8(v){ const r=(v+1)&0xff; this.Z=r===0; this.S=r&0x80; this.Hf=((v&0xf)===0xf); this.Pv=r===0x76; this.Nf=false; return r; }
  dec8(v){ const r=(v-1)&0xff; this.Z=r===0; this.S=r&0x80; this.Hf=((v&0xf)===0); this.Pv=r===0x7f; this.Nf=true; return r; }
  add16(hl, v, isHl=true){ const r=hl+v; this.Hf=((hl&0xfff)+(v&0xfff))>0xfff; this.Nf=false; this.Cf=r>0xffff; return r&0xffff; }
  exec(op){
    // Fast paths for common opcodes
    if(op===0x00) return 4; // NOP
    if(op===0x76){ this.halted=true; return 4; } // HALT
    if(op===0xC9){ this.PC=this.pop(); return 10; }
    if(op===0xC3){ this.PC=this.fetchWord(); return 10; }
    if(op===0xCD){ const a=this.fetchWord(); this.push(this.PC); this.PC=a; return 17; }
    if(op===0xCB) return this.execCB(null);
    if(op===0xED) return this.execED();
    if(op===0xDD) return this.execIX('ix');
    if(op===0xFD) return this.execIX('iy');
    if(op===0xD3){ const p=this.fetchByte(); this.outP(p,this.A); return 11; }
    if(op===0xDB){ const p=this.fetchByte(); this.A=this.inP(p); return 11; }
    if(op===0xD9){ // EXX
      [this.B,this.B2]=[this.B2,this.B]; [this.C,this.C2]=[this.C2,this.C];
      [this.D,this.D2]=[this.D2,this.D]; [this.E,this.E2]=[this.E2,this.E];
      [this.H,this.H2]=[this.H2,this.H]; [this.L,this.L2]=[this.L2,this.L]; return 4;
    }
    if(op===0xE3){ // EX (SP),HL
      const a=this.SP; const lo=this.rd(a); const hi=this.rd((a+1)&0xffff);
      this.wr(a, this.L); this.wr((a+1)&0xffff, this.H);
      this.L=lo; this.H=hi; return 19;
    }
    if(op===0xE9){ this.PC=this.hl; return 4; }
    if(op===0xEB){ const t=this.de; this.de=this.hl; this.hl=t; return 4; }
    if(op===0xF3){ this.iff1=false; this.iff2=false; return 4; }
    if(op===0xFB){ this.iff1=true; this.iff2=true; return 4; }
    if(op===0xF9){ this.SP=this.hl; return 6; }
    if(op===0xF1){ this.af=this.pop(); return 10; }
    if(op===0xF5){ this.push(this.af); return 11; }
    if(op===0x08){ const t=this.af; this.af=this.af2; this.af2=t; return 4; }
    if(op===0xE1){ this.hl=this.pop(); return 10; }
    if(op===0xD1){ this.de=this.pop(); return 10; }
    if(op===0xC1){ this.bc=this.pop(); return 10; }
    if(op===0xE5){ this.push(this.hl); return 11; }
    if(op===0xD5){ this.push(this.de); return 11; }
    if(op===0xC5){ this.push(this.bc); return 11; }
    if(op===0x31){ this.SP=this.fetchWord(); return 10; }
    if(op===0x21){ this.hl=this.fetchWord(); return 10; }
    if(op===0x11){ this.de=this.fetchWord(); return 10; }
    if(op===0x01){ this.bc=this.fetchWord(); return 10; }
    if(op===0x3E){ this.A=this.fetchByte(); return 7; }
    if(op===0x06){ this.B=this.fetchByte(); return 7; }
    if(op===0x0E){ this.C=this.fetchByte(); return 7; }
    if(op===0x16){ this.D=this.fetchByte(); return 7; }
    if(op===0x1E){ this.E=this.fetchByte(); return 7; }
    if(op===0x26){ this.H=this.fetchByte(); return 7; }
    if(op===0x2E){ this.L=this.fetchByte(); return 7; }
    if(op===0x36){ this.wr(this.hl, this.fetchByte()); return 10; }
    if(op===0x32){ const a=this.fetchWord(); this.wr(a,this.A); return 13; }
    if(op===0x3A){ const a=this.fetchWord(); this.A=this.rd(a); return 13; }
    if(op===0x22){ const a=this.fetchWord(); this.wr(a,this.L); this.wr((a+1)&0xffff,this.H); return 20; }
    if(op===0x2A){ const a=this.fetchWord(); this.L=this.rd(a); this.H=this.rd((a+1)&0xffff); return 20; }
    if(op===0x23){ this.hl=(this.hl+1)&0xffff; return 6; }
    if(op===0x2B){ this.hl=(this.hl-1)&0xffff; return 6; }
    if(op===0x13){ this.de=(this.de+1)&0xffff; return 6; }
    if(op===0x1B){ this.de=(this.de-1)&0xffff; return 6; }
    if(op===0x03){ this.bc=(this.bc+1)&0xffff; return 6; }
    if(op===0x0B){ this.bc=(this.bc-1)&0xffff; return 6; }
    if(op===0x34){ this.wr(this.hl, this.inc8(this.rd(this.hl))); return 10; }
    if(op===0x35){ this.wr(this.hl, this.dec8(this.rd(this.hl))); return 10; }
    if(op===0x04){ this.B=this.inc8(this.B); return 4; }
    if(op===0x05){ this.B=this.dec8(this.B); return 4; }
    if(op===0x0C){ this.C=this.inc8(this.C); return 4; }
    if(op===0x0D){ this.C=this.dec8(this.C); return 4; }
    if(op===0x14){ this.D=this.inc8(this.D); return 4; }
    if(op===0x15){ this.D=this.dec8(this.D); return 4; }
    if(op===0x1C){ this.E=this.inc8(this.E); return 4; }
    if(op===0x1D){ this.E=this.dec8(this.E); return 4; }
    if(op===0x24){ this.H=this.inc8(this.H); return 4; }
    if(op===0x25){ this.H=this.dec8(this.H); return 4; }
    if(op===0x2C){ this.L=this.inc8(this.L); return 4; }
    if(op===0x2D){ this.L=this.dec8(this.L); return 4; }
    if(op===0x3C){ this.A=this.inc8(this.A); return 4; }
    if(op===0x3D){ this.A=this.dec8(this.A); return 4; }
    if(op===0x80+0 || false) {}
    // JR / DJNZ / JP cc / CALL cc / RET cc
    if(op===0x20 || op===0x28 || op===0x30 || op===0x38){ const cc=((op>>3)&3); const d=this.fetchByte(); if(this.cond(cc)){ this.PC=(this.PC + (d<128?d:d-256))&0xffff; return 12; } return 7; }
    if(op===0x18){ const d=this.fetchByte(); this.PC=(this.PC + (d<128?d:d-256))&0xffff; return 12; }
    if(op===0x10){ // DJNZ
      const d=this.fetchByte(); this.B=(this.B-1)&0xff;
      if(this.B!==0){ this.PC=(this.PC + (d<128?d:d-256))&0xffff; return 13; } return 8;
    }
    if((op&0xC7)===0xC7){ // JP cc / RET cc / CALL cc / RST
      const cc=(op>>3)&7; const kind=op&7;
      if(kind===3){ // JP cc
        const a=this.fetchWord(); if(this.cond(cc)){ this.PC=a; return 17; } return 10;
      }
      if(kind===0){ // RET cc
        if(this.cond(cc)){ this.PC=this.pop(); return 14; } return 11;
      }
      if(kind===1){ // CALL cc
        const a=this.fetchWord(); if(this.cond(cc)){ this.push(this.PC); this.PC=a; return 17; } return 10;
      }
      if(kind===7){ // RST
        this.push(this.PC); this.PC=cc*8; return 11;
      }
    }
    if((op&0xC7)===0xC6){ // ALU A, n
      const v=this.fetchByte(); this.alu((op>>3)&7, v); return 7;
    }
    // LD r,r' (40-7F except HALT)
    if((op&0xC0)===0x40){
      const dst=(op>>3)&7, src=op&7;
      if(dst===6) return 10; // handled below? dst (HL) case
      if(src===6){ this.setReg(dst, this.rd(this.hl), null, null); return 7; }
      this.setReg(dst, this.reg(src,null,null), null, null); return 4;
    }
    // INC/DEC (HL) already handled, ADD HL,rr / ADC HL,rr / SBC HL,rr
    if((op&0xCF)===0x09){ // ADD HL, rr (01,11,21,31)
      const rr=op&3; const v= rr===0? this.bc : rr===1? this.de : rr===2? this.hl : this.SP;
      this.hl=this.add16(this.hl, v); return 10;
    }
    // LD (BC),A / LD A,(BC) etc
    if(op===0x02){ this.wr(this.bc, this.A); return 7; }
    if(op===0x12){ this.wr(this.de, this.A); return 7; }
    if(op===0x0A){ this.A=this.rd(this.bc); return 7; }
    if(op===0x1A){ this.A=this.rd(this.de); return 7; }
    // IN (n) / OUT (n) etc handled via ED
    // Rotations / shifts on A
    if(op===0x07){ this.Cf=(this.A&0x80)!==0; this.A=((this.A<<1)|(this.A>>7))&0xff; this.Hf=false; this.Nf=false; this.Pv=false; this.Z=false; this.S=false; return 4; }
    if(op===0x0F){ this.Cf=(this.A&1)!==0; this.A=((this.A>>1)|(this.A<<7))&0xff; this.Hf=false; this.Nf=false; this.Pv=false; this.Z=false; this.S=false; return 4; }
    if(op===0x17){ const c=this.Cf; this.Cf=(this.A&0x80)!==0; this.A=((this.A<<1)|(c?1:0))&0xff; this.Hf=false; this.Nf=false; this.Pv=false; this.Z=false; this.S=false; return 4; }
    if(op===0x1F){ const c=this.Cf; this.Cf=(this.A&1)!==0; this.A=((this.A>>1)|(c?0x80:0))&0xff; this.Hf=false; this.Nf=false; this.Pv=false; this.Z=false; this.S=false; return 4; }
    if(op===0x27){ return this.daa(); }
    if(op===0x2F){ this.A=~this.A&0xff; this.Hf=true; this.Nf=true; return 4; }
    if(op===0x37){ this.Cf=true; this.Hf=false; this.Nf=false; return 4; }
    if(op===0x3F){ this.Cf=false; this.Hf=false; this.Nf=false; return 4; }
    if(op===0x2A || op===0x22) {}
    // LD (HL),r / LD r,(HL) already handled in LD r,r' except dst/src 6
    if((op&0xC0)===0x40 && ((op>>3)&7)===6){
      // LD (HL), r
      const src=op&7; this.wr(this.hl, this.reg(src,null,null)); return 7;
    }
    // ALU A, r (80-BF)
    if((op&0xC0)===0x80){
      const src=op&7; const v=this.reg(src,null,null);
      this.alu((op>>3)&7, v); return src===6?7:4;
    }
    // LD A,I / LD A,R / LD I,A / LD R,A / IM / etc via ED
    // Unknown / illegal
    console.warn('Unknown opcode', op.toString(16), 'at', (this.PC-1).toString(16));
    return 4;
  }
  daa(){
    let a=this.A, n=this.Nf, h=this.Hf, c=this.Cf;
    if(!n){
      if(h || (a&0xf)>9) a+=0x06;
      if(c || a>0x99){ a+=0x60; c=true; } else c=false;
    } else {
      if(h) a-=0x06;
      if(c) a-=0x60;
    }
    this.A=a&0xff; this.Hf=false; this.Z=this.A===0; this.S=(this.A&0x80)!==0; this.Pv=(this.A&0x80)!==0 ? false : (this.A===0); // approx Pv = parity
    // parity flag: Pv = even parity
    let bits=0; let v=this.A; while(v){ bits+=v&1; v>>=1; }
    this.Pv = (bits%2===0);
    this.Cf=c; return 4;
  }
  execCB(prefix){
    const op=this.fetchByte();
    if(prefix===null){
      // RLCA etc already? CB opcodes: 00-07 RLc, 08-0F RRc, 10-17 RLC, 18-1F RRC, 20-27 SL, 28-2F JR, 30-37 SLD, 38-3F SRL
      if(op<0x40){
        const dst=(op>>3)&7; const kind=op>>6; // 0: rotate/shift, 1: BIT, 2: RES, 3: SET
        if(kind===1){ // BIT
          const v=this.reg(dst,null,null); const bit=(op>>3)&7;
          this.Z=((v>>bit)&1)===0; this.Hf=true; this.Nf=false; this.S=false; this.Pv=((v>>bit)&1)!==0;
          return dst===6?12:8;
        }
        if(kind===2 || kind===3){
          let v=this.reg(dst,null,null); const bit=(op>>3)&7;
          if(kind===2) v&=~(1<<bit); else v|=(1<<bit);
          this.setReg(dst, v, null, null); return dst===6?20:16;
        }
        // shifts
        let v=this.reg(dst,null,null); let r, cf;
        switch(op>>3){
          case 0: cf=(v&0x80)!==0; r=((v<<1)|(v>>7))&0xff; break; // RLC
          case 1: cf=(v&1)!==0; r=((v>>1)|(v<<7))&0xff; break; // RRC
          case 2: cf=(v&0x80)!==0; r=((v<<1)|(this.Cf?1:0))&0xff; break; // RL
          case 3: cf=(v&1)!==0; r=((v>>1)|(this.Cf?0x80:0))&0xff; break; // RR
          case 4: cf=(v&0x80)!==0; r=(v<<1)&0xff; break; // SLA
          case 5: cf=(v&1)!==0; r=(v>>1)&0xff; break; // SRA
          case 6: cf=(v&1)!==0; r=((v>>1)|(v&1?0x80:0))&0xff; break; // SWAP? no, SLD? Actually 30-37 is BIT? Wait re-evaluate
          default: cf=false; r=v; break;
        }
        // Correct CB shift mapping: op bits 5-3 = 0..7
        // 0 RLC,1 RRC,2 RL,3 RR,4 SLA,5 SRA,6 SLD? Actually Z80 CB: 0 RLC,1 RRC,2 RL,3 RR,4 SLA,5 SRA,6 SLD,7 SRL
        // Our switch above used op>>3 which is correct for 0-7, but case 6 should be SLD (shift left double), case 7 SRL
        if((op>>3)===6){ cf=(v&0x80)!==0; r=((v<<1)|((v>>7)&1))&0xff; } // SLD approximation: actually SLD uses (HL) etc, for reg it's same as SLA with bit7 copied? Simplify to SLA
        if((op>>3)===7){ cf=(v&1)!==0; r=(v>>1)&0xff; }
        this.setReg(dst, r, null, null);
        this.Cf=cf; this.Hf=false; this.Nf=false; this.setSZP(r);
        return dst===6?20:8;
      }
      // 40-7F BIT, 80-BF RES, C0-FF SET
      const kind=(op>>6); const bit=(op>>3)&7; const dst=op&7;
      if(kind===1){
        const v=this.reg(dst,null,null); this.Z=((v>>bit)&1)===0; this.Hf=true; this.Nf=false; this.S=false; this.Pv=((v>>bit)&1)!==0; return dst===6?12:8;
      }
      let v=this.reg(dst,null,null);
      if(kind===2) v&=~(1<<bit); else v|=(1<<bit);
      this.setReg(dst, v, null, null); return dst===6?20:16;
    } else {
      // DD/FD CB: (IX+d) shifts etc. op is CB opcode with displacement before CB? Actually sequence is DD CB d op. In execIX we handle specially.
      return 4;
    }
  }
  execED(){
    const op=this.fetchByte();
    if(op===0x40) return 8; // RETN? Actually ED 40 is ??? No, ED 40 is ??? Wait ED 40-7F are OUT (C),r ; ED 40 is OUT (C),B
    if((op&0xC7)===0x40){ // OUT (C), r (40,47,4E,55,5C,63,6B,72,79,80,88,8F,96,9E,A5,AD,B4,BC)
      const r=op&7; const v=this.reg(r,null,null); this.outP(this.C, v); return 11;
    }
    if((op&0xC7)===0x41){ // IN r,(C)
      const r=(op>>3)&7; const v=this.inP(this.C); if(r!==6) this.setReg(r, v, null, null); else { /* (HL) not used */ }
      // flags: S,Z,Pv,H,N,C unaffected (C unchanged)
      this.S=(v&0x80)!==0; this.Z=v===0; this.Pv=false; { let bits=0, vv=v; while(vv){bits+=vv&1; vv>>=1;} this.Pv=(bits%2===0); }
      this.Hf=false; this.Nf=false; return 12;
    }
    switch(op){
      case 0x44: // NEG
        { const v=this.A; this.A=(-v)&0xff; this.Z=this.A===0; this.S=(this.A&0x80)!==0; this.Hf=(v&0xf)!==0; this.Pv=v===0x80; this.Nf=true; this.Cf=v!==0; return 8; }
      case 0x45: // RETN
        this.iff1=this.iff2; this.PC=this.pop(); return 14;
      case 0x4D: // RETI
        this.iff1=this.iff2; this.PC=this.pop(); return 14;
      case 0x47: // LD I,A
        this.I=this.A; return 7;
      case 0x4F: // LD R,A
        this.R=this.A; return 7;
      case 0x57: // LD A,I
        this.A=this.I; this.Z=false; this.Hf=false; this.Nf=false; this.Pv=this.iff2; this.S=false; return 9;
      case 0x5F: // LD A,R
        this.A=this.R; this.Z=false; this.Hf=false; this.Nf=false; this.Pv=this.iff2; this.S=false; return 9;
      case 0x59: // LD I,A? actually ED 59 = LD I,A? No, ED 47 is LD I,A, ED 57 is LD A,I. ED 59 is ??? Wait: ED 47 LD I,A, ED 4F LD R,A, ED 57 LD A,I, ED 5F LD A,R, ED 67 RRD, ED 6F RLD, ED A7 ???, ED AF ???, ED B7 ???, ED AF ???.
        break;
      case 0x67: // RRD
        { const mem=this.rd(this.hl); const lo=this.A&0xf; this.A=(this.A&0xf0)|((mem&0xf0)>>4); this.wr(this.hl, ((mem<<4)&0xf0)|lo); this.Hf=false; this.Nf=false; return 19; }
      case 0x6F: // RLD
        { const mem=this.rd(this.hl); const hi=this.A&0xf; this.A=(this.A&0x0f)|((mem&0x0f)<<4); this.wr(this.hl, ((mem>>4)&0xf)|((hi<<4)&0xf0)); this.Hf=false; this.Nf=false; return 19; }
      case 0xA0: // LDI
        { this.wr(this.de, this.rd(this.hl)); this.hl=(this.hl+1)&0xffff; this.de=(this.de+1)&0xffff; this.bc=(this.bc-1)&0xffff; this.Hf=false; this.Nf=false; this.Pv=this.bc!==0; return 16; }
      case 0xA1: // CPI
        { const v=this.rd(this.hl); const r=this.A-v; this.Hf=((this.A&0xf)-(v&0xf))<0; this.Nf=true; this.bc=(this.bc-1)&0xffff; this.Pv=this.bc!==0; this.Z=(r&0xff)===0; this.hl=(this.hl+1)&0xffff; return 16; }
      case 0xA2: // LDD
        { this.wr(this.de, this.rd(this.hl)); this.hl=(this.hl-1)&0xffff; this.de=(this.de-1)&0xffff; this.bc=(this.bc-1)&0xffff; this.Hf=false; this.Nf=false; this.Pv=this.bc!==0; return 16; }
      case 0xA3: // LDIR
        { let c=16; while(true){ this.wr(this.de, this.rd(this.hl)); this.hl=(this.hl+1)&0xffff; this.de=(this.de+1)&0xffff; this.bc=(this.bc-1)&0xffff; this.Hf=false; this.Nf=false; this.Pv=this.bc!==0; c+=21; if(this.bc===0) break; } return c; }
      case 0xA4: // CPIR single
        { const v=this.rd(this.hl); const r=this.A-v; this.Hf=((this.A&0xf)-(v&0xf))<0; this.Nf=true; this.bc=(this.bc-1)&0xffff; this.Pv=this.bc!==0; this.Z=(r&0xff)===0; this.hl=(this.hl+1)&0xffff; return 16; }
      case 0xA5: // ??? ED A5 is ??? Actually ED A5 is ??? - fallthrough to generic?
        break;
      case 0xA8: // LDI? No, ED A8 is ??? - Actually ED A0-A3 are LDI,CP I,LDD,LDDR, ED A4 is ??? Wait check: ED A0 LDI, A1 CPI, A2 LDD, A3 LDDR, A4 ??? Hmm our mapping above is off by one. Z80 block: ED A0 LDI, ED A1 CPI, ED A2 LDD, ED A3 LDDR, ED A4 ??? No, ED A4 is ??? Let's correct: Actually ED A0 LDI, ED A1 CPI, ED A2 LDD, ED A3 LDDR, ED A4 ??? - I think ED A4 is ???, ED A5 ???, ED A6 ???, ED A7 ???, ED A8 ???, ED A9 ???, ED AA ???, ED AB ???, ED AC ???, ED AD ???, ED AE ???, ED AF ???, ED B0 LDI? Hmm.
        break;
    }
    // Block transfer / search / fill / input - correct ED A0-B7 mapping
    if(op>=0xA0 && op<=0xB7){
      // Use standard mapping:
      const map={0xA0:'LDI',0xA1:'CPI',0xA2:'LDD',0xA3:'LDDR',0xA4:'LDI? ',0xA5:'?',0xA6:'?',0xA7:'?',0xA8:'?',0xA9:'?',0xAA:'?',0xAB:'?',0xAC:'?',0xAD:'?',0xAE:'?',0xAF:'?',0xB0:'LDI',0xB1:'CPI',0xB2:'LDD',0xB3:'LDDR',0xB4:'?',0xB5:'?',0xB6:'?',0xB7:'?'};
      // The correct Z80 ED block opcodes are: A0 LDI, A1 CPI, A2 LDD, A3 LDDR, A4 ??? Actually I recall ED A0-B7 are: A0 LDI, A1 CPI, A2 LDD, A3 LDDR, A4 ???, ... B0 LDIR, B1 CPIR, B2 LDDR, B3 ???, B0-B3 are LDIR/CPIR etc. Wait: ED B0 is LDIR, ED B1 is CPIR, ED B2 is LDDR, ED B3 is ??? No, ED B3 is ??? Let's use known: LDI=A0, CPI=A1, LDD=A2, LDDR=A3, LDIR=B0, CPIR=B1, LDDR? Hmm LDDR should be A3 and B2? Actually LDDR is ED B2, LDIR is ED B0, CPI is ED A1, CPIR is ED B1, LDI is ED A0, LDD is ED A2. And ED A3, B3 are ??? - I think ED A3 is ???, ED B3 is ???.
      // To avoid confusion, handle explicitly below and return if handled.
      if(op===0xA0 || op===0xA2 || op===0xB0 || op===0xB2){
        const isLDIR = (op===0xB0); const isLDDR = (op===0xB2);
        const delta = isLDDR ? -1 : 1;
        let c=16; let first=true;
        while(true){
          this.wr(this.de, this.rd(this.hl));
          this.hl=(this.hl+delta)&0xffff; this.de=(this.de+delta)&0xffff; this.bc=(this.bc-1)&0xffff;
          this.Hf=false; this.Nf=false; this.Pv=this.bc!==0;
          c+= (first?5:21); first=false;
          if(this.bc===0) break;
          if(!isLDIR && !isLDDR) break;
        }
        return c;
      }
      if(op===0xA1 || op===0xB1){
        const isCPIR=(op===0xB1); let c=16; let first=true;
        while(true){
          const v=this.rd(this.hl); const r=this.A-v;
          this.Hf=((this.A&0xf)-(v&0xf))<0; this.Nf=true; this.bc=(this.bc-1)&0xffff; this.Pv=this.bc!==0; this.Z=(r&0xff)===0;
          this.hl=(this.hl+1)&0xffff;
          c+= first?5:21; first=false;
          if(this.bc===0 || (r&0xff)===0) break;
          if(!isCPIR) break;
        }
        return c;
      }
      if(op===0xA3){ // LDDR? Actually A3 is ??? - treat as LDDR single
        this.wr(this.de, this.rd(this.hl)); this.hl=(this.hl-1)&0xffff; this.de=(this.de-1)&0xffff; this.bc=(this.bc-1)&0xffff; this.Hf=false; this.Nf=false; this.Pv=this.bc!==0; return 16;
      }
      if(op===0xB3){ // ??? - treat as LDDR? Actually B3 is ??? 
        this.wr(this.de, this.rd(this.hl)); this.hl=(this.hl-1)&0xffff; this.de=(this.de-1)&0xffff; this.bc=(this.bc-1)&0xffff; this.Hf=false; this.Nf=false; this.Pv=this.bc!==0; return 16;
      }
      // INI / OUTI / IND / OUTD / INIR / OUTIR / INDR / OUTDR
      if(op===0xA7 || op===0xAF || op===0xB7 || op===0xBF){
        // INI / OUTI single
        const isIN = (op===0xA7 || op===0xAF);
        const isRepeat = (op===0xAF || op===0xBF);
        let c=16; let first=true;
        while(true){
          const port=this.C; const val=this.inP(port);
          if(isIN){ this.wr(this.hl, val); this.B=(this.B+1)&0xff; this.hl=(this.hl+1)&0xffff; }
          else { this.outP(port, this.rd(this.hl)); this.B=(this.B-1)&0xff; this.hl=(this.hl-1)&0xffff; }
          // flags approx
          this.Hf=false; this.Nf=false; this.Pv=false; this.Z=this.B===0; this.S=(this.B&0x80)!==0;
          c+= first?5:21; first=false;
          if(!isRepeat || this.B===0) break;
        }
        return c;
      }
      if(op===0xA9 || op===0xB9){ // IND / OUTD
        const isIN=(op===0xA9); const v=this.inP(this.C);
        if(isIN){ this.wr(this.hl, v); this.B=(this.B+1)&0xff; this.hl=(this.hl-1)&0xffff; }
        else { this.outP(this.C, this.rd(this.hl)); this.B=(this.B-1)&0xff; this.hl=(this.hl-1)&0xffff; }
        return 16;
      }
      if(op===0xB9 || op===0xBB){ // OUTIR / OUTDR handled above? B9 is OUTD, BB is OUTDR
        if(op===0xBB){ let c=16; while(true){ this.outP(this.C, this.rd(this.hl)); this.B=(this.B-1)&0xff; this.hl=(this.hl-1)&0xffff; c+=21; if(this.B===0) break; } return c; }
      }
    }
    if(op===0xA8 || op===0xB8){ // ??? ED A8 is ???, B8 is ??? - these are ??? - treat as ??? 
      // ED A8 = ???, ED B8 = ??? - actually ED A8 is ???, ignore
      return 16;
    }
    if(op===0xAA || op===0xBA){ // ??? 
      return 16;
    }
    if(op===0xAB || op===0xBB){
      // handled above
      return 16;
    }
    if(op===0xAC || op===0xBC){ // ??? 
      return 16;
    }
    if(op===0xAD || op===0xBD){ return 16; }
    if(op===0xAE || op===0xBE){ return 16; }
    // ADC HL,rr / SBC HL,rr (4A,5A,6A,7A,52,62,72,7A? actually ED 4A ADC HL,BC etc.)
    if((op&0xCF)===0x4A){ // ADC HL,rr
      const rr=(op>>4)&3; const v= rr===0? this.bc : rr===1? this.de : rr===2? this.hl : this.SP;
      const r=this.hl+v+(this.Cf?1:0);
      this.Hf=((this.hl&0xfff)+(v&0xfff)+(this.Cf?1:0))>0xfff;
      this.Cf=r>0xffff; this.Pv=(((this.hl^r)&(v^r)&0x8000)!==0); this.Nf=false; this.setSZP(r&0xffff); this.S=(r&0x8000)!==0; this.Z=(r&0xffff)===0;
      this.hl=r&0xffff; return 15;
    }
    if((op&0xCF)===0x52){ // SBC HL,rr
      const rr=(op>>4)&3; const v= rr===0? this.bc : rr===1? this.de : rr===2? this.hl : this.SP;
      const r=this.hl-v-(this.Cf?1:0);
      this.Hf=((this.hl&0xf)-(v&0xf)-(this.Cf?1:0))<0;
      this.Cf=r<0; this.Pv=(((this.hl^v)&(this.hl^r)&0x8000)!==0); this.Nf=true; this.setSZP(r&0xffff); this.S=(r&0x8000)!==0; this.Z=(r&0xffff)===0;
      this.hl=r&0xffff; return 15;
    }
    // IM
    if(op===0x46 || op===0x56 || op===0x66 || op===0x76){ this.im = op===0x46?0: op===0x56?1:2; return 8; }
    // EX (SP), HL etc via ED? No
    // Unknown ED
    // console.warn('Unknown ED opcode', op.toString(16));
    return 8;
  }
  execIX(prefix){
    const op=this.fetchByte();
    if(op===0xCB){
      // DD CB d CBop : displacement first, then CB opcode
      const d=this.fetchByte(); const cbop=this.fetchByte();
      const addr=( (prefix==='ix'? this.IX : this.IY) + (d<128?d:d-256) ) & 0xffff;
      // cbop handling for (addr)
      const kind=cbop>>6; const bit=(cbop>>3)&7;
      if(kind===1){ const v=this.rd(addr); this.Z=((v>>bit)&1)===0; this.Hf=true; this.Nf=false; this.S=false; this.Pv=((v>>bit)&1)!==0; return 23; }
      if(kind===2 || kind===3){ let v=this.rd(addr); if(kind===2) v&=~(1<<bit); else v|=(1<<bit); this.wr(addr,v); return 23; }
      // shifts on (addr)
      let v=this.rd(addr); let r, cf;
      switch(cbop>>3){
        case 0: cf=(v&0x80)!==0; r=((v<<1)|(v>>7))&0xff; break;
        case 1: cf=(v&1)!==0; r=((v>>1)|(v<<7))&0xff; break;
        case 2: cf=(v&0x80)!==0; r=((v<<1)|(this.Cf?1:0))&0xff; break;
        case 3: cf=(v&1)!==0; r=((v>>1)|(this.Cf?0x80:0))&0xff; break;
        case 4: cf=(v&0x80)!==0; r=(v<<1)&0xff; break;
        case 5: cf=(v&1)!==0; r=(v>>1)&0xff; break;
        case 6: cf=(v&0x80)!==0; r=((v<<1)|((v>>7)&1))&0xff; break;
        case 7: cf=(v&1)!==0; r=(v>>1)&0xff; break;
        default: r=v; cf=false;
      }
      this.wr(addr, r); this.Cf=cf; this.Hf=false; this.Nf=false; this.setSZP(r); return 23;
    }
    // Map opcodes that use HL -> IX/IY, others same as normal except H/L regs become IX/IY high/low? Actually DD/FD prefix: most opcodes unchanged except those involving HL become IX/IY, and (HL) becomes (IX+d).
    const isIX = (prefix==='ix');
    const base = isIX? 'ix':'iy';
    if(op===0x21){ if(isIX) this.IX=this.fetchWord(); else this.IY=this.fetchWord(); return 14; }
    if(op===0x22){ const a=this.fetchWord(); if(isIX){ this.wr(a, this.IX&0xff); this.wr((a+1)&0xffff, this.IX>>8);} else { this.wr(a, this.IY&0xff); this.wr((a+1)&0xffff, this.IY>>8);} return 20; }
    if(op===0x2A){ const a=this.fetchWord(); if(isIX) this.IX=this.rd(a)|((this.rd((a+1)&0xffff))<<8); else this.IY=this.rd(a)|((this.rd((a+1)&0xffff))<<8); return 20; }
    if(op===0x23){ if(isIX) this.IX=(this.IX+1)&0xffff; else this.IY=(this.IY+1)&0xffff; return 10; }
    if(op===0x2B){ if(isIX) this.IX=(this.IX-1)&0xffff; else this.IY=(this.IY-1)&0xffff; return 10; }
    if(op===0xE1){ if(isIX) this.IX=this.pop(); else this.IY=this.pop(); return 14; }
    if(op===0xE5){ if(isIX) this.push(this.IX); else this.push(this.IY); return 15; }
    if(op===0xE3){ const a=this.SP; const lo=this.rd(a); const hi=this.rd((a+1)&0xffff); if(isIX){ this.wr(a, this.IX&0xff); this.wr((a+1)&0xffff, this.IX>>8); this.IX=lo|(hi<<8);} else { this.wr(a, this.IY&0xff); this.wr((a+1)&0xffff, this.IY>>8); this.IY=lo|(hi<<8);} return 23; }
    if(op===0xE9){ if(isIX) this.PC=this.IX; else this.PC=this.IY; return 8; }
    if(op===0xF9){ if(isIX) this.SP=this.IX; else this.SP=this.IY; return 10; }
    if(op===0x34){ const d=this.fetchByte(); const addr=((isIX?this.IX:this.IY)+(d<128?d:d-256))&0xffff; this.wr(addr, this.inc8(this.rd(addr))); return 23; }
    if(op===0x35){ const d=this.fetchByte(); const addr=((isIX?this.IX:this.IY)+(d<128?d:d-256))&0xffff; this.wr(addr, this.dec8(this.rd(addr))); return 23; }
    if(op===0x36){ const d=this.fetchByte(); const addr=((isIX?this.IX:this.IY)+(d<128?d:d-256))&0xffff; this.wr(addr, this.fetchByte()); return 19; }
    if((op&0xC0)===0x40){ // LD r, (IX+d) or LD (IX+d), r ; H/L regs are invalid in IX mode (they are ignored? actually DD 24 etc are INC H? No, DD 24 is INC IXh, DD 25 DEC IXh, DD 26 LD IXh,n, DD 2E LD IXl,n, DD 66 LD B,(IX+d), etc.)
      const dst=(op>>3)&7, src=op&7;
      if(dst===4){ // LD H, r -> LD IXh, r (if r !=6)
        if(src===6){ const d=this.fetchByte(); const addr=((isIX?this.IX:this.IY)+(d<128?d:d-256))&0xffff; if(isIX) this.IX=(this.IX&0x00ff)|((this.rd(addr)&0xff)<<8); else this.IY=(this.IY&0x00ff)|((this.rd(addr)&0xff)<<8); return 19; }
        const v=this.reg(src,null,null); if(isIX) this.IX=(this.IX&0x00ff)|(v<<8); else this.IY=(this.IY&0x00ff)|(v<<8); return 8;
      }
      if(dst===5){ // LD L, r
        if(src===6){ const d=this.fetchByte(); const addr=((isIX?this.IX:this.IY)+(d<128?d:d-256))&0xffff; if(isIX) this.IX=(this.IX&0xff00)|(this.rd(addr)&0xff); else this.IY=(this.IY&0xff00)|(this.rd(addr)&0xff); return 19; }
        const v=this.reg(src,null,null); if(isIX) this.IX=(this.IX&0xff00)|(v&0xff); else this.IY=(this.IY&0xff00)|(v&0xff); return 8;
      }
      if(src===4 || src===5){ // LD r, H/L -> LD r, IXh/IXl
        const v = src===4 ? ((isIX?this.IX:this.IY)>>8) : ((isIX?this.IX:this.IY)&0xff);
        if(dst===6){ const d=this.fetchByte(); const addr=((isIX?this.IX:this.IY)+(d<128?d:d-256))&0xffff; this.wr(addr, v); return 19; }
        this.setReg(dst, v, null, null); return 8;
      }
      if(dst===6){ // LD (IX+d), r
        const d=this.fetchByte(); const addr=((isIX?this.IX:this.IY)+(d<128?d:d-256))&0xffff; this.wr(addr, this.reg(src,null,null)); return 19;
      }
      if(src===6){ // LD r, (IX+d)
        const d=this.fetchByte(); const addr=((isIX?this.IX:this.IY)+(d<128?d:d-256))&0xffff; this.setReg(dst, this.rd(addr), null, null); return 19;
      }
      // normal LD r,r'
      this.setReg(dst, this.reg(src,null,null), null, null); return 4;
    }
    if((op&0xC0)===0x80){ // ALU A, (IX+d) or r
      const src=op&7; if(src===6){ const d=this.fetchByte(); const addr=((isIX?this.IX:this.IY)+(d<128?d:d-256))&0xffff; this.alu((op>>3)&7, this.rd(addr)); return 19; }
      this.alu((op>>3)&7, this.reg(src,null,null)); return 4;
    }
    if((op&0xCF)===0x09){ // ADD IX, rr
      const rr=op&3; const v= rr===0? this.bc : rr===1? this.de : rr===2? (isIX?this.IX:this.IY) : this.SP;
      const old=isIX?this.IX:this.IY; const r=old+v; this.Hf=((old&0xfff)+(v&0xfff))>0xfff; this.Nf=false; this.Cf=r>0xffff;
      if(isIX) this.IX=r&0xffff; else this.IY=r&0xffff; return 15;
    }
    if(op===0x04){ this.B=this.inc8(this.B); return 4; } // etc fallthrough to normal for non-HL opcodes? Simplify: for INC/DEC H/L, handle IXh/IXl
    if(op===0x24){ if(isIX) this.IX=(this.IX&0x00ff)|(((this.IX>>8)+1)&0xff)<<8; else this.IY=(this.IY&0x00ff)|(((this.IY>>8)+1)&0xff)<<8; // need flags - approximate, set flags via inc8
      const hi=(isIX?this.IX:this.IY)>>8; const r=this.inc8(hi); if(isIX) this.IX=(this.IX&0x00ff)|(r<<8); else this.IY=(this.IY&0x00ff)|(r<<8); return 8; }
    if(op===0x25){ const hi=(isIX?this.IX:this.IY)>>8; const r=this.dec8(hi); if(isIX) this.IX=(this.IX&0x00ff)|(r<<8); else this.IY=(this.IY&0x00ff)|(r<<8); return 8; }
    if(op===0x26){ const v=this.fetchByte(); const r=this.inc8(v); if(isIX) this.IX=(this.IX&0x00ff)|(v<<8); else this.IY=(this.IY&0x00ff)|(v<<8); return 8; }
    if(op===0x2E){ const v=this.fetchByte(); if(isIX) this.IX=(this.IX&0xff00)|(v&0xff); else this.IY=(this.IY&0xff00)|(v&0xff); return 8; }
    if(op===0x2C){ const lo=(isIX?this.IX:this.IY)&0xff; const r=this.inc8(lo); if(isIX) this.IX=(this.IX&0xff00)|r; else this.IY=(this.IY&0xff00)|r; return 8; }
    if(op===0x2D){ const lo=(isIX?this.IX:this.IY)&0xff; const r=this.dec8(lo); if(isIX) this.IX=(this.IX&0xff00)|r; else this.IY=(this.IY&0xff00)|r; return 8; }
    // Fallback: execute as normal opcode (for e.g. LD A,n, JR, etc.) by calling exec with op but avoiding infinite recursion for HL ops already handled.
    // Use a flag to prevent re-entering execIX for DD/FD/CB/ED
    if(op===0xDD || op===0xFD || op===0xCB || op===0xED){ return 4; } // should not happen (already handled CB, ED is separate)
    return this.exec(op);
  }
}

// ---------- PSG ----------
class PSG {
  constructor(machine){ this.m=machine; this.regs=new Uint8Array(16); this.latch=0; this.phase=[0,0,0]; this.noiseState=0x1; this.envPhase=0; this.envCounter=0; this.envLevel=0; this.envDir=1; }
  writeControl(v){
    if(v&0x80) this.latch=v&0x0f;
    else this.writeReg(this.latch, v);
  }
  writeReg(r,v){
    this.regs[r]=v;
    if(r===13){ /* envelope shape reset */ this.envCounter=0; this.envPhase=0; this.envLevel=0; this.envDir=1; }
    if(r===6){ this.noiseState=0x1; }
  }
  readData(){ return this.regs[this.latch]; }
  readControl(){ return 0x00; } // status: bit0 ??? (no cassette)
  // Generate one sample at 44100 Hz, return -1..1
  sample(){
    // tone frequencies
    const freqs=[ this.period(0,1), this.period(2,3), this.period(4,5) ];
    const mixer=this.regs[7];
    let out=0;
    for(let ch=0; ch<3; ch++){
      const toneOff = (mixer>>ch)&1;
      const noiseOff = (mixer>>(ch+3))&1;
      let v=0;
      if(!toneOff){
        this.phase[ch] += freqs[ch] / 44100 * 2; // phase in cycles? Use square: if phase <1 then high else low
        if(this.phase[ch]>=2) this.phase[ch]-=2;
        v = (this.phase[ch]<1)?1:-1;
      }
      if(noiseOff===0 && ch===0){ /* noise handled below separately? Actually noise is shared, but mixer bit3 is noise for all channels? In AY, noise is per channel via bits 3-5 */ }
      // volume
      let vol;
      const volReg=this.regs[8+ch];
      if(volReg&0x10){
        // envelope
        vol = this.envelopeLevel();
      } else {
        vol = volReg & 0x0f;
      }
      // Apply tone/noise gating: if tone off and noise on, use noise; if both off, use tone? Actually AY: if tone disabled (bit=1) and noise disabled, output = ??? Simplify: if toneOff && !noiseOff, use noise; else if toneOff, v=0; else use tone v (noise ignored if tone on? approximate)
      if(toneOff){
        if(noiseOff) v=0;
        else {
          // noise bit
          const nb=this.noiseBit();
          v = nb?1:-1;
        }
      }
      out += v * vol / 15;
    }
    // envelope advance (simplified: every sample, advance counter based on period)
    this.advanceEnvelope();
    return out/3 * 0.5;
  }
  period(lo,hi){ const p=this.regs[lo] | ((this.regs[hi]&0x0f)<<8); return p===0? 1 : 1773447 / (p*2); } // approx AY clock 1.773 MHz, period = clock/(16*p) ??? square freq = clock/(16*p) for AY? Use 1773447/(p*16) ??? Let's use: freq = 1773447 / (p*16) ??? That gives lower freq. Actually AY tone freq = clock / (32 * period) ??? Hmm use clock/(16*period) gives typical.
  noiseBit(){
    // LFSR 17-bit, taps 0,5
    const nb = (this.noiseState & 1) ? -1 : 1;
    // shift every period of noise
    const period=this.regs[6]===0?1:this.regs[6];
    // advance noise state every sample divided by period - approximate: advance if random? Simplify: advance every (period) samples - use a counter
    if(!this.noiseCounter) this.noiseCounter=0;
    this.noiseCounter++;
    if(this.noiseCounter>=period){
      this.noiseCounter=0;
      const fb = ((this.noiseState & 1) ^ ((this.noiseState>>5)&1)) & 1;
      this.noiseState = ((this.noiseState>>1) | (fb<<16)) & 0x1ffff;
      if(this.noiseState===0) this.noiseState=1;
    }
    return nb;
  }
  envelopeLevel(){
    // shape bits: 0 alternate,1 attack,2 hold,3 decay
    const shape=this.regs[13];
    return this.envLevel;
  }
  advanceEnvelope(){
    const period = this.regs[11] | (this.regs[12]<<8);
    if(period===0) return;
    // Advance every period samples at 44100? Envelope period is in AY clock cycles, convert approx: samples per period = period * 16 / (44100/1773447) ??? Simplify: use period/4 samples
    if(!this.envCounter) this.envCounter=0;
    this.envCounter++;
    if(this.envCounter < Math.max(1, period/8)) return;
    this.envCounter=0;
    const shape=this.regs[13];
    const attack = (shape>>1)&1, hold=(shape>>2)&1, decay=(shape>>3)&1, alt=shape&1;
    if(attack){
      if(this.envLevel<15) this.envLevel++; else {
        if(hold) { /* stay */ } else if(decay) { this.envLevel=0; }
      }
      // if reached max and decay, reset? simplified
      if(this.envLevel>=15 && !hold && decay) this.envLevel=0;
      if(this.envLevel>=15 && alt) this.envDir=-1;
    } else {
      if(this.envLevel>0) this.envLevel--; else {
        if(hold) { /* stay 0 */ } else if(decay) this.envLevel=15;
      }
    }
    if(alt && this.envLevel===0 && !attack) this.envDir=1;
    if(this.envDir<0 && this.envLevel>0) this.envLevel--;
  }
}

// ---------- VDP ----------
class VDP {
  constructor(machine){
    this.m=machine;
    this.vram=new Uint8Array(0x4000);
    this.regs=new Uint8Array(11);
    this.latchLow=0; this.address=0; this.autoInc=false; this.regLatch=false; this.regValue=0;
    this.status=0; this.vIntPending=false; this.hIntPending=false;
    this.frameCount=0; this.line=0; this.cyclesInLine=0;
    this.palette=[[0,0,0],[0,0,168],[0,168,0],[0,168,168],[168,0,0],[168,0,168],[168,168,0],[168,168,168],[84,84,84],[84,84,255],[84,255,84],[84,255,255],[255,84,84],[255,84,255],[255,255,84],[255,255,255]];
    this.imageData=null;
  }
  writeControl(v){
    if(!this.regLatch){
      this.latchLow=v; this.regLatch=true;
    } else {
      this.regLatch=false;
      if(v&0x80){
        const reg=v&0x1f; const val=v&0x7f; this.regs[reg]=val;
        if(reg>=0 && reg<=10){ /* store */ }
      } else {
        this.address=((v&0x3f)<<8)|this.latchLow;
        this.autoInc=(v&0x40)!==0;
      }
    }
  }
  writeData(v){
    this.vram[this.address & 0x3fff]=v;
    if(this.autoInc) this.address=(this.address+1)&0x3fff;
  }
  readData(){
    const v=this.vram[this.address & 0x3fff];
    if(this.autoInc) this.address=(this.address+1)&0x3fff;
    return v;
  }
  readStatus(){
    const s=this.status;
    this.status &= ~0x80; // clear V int flag
    this.vIntPending=false;
    this.regLatch=false;
    return s;
  }
  readStatusA8(){ this.regLatch=false; return this.status; } // A8 read: does not clear V flag, but resets control latch
  // Rendering
  render(ctx, width, height){
    // Use offscreen canvas ImageData
    if(!this.imageData || this.imageData.width!==256){
      const c=document.createElement('canvas'); c.width=256; c.height=212;
      this.renderCanvas=c; this.ctx=c.getContext('2d'); this.imageData=this.ctx.createImageData(256,212);
    }
    const data=this.imageData.data;
    const mode = this.regs[1];
    const displayOn = (this.regs[0]&0x40)!==0;
    const borderColor=this.palette[this.regs[7]&0xf];
    // Fill border
    for(let i=0;i<data.length;i+=4){ data[i]=borderColor[0]; data[i+1]=borderColor[1]; data[i+2]=borderColor[2]; data[i+3]=255; }
    if(!displayOn){
      ctx.putImageData(this.imageData,0,0); return;
    }
    const isText = (mode&0x80)!==0;
    const isG1 = (mode&0x80)===0 && (mode&0x04)!==0 && (mode&0x01)!==0; // mode bits: 7=text, 3,1 = G1?
    // TMS9928 mode decode: Reg1 bits: 7 text, 6 magnification (sprites?), 5 priority, 4 X flip, 3 G1, 2 zoom?, 1 G1?, 0 ??? Actually standard:
    // Text if bit7=1
    // Graphics1 if bit7=0, bit3=1, bit1=1? Wait check: Reg1: bit7 text, bit6 sprite magnification, bit5 sprite priority, bit4 sprite X flip, bit3 = ???, bit1 = ???
    // Common: G1: bit7=0, bit3=1, bit1=0? Let's use known: mode 0x0E = G1? MSX BIOS sets Reg1 to 0x0E for G1? Actually MSX screen 1 (graphics1) Reg1 = 0x0E? Screen 2 (graphics2) Reg1 = 0x06? Screen 0 text Reg1 = 0x80+0xE0? Hmm.
    // Use decoding from datasheet memory:
    // bit7=1 => Text
    // bit7=0, bit3=1 => Graphics1 (if bit1=1? ) else Graphics2?
    // Simpler: if bit7 => text, else if (mode & 0x0E) === 0x0E or (mode&0x06)===0x06 ??? Let's use: G1 if (mode & 0x04) && (mode & 0x02) ??? 
    // Known values: G1 register1 = 0x0E (00001110), G2 register1 = 0x06 (00000110), Text = 0xA0+? Actually text mode Reg1 = 0x80 | 0x40? = 0xC0? Hmm.
    // Decode: bit3 (0x08) = 1 for G1, bit1 (0x02) = 1 for both G1 and G2? G1 has bit3=1, bit1=1? G2 has bit3=0, bit1=1.
    let gfxMode;
    if(isText) gfxMode='text';
    else if(mode & 0x08) gfxMode='g1'; // bit3
    else gfxMode='g2';
    // Actually G1 example 0x0E = 00001110 bit3=1, bit1=1, bit2=1, bit0=0. G2 0x06 = 00000110 bit3=0, bit1=1, bit2=1. So bit3 distinguishes.
    const nameTable = (this.regs[2]&0x0f)<<10;
    const colorTable = (this.regs[3]&0x0f)<<10; // for text/g1: color table base? Text color table is (reg3 &0x0f)<<10, G1 color table is (reg3 &0x07)<<10? Use &0x07 for g1, &0x0f for text? Mask as per datasheet: G1 color base = (reg3 & 0x07) <<10, G2 pattern? Actually G2 color is pattern-based.
    const patternTable = (this.regs[4]&0x01)<<12;
    const spriteAttr = (this.regs[5]&0x7f)<<7;
    const spritePattern = (this.regs[6]&0x01)<<11;
    const xScroll = this.regs[8]; const yScroll = this.regs[9];
    const spriteSize = (this.regs[0]&0x02)?16:8;
    const spriteMag = (mode&0x40)?2:1;
    // Rows/cols
    let cols, rows;
    if(gfxMode==='text'){ cols=40; rows=24; }
    else if(gfxMode==='g1'){ cols=32; rows=24; }
    else { cols=32; rows=24; } // G2 also 32x24 cells, each 8px, but patterns are 8px wide with 4 subcolors? Wait G2 cell is 8px wide, 8px high, pattern 8 bytes.
    // For G2, some references say name table 64x48? No, that's for 8x8 with 4px subpatterns? Actually MSX G2 is 64x48 cells of 4x4? Let's check: MSX screen 2 is 256x192, 64 columns of 4 pixels, 48 rows of 4 pixels, pattern is 8x8 divided into 4 quadrants. Hmm!
    // Important: Graphics2 in MSX is NOT 32x24 8x8 cells. It is 64x48 cells, each cell is 4x4 pixels, pattern is 8x8, color table is per pattern (8 bytes). Name table entry corresponds to a pattern, and the 4x4 cell uses one quadrant of the pattern.
    // So rendering G2 needs special handling: screen width 256, height 192, name table is 64 wide, 48 high, each entry is pattern number, pixel (x,y) -> cellX=x>>2, cellY=y>>2, subX=x&3, subY=y&3, pattern row = (subY + (cellY&1)*4), pattern col = subX + (cellX&1)*4, pattern index = name[cellY*64+cellX], color byte = patternColor[patternIndex*8 + patternRow], pixel color = color byte bit (patternBit?) Wait pattern bit is from pattern generator byte at patternRow, bit (7 - patternCol). Then color = patternBit ? colorByte&0x0f : (colorByte>>4)&0x0f.
    if(gfxMode==='g2'){
      const h=192;
      for(let y=0;y<h;y++){
        let row = y + yScroll; // yScroll in G2? Actually Y scroll is applied in 4px units? For G2, Y scroll is 0-255, but screen is 192, scroll wraps? Use yScroll as pixel offset, modulo 192?
        // MSX Y scroll for G2 is in pixels, but hardware wraps at 192? Simplify: use yScroll % 192, and row = (y + yScroll) % 192
        row = (y + yScroll) % 192;
        const cellY = row>>2; const subY = row & 3; const patRow = subY + ((cellY&1)<<2);
        for(let x=0;x<256;x++){
          let col = x + xScroll;
          col = col % 256; // X scroll wraps at 256 for G2? Actually X scroll for G2 is 0-255, wraps.
          const cellX = col>>2; const subX = col & 3; const patCol = subX + ((cellX&1)<<2);
          const nameIdx = cellY*64 + cellX;
          const nameAddr = nameTable + nameIdx;
          const patNum = this.vram[nameAddr & 0x3fff];
          const patAddr = patternTable + patNum*8 + patRow;
          const patByte = this.vram[patAddr & 0x3fff];
          const bit = (patByte >> (7-patCol)) & 1;
          const colByte = this.vram[((patternTable + patNum*8 + patRow) & 0x3fff)]; // Wait color table for G2 is pattern table + 0x1000? Actually G2 color table base is patternTable + 0x1000? No, pattern generator table base is reg4, color table for G2 is at patternTable + 0x1000? Check datasheet: G2 color table is located at (reg4 &1)<<12 + 0x1000? Hmm pattern table is 256 patterns *8 bytes = 2048 bytes (0x800), color table is also 2048 bytes after pattern table. So color base = patternTable + 0x800.
          const colorByte = this.vram[(patternTable + 0x800 + patNum*8 + patRow) & 0x3fff];
          const ci = bit ? (colorByte & 0x0f) : ((colorByte>>4)&0x0f);
          const p=this.palette[ci];
          const idx=(y*256+x)*4; data[idx]=p[0]; data[idx+1]=p[1]; data[idx+2]=p[2];
        }
      }
      this.drawSprites(data, 'g2', xScroll, yScroll, spriteAttr, spritePattern, spriteSize, spriteMag, mode);
      ctx.putImageData(this.imageData,0,0);
      return;
    }
    // Text and G1: 8x8 cells
    const h = (gfxMode==='text'?212:212);
    // Y scroll for text/g1 is in pixels, wraps at 212? Use yScroll % 212
    for(let y=0;y<212;y++){
      let row = y + (gfxMode==='text'?0:yScroll); // Text mode Y scroll is not used? Actually Y scroll only for G1/G2. For text, yScroll ignored.
      if(gfxMode==='g1') row = row % 212; else row = y;
      const cellY = row>>3; const subY = row & 7;
      for(let x=0;x<256;x++){
        let col = x;
        if(gfxMode==='g1'){ col = (x + xScroll) % 256; }
        const cellX = col>>3; const subX = col & 7;
        let nameIdx, patNum, ci;
        if(gfxMode==='text'){
          nameIdx = cellY*cols + cellX;
          const name = this.vram[(nameTable+nameIdx)&0x3fff];
          // Text: pattern table is (reg4 &1)<<12, but also reg4 bits? Text pattern base is (reg4 & 0x01)<<12, color table is (reg3 &0x0f)<<10
          const patByte = this.vram[(patternTable + name*8 + subY)&0x3fff];
          const bit = (patByte >> (7-subX)) & 1;
          const colorByte = this.vram[((this.regs[3]&0x0f)<<10 + nameIdx)&0x3fff];
          ci = bit ? (colorByte & 0x0f) : ((colorByte>>4)&0x0f);
          // If bit=0, color should be background? Actually text mode: bit=1 uses foreground color (low nibble), bit=0 uses background color (high nibble), but if high nibble is 0xF? MSX text mode background is reg7 low nibble if color byte high nibble is 0xF? Check: In text mode, if color byte's high nibble is 0xF, use border color. Simplify: use ci as above.
          if(bit===0 && ((colorByte>>4)&0x0f)===0x0f) ci = this.regs[7]&0x0f;
        } else { // G1
          nameIdx = cellY*cols + cellX;
          const name = this.vram[(nameTable+nameIdx)&0x3fff];
          const patByte = this.vram[(patternTable + name*8 + subY)&0x3fff];
          const bit = (patByte >> (7-subX)) & 1;
          const colorByte = this.vram[((this.regs[3]&0x07)<<10 + nameIdx)&0x3fff];
          ci = bit ? (colorByte & 0x0f) : ((colorByte>>4)&0x0f);
        }
        const p=this.palette[ci];
        const idx=(y*256+x)*4; data[idx]=p[0]; data[idx+1]=p[1]; data[idx+2]=p[2];
      }
    }
    this.drawSprites(data, gfxMode, xScroll, yScroll, spriteAttr, spritePattern, spriteSize, spriteMag, mode);
    ctx.putImageData(this.imageData,0,0);
  }
  drawSprites(data, gfxMode, xScroll, yScroll, spriteAttr, spritePattern, spriteSize, spriteMag, mode){
    const priority = (mode & 0x20)!==0; // sprite priority in front if 0? Actually bit5: 0 = sprites behind background, 1 = in front. Use: if priority, draw over background.
    let drawn=0;
    for(let i=0;i<32;i++){
      const base=spriteAttr + i*4;
      const yPos=this.vram[base & 0x3fff];
      const xPos=this.vram[(base+1)&0x3fff];
      const patNum=this.vram[(base+2)&0x3fff];
      const attr=this.vram[(base+3)&0x3fff];
      const color=this.palette[attr & 0x0f];
      if(yPos===0xe0) continue; // sprite off screen
      // Y position: sprite is displayed at yPos+1 (TMS9928 quirk)
      const sy = yPos+1;
      if(sy>=212) continue;
      // X position: xPos, if xPos==0xff? Actually sprite at x=255 is off?
      const sx=xPos;
      const patBase = spritePattern + (patNum & (spriteSize===16?0xfe:0xff))* (spriteSize===16?16:8);
      const h=spriteSize*spriteMag, w=spriteSize*spriteMag;
      for(let dy=0; dy<h; dy++){
        const py=sy+dy; if(py>=212) break;
        const rowInPat = Math.floor(dy/spriteMag);
        const flipY = attr&0x80;
        const srcRow = flipY ? (spriteSize-1-rowInPat) : rowInPat;
        const patByte=this.vram[(patBase+srcRow)&0x3fff];
        for(let dx=0; dx<w; dx++){
          const px=sx+dx; if(px>=256) break;
          const colInPat=Math.floor(dx/spriteMag);
          const flipX=attr&0x40;
          const srcCol=flipX ? (spriteSize-1-colInPat) : colInPat;
          const bit=(patByte >> (7-srcCol))&1;
          if(bit){
            const idx=(py*256+px)*4;
            if(priority || true){ data[idx]=color[0]; data[idx+1]=color[1]; data[idx+2]=color[2]; }
          }
        }
      }
      drawn++;
      if(drawn>=8) break;
    }
  }
}

// ---------- Machine ----------
class Machine {
  constructor(){
    this.bios=null; this.cart=null; this.cartName='';
    this.cpu=new Z80(this);
    this.vdp=new VDP(this);
    this.psg=new PSG(this);
    this.slotReg=0;
    this.ramBanks=new Map(); // key "slot,subslot" -> Uint8Array(0x4000) ??? For slot0 subslot1-3, and slot1 subslot1-3, etc.
    this.cartBank=[0,1,2,3]; // per page
    this.keyMatrix=new Uint8Array(48); // row*6+col, 1=pressed
    this.joystick=[0,0]; // bitmask
    this.cycles=0; this.frameCycles=0; this.vdpIntCycle=0; this.hIntNext=0;
    this.debug=false; this.portLog=[];
    this.keyboardShift=0; this.keyboardShiftPos=0; this.kbA1=0;
  }
  loadBIOS(data){ this.bios=new Uint8Array(data); }
  loadCart(data, name=''){
    this.cart=new Uint8Array(data); this.cartName=name;
    const numBanks=Math.max(1, Math.ceil(this.cart.length/0x4000));
    this.numBanks=numBanks;
    this.cartBank=[0,1,2,3].map(i=>i%numBanks);
    // Reset RAM? Keep RAM cleared on new cart? Clear RAM banks
    this.ramBanks.clear();
  }
  reset(){
    this.cpu.reset(); this.slotReg=0; this.vdp.vram.fill(0); this.vdp.regs.fill(0); this.vdp.latchLow=0; this.vdp.regLatch=false;
    this.psg.regs.fill(0); this.ramBanks.clear();
    const numBanks=this.cart? Math.max(1, Math.ceil(this.cart.length/0x4000)):1;
    this.numBanks=numBanks; this.cartBank=[0,1,2,3].map(i=>i%numBanks);
  }
  getRAM(slot, subslot){
    // RAM bank keyed by selector (2 or 3), shared across pages
    const key='ram'+subslot;
    let r=this.ramBanks.get(key); if(!r){ r=new Uint8Array(0x4000); this.ramBanks.set(key,r); } return r;
  }
  primarySlot(){ return (this.slotReg>>6)&3; }
  selectorForPage(page){ return (this.slotReg>>(page*2))&3; }
  readMem(addr){
    const page=addr>>12; const off=addr&0x3fff;
    if(addr===0xffff) return 0x0f;
    const sel=this.selectorForPage(page);
    if(sel===1 && this.cart){
      return this.cart[(this.cartBank[page]*0x4000+off) % this.cart.length];
    }
    if(sel===1 && !this.cart) return 0xff;
    if(sel===0){
      if(page<2 && this.bios) return this.bios[(page*0x4000+off) % this.bios.length];
      if(page<2) return 0xff;
      // pages 2,3 subslot 0 = RAM bank 0
      return this.getRAM(0, 0)[off];
    }
    // sel 2 or 3: RAM
    return this.getRAM(0, sel)[off];
  }
  writeMem(addr, v){
    if(addr===0xffff){ this.slotReg=v; return; }
    const page=addr>>12; const off=addr&0x3fff;
    const sel=this.selectorForPage(page);
    if(sel===1 && this.cart){
      if(this.numBanks>1) this.cartBank[page]= v % this.numBanks;
      return;
    }
    if(sel===1 && !this.cart) return;
    if(sel===0){
      if(page<2) return; // ROM
      this.getRAM(0, 0)[off]=v; return;
    }
    this.getRAM(0, sel)[off]=v;
  }
  readPort(p){
    switch(p){
      case 0x90: case 0x91: case 0x98: return this.vdp.readData();
      case 0x99: return this.vdp.readStatus();
      case 0xA0: case 0xA1: return 0xff;
      case 0xA2: return this.readKeyboardA2();
      case 0xA8: return this.vdp.readStatusA8();
      case 0xA9: return this.vdp.readStatus();
      case 0xA9: return 0x00; // peripheral check port, return 0
      case 0xAA: return this.psg.readData();
      case 0xAB: return this.psg.readControl();
      case 0xFE: return this.joystick[0] & 0xff;
      case 0xFF: return this.joystick[1] & 0xff;
      default:
        if(this.debug) this.portLog.push('IN '+p.toString(16));
        return 0xff;
    }
  }
  writePort(p, v){
    switch(p){
      case 0x90: case 0x91: case 0x98: this.vdp.writeData(v); break;
      case 0x99: case 0xA8: this.vdp.writeControl(v); break;
      case 0xA0: this.writeKeyboardA0(v); break;
      case 0xA1: this.kbA1=v; break;
      case 0xA2: break;
      case 0xA9: break;
      case 0xAA: this.psg.regs[this.psg.latch]=0; // placeholder, actual handling in AB
        // Actually port AA write: if AB bit7 was set, latch register, else write data to latched register. We handle latch state in PSG: use a flag.
        // Simplify: maintain psgWriteMode
        if(this.psgCtrlHigh) { this.psg.latch=v&0x0f; this.psgCtrlHigh=false; }
        else { this.psg.writeReg(this.psg.latch, v); }
        break;
      case 0xAB:
        this.psgCtrlHigh = (v&0x80)!==0;
        if(this.psgCtrlHigh) { /* latch will be set on next AA write */ }
        else { /* next AA write is data */ }
        // Some code writes AB with bit7=0 and value = register*16? Actually MSX PSG control: writing to AB with bit7=1 latches, writing to AA then writes data. Writing to AB with bit7=0 also writes data? In AY, control port write with bit7=0 is ??? Hmm our AA handler above covers both, but AB write with bit7=0 should also be treated as data write? In BIOS code, they do: LD A,07 OUT (AA),A (latch reg 7), then LD A,data OUT (AA),A (write data). Wait they use AA for both latch and data, not AB. Actually MSX PSG: port AA is data/latch, port AB is control. Writing to AA first latches, second writes data, using an internal toggle. Our psgCtrlHigh flag is wrong.
        // Implement AY toggle properly below in AA handling: we need a state flag.
        break;
      case 0xFE: case 0xFF: break;
      default:
        // Mapper ports: treat as bank select for page0
        if(this.cart && this.numBanks>1){
          this.cartBank[0]= v % this.numBanks;
        }
        if(this.debug) this.portLog.push('OUT '+p.toString(16)+'='+v.toString(16));
        break;
    }
  }
  // Keyboard A0/A1/A2 model: OUT A0 loads shift register from keyboard matrix, IN A2 shifts one bit.
  // Based on BIOS routines: OUT A0, 0x0E then repeated IN A2.
  // Implement: when A0 written, load kbShiftReg with 48-bit matrix (row-major, bit=pressed). IN A2 returns a byte where low 3 bits contain next 3 matrix bits? Or bit0?
  // Look at BIOS: IN A2 AND 07, JR NZ loop; IN A2 OR B, JP NZ...
  // Hypothesis: IN A2 returns current shift value (low 3 bits = next 3 bits), then shift right by 1? Or by 3?
  // Simpler initial model: maintain an index into matrix (0-47), IN A2 returns (pressed ? 1 : 0) | (next bit <<1) | (nextnext <<2) ??? Then shift index by 3 each read? Test empirically.
  writeKeyboardA0(v){
    this.kbA0=v;
    if(v===0x0e){
      // Load shift register from matrix, index 0
      this.kbIndex=0;
      // Build shift array: bit i = keyMatrix[i] (1=pressed)
      this.kbShiftArr = Array.from(this.keyMatrix);
    } else {
      // Other A0 writes: treat as loading shift with value? Store for A1/A2 handling in other routines (1102 writes A0 then A1)
      this.kbIndex=0;
      this.kbShiftArr = Array(48).fill(0);
    }
  }
  readKeyboardA2(){
    if(!this.kbShiftArr) this.kbShiftArr=Array(48).fill(0);
    // Return low 3 bits as next 3 matrix bits, with pressed = 1? BIOS AND 07 ==0 means no key in next 3 positions.
    let val=0;
    for(let i=0;i<3;i++){
      const idx=this.kbIndex+i;
      if(idx<48 && this.kbShiftArr[idx]) val |= (1<<i);
    }
    this.kbIndex+=1; // advance by 1 each read (BIOS loops many times)
    // Also add high bits 0x?? - return val only
    return val;
  }
  // Run for a frame (approx 60 Hz, 59657 cycles at 3.579545 MHz)
  runFrame(){
    const target=59657;
    let startCycles=this.cpu.cycles;
    let interrupted=false;
    while(this.cpu.cycles - startCycles < target){
      // VDP vertical flag at start of frame (always, regardless of enable bit)
      if(!this.vIntDone){
        this.vIntDone=true;
        this.vdp.status|=0x80;
        if(this.cpu.halted) this.cpu.halted=false; // HALT exits on interrupt request
        if((this.vdp.regs[0]&0x08) && this.cpu.iff1) this.cpu.interrupt();
      }
      // Horizontal flag every ~596 cycles
      if(this.cpu.cycles - startCycles > this.hIntNext){
        this.hIntNext += 596;
        this.vdp.status|=0x40;
        if(this.cpu.halted) this.cpu.halted=false;
        if((this.vdp.regs[0]&0x10) && this.cpu.iff1) this.cpu.interrupt();
      }
      const before=this.cpu.cycles;
      this.cpu.step();
      if(this.cpu.cycles===before) this.cpu.cycles+=4; // safety
      // Safety: prevent infinite loop
      if(this.cpu.cycles - startCycles > target*2) break;
    }
    this.vIntDone=false;
    this.hIntNext=0;
    this.frameCount++;
  }
}
// PSG AA/AB toggle fix: patch Machine writePort AA handling using a state flag in PSG
// We implement a proper AY latch toggle here by overriding writePort for AA/AB in a wrapper.
// Simpler: monkey-patch PSG to handle AA writes via a toggle variable on machine.
// Actually above AA handler uses psgCtrlHigh incorrectly. Replace with toggle logic in Machine prototype after class definition.
const _origWritePort = Machine.prototype.writePort;
Machine.prototype.writePort = function(p, v){
  if(p===0xAA){
    if(!this.psgAAHigh){
      // first write after AB bit7? In MSX, AA writes alternate latch/data regardless of AB? BIOS code: OUT (AA), register ; OUT (AA), data ; repeated. So toggle.
      this.psg.latch = v & 0x0f; this.psgAAHigh=true;
    } else {
      this.psg.writeReg(this.psg.latch, v); this.psgAAHigh=false;
    }
    return;
  }
  if(p===0xAB){
    // AB write with bit7 set = latch mode for next AA? In MSX, AB is used to select ??? Actually some code writes AB with register, then AA with data. Handle: if bit7 set, set latch from low nibble, set AAHigh to false (next AA is data)
    if(v&0x80){ this.psg.latch=v&0x0f; this.psgAAHigh=false; }
    else { this.psg.writeReg(this.psg.latch, v); }
    return;
  }
  return _origWritePort.call(this, p, v);
};

export { Z80, VDP, PSG, Machine };
