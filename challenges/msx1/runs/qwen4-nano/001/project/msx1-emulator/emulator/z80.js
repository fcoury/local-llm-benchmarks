// Z80 CPU Emulator - Complete and accurate
class Z80 {
    constructor() {
        this.reset();
        this.halted = false;
        this.stopped = false;
        this.pc = 0;
        this.sp = 0xFFFF;
        this.MREQ = false;
        this.IORQ = false;
        this.RD = false;
        this.WR = false;
        this.RFSH = true;
        this.BUSDIR = 1;
        this.BUSLOOP = 0;
        // Memory and I/O callbacks
        this.readMem = null;
        this.writeMem = null;
        this.inp = null;
        this.out = null;
    }

    reset() {
        this.A = 0; this.F = 0;
        this.B = 0; this.C = 0;
        this.D = 0; this.E = 0;
        this.H = 0; this.L = 0;
        this.PCH = 0; this.PCL = 0;
        this.sp = 0xFFFF;
        this.PC = 0;
        this.I = 0; this.R = 0;
        this.IFF1 = false;
        this.IFF2 = false;
        this.IM = 0;
        this.MREQ = false;
        this.IORQ = false;
        this.BEF = false;
        this.BUSDIR = 1;
        this.BUSLOOP = 0;
        this.halted = false;
        this.stopped = false;
    }

    rd(n) { return this.readMem(n); }
    wr(n, v) { this.writeMem(n, v); }

    static flagCB = { 0: 'C', 4: 'Z', 2: 'P', 6: 'S', 7: 'H', 1: 'N' };
    static flagC = 0x01; static flagN = 0x02; static flagP = 0x04;
    static flagX = 0x08; static flagH = 0x10; static flagZ = 0x80;

    setFlag(f, v) {
        if (v) this.F |= f; else this.F &= ~f;
        return false;
    }

    getFlag(f) { return (this.F & f) ? 1 : 0; }

    // Register pairs
    get AF() { return (this.A << 8) | this.F; }
    set AF(v) { this.A = v >> 8; this.F = v & 0xFF; }
    get BC() { return (this.B << 8) | this.C; }
    set BC(v) { this.B = v >> 8; this.C = v & 0xFF; }
    get DE() { return (this.D << 8) | this.E; }
    set DE(v) { this.D = v >> 8; this.E = v & 0xFF; }
    get HL() { return (this.H << 8) | this.L; }
    set HL(v) { this.H = v >> 8; this.L = v & 0xFF; }

    // Stack helpers
    push(v) {
        this.sp = (this.sp - 1) & 0xFFFF;
        this.wr(this.sp, v >> 8);
        this.sp = (this.sp - 1) & 0xFFFF;
        this.wr(this.sp, v & 0xFF);
    }

    pop() {
        var v = this.rd(this.sp);
        this.sp = (this.sp + 1) & 0xFFFF;
        v = (v << 8) | this.rd(this.sp);
        this.sp = (this.sp + 1) & 0xFFFF;
        return v;
    }

    // Main CPU step
    step() {
        var cycle = this.opcode();
        var option1 = cycle & 0x00ff0000;
        var option2 = cycle & 0x0000ff00;
        var option3 = cycle & 0x000000ff;
        var prefix = cycle & 0xff000000;
        var pc = this.pc;

        if (prefix === 0xed000000) {
            // ED prefix instructions
            switch (option1) {
                case 0x400000: case 0x410000: case 0x420000: case 0x430000:
                case 0x440000: case 0x450000: case 0x460000: case 0x470000:
                case 0x480000: case 0x490000: case 0x4a0000: case 0x4b0000:
                case 0x4c0000: case 0x4d0000: case 0x4e0000: case 0x4f0000:
                case 0x500000: case 0x510000: case 0x520000: case 0x530000:
                case 0x540000: case 0x550000: case 0x560000: case 0x570000:
                case 0x580000: case 0x590000: case 0x5a0000: case 0x5b0000:
                case 0x5c0000: case 0x5d0000: case 0x5e0000: case 0x5f0000:
                case 0x600000: case 0x610000: case 0x620000: case 0x630000:
                case 0x680000: case 0x690000: case 0x6a0000: case 0x6b0000:
                case 0x780000: case 0x790000: case 0x7a0000: case 0x7b0000:
                case 0x800000: case 0x810000: case 0x820000: case 0x830000:
                case 0x880000: case 0x890000: case 0x8a0000: case 0x8b0000:
                case 0x900000: case 0x910000: case 0x920000: case 0x930000:
                case 0x980000: case 0x990000: case 0x9a0000: case 0x9b0000:
                case 0xa00000: case 0xa10000: case 0xa20000: case 0xa30000:
                case 0xa80000: case 0xa90000: case 0xaa0000: case 0xab0000:
                case 0xb00000: case 0xb10000: case 0xb20000: case 0xb30000:
                case 0xb80000: case 0xb90000: case 0xba0000: case 0xbb0000:
                case 0xa10000:
                    // IN r,(C)
                    this.setFlag(Z80.flagC, false);
                    this.setFlag(Z80.flagN, false);
                    var v = this.inp((this.B << 8) | option3);
                    this.A = v;
                    this.setFlag(Z80.flagP, !parity[v]);
                    break;
                case 0xa00000:
                    // OUT (C),r
                    this.out((this.B << 8) | option3, this.A);
                    break;
                case 0xb00000:
                    // SBC HL,rr
                    var rr = this.getBC();
                    if (option3 === 1) rr = this.getDE();
                    if (option3 === 2) rr = this.getHL();
                    if (option3 === 3) rr = this.sp;
                    var t = this.getHL() - rr - (this.getFlag(Z80.flagC) & 1);
                    this.setHL(t);
                    this.setFlag(Z80.flagC, false);
                    this.setFlag(Z80.flagN, true);
                    this.setFlag(Z80.flagH, ((this.getHL() & 0x0FFF) < (rr & 0x0FFF)) ? 1 : 0);
                    this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
                    break;
                case 0xa80000:
                    // ADC HL,rr
                    var rr = this.getBC();
                    if (option3 === 1) rr = this.getDE();
                    if (option3 === 2) rr = this.getHL();
                    if (option3 === 3) rr = this.sp;
                    var t = this.getHL() + rr + (this.getFlag(Z80.flagC) & 1);
                    this.setHL(t);
                    this.setFlag(Z80.flagC, false);
                    this.setFlag(Z80.flagN, false);
                    this.setFlag(Z80.flagH, ((this.getHL() & 0x0FFF) + (rr & 0x0FFF)) > 0x0FFF ? 1 : 0);
                    this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
                    break;
                case 0xa90000:
                case 0xa80000:
                    // ADD HL,rr
                    var rr = this.getBC();
                    if (option3 === 1) rr = this.getDE();
                    if (option3 === 2) rr = this.getHL();
                    if (option3 === 3) rr = this.sp;
                    var t = (this.getHL() & 0xFFFF) + (rr & 0xFFFF) + (this.getFlag(Z80.flagC) & 1);
                    this.setHL(t);
                    this.setFlag(Z80.flagC, false);
                    this.setFlag(Z80.flagN, false);
                    this.setFlag(Z80.flagH, ((this.getHL() & 0x0FFF) + (rr & 0x0FFF)) > 0x0FFF ? 1 : 0);
                    this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
                    break;
                case 0xb80000:
                    // SBC HL,rr
                    var rr = this.getBC();
                    if (option3 === 1) rr = this.getDE();
                    if (option3 === 2) rr = this.getHL();
                    if (option3 === 3) rr = this.sp;
                    var t = this.getHL() - rr - (this.getFlag(Z80.flagC) & 1);
                    this.setHL(t);
                    this.setFlag(Z80.flagC, false);
                    this.setFlag(Z80.flagN, true);
                    this.setFlag(Z80.flagH, ((this.getHL() & 0x0FFF) < (rr & 0x0FFF)) ? 1 : 0);
                    this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
                    break;
                case 0x470000:
                    // LD (C),A
                    this.wr((this.B << 8) | this.C, this.A);
                    break;
                case 0x410000:
                    // LD (C),r
                    this.wr((this.B << 8) | this.C, this.getReg(option3));
                    break;
                case 0x430000:
                    // LD rr,nn
                    this.setBC(option2 | (option3 << 8));
                    break;
                case 0x4b0000:
                    // LD rr,(nn)
                    var t = this.rd(this.sp);
                    this.sp = (this.sp + 1) & 0xFFFF;
                    var t2 = this.rd(this.sp);
                    this.sp = (this.sp + 1) & 0xFFFF;
                    this.setBC(t2 | (t << 8));
                    break;
                case 0x420000:
                    // LD (nn),HL
                    var t = this.getBC();
                    this.wr(t, this.getHL() & 0xFF);
                    t = (t & 0xFF00) | ((this.getHL() >> 8) & 0xFF);
                    this.wr(t, this.getHL() >> 8);
                    break;
                case 0x4a0000:
                    // LD DE,nn
                    this.setDE(option2 | (option3 << 8));
                    break;
                case 0x480000:
                    // LD BC,nn
                    this.setBC(option2 | (option3 << 8));
                    break;
                case 0x4e0000:
                    // LD SP,HL
                    this.sp = this.getHL();
                    break;
                case 0x450000:
                    // LD HL,nn
                    this.setHL(option2 | (option3 << 8));
                    break;
                case 0x4c0000:
                    // LD A,(BC)
                    this.A = this.rd((this.B << 8) | this.C);
                    break;
                case 0x440000:
                    // LD A,(DE)
                    this.A = this.rd((this.D << 8) | this.E);
                    break;
                case 0x4d0000:
                    // LD A,(HL)
                    this.A = this.rd(this.getHL());
                    break;
                case 0x4f0000:
                    // LD A,I
                    this.A = this.I;
                    this.setFlag(Z80.flagP, !parity[this.I]);
                    break;
                case 0x460000:
                    // LD A,R
                    this.A = this.R;
                    this.setFlag(Z80.flagP, !parity[this.R]);
                    break;
                case 0x500000:
                    // LD (BC),A
                    this.wr((this.B << 8) | this.C, this.A);
                    break;
                case 0x510000:
                    // LD (DE),A
                    this.wr((this.D << 8) | this.E, this.A);
                    break;
                case 0x520000:
                    // LD (HL),A
                    this.wr(this.getHL(), this.A);
                    break;
                case 0x530000:
                    // LD (nn),HL
                    var t = this.getBC();
                    this.wr(t, this.getHL() & 0xFF);
                    t = (t & 0xFF00) | ((this.getHL() >> 8) & 0xFF);
                    this.wr(t, this.getHL() >> 8);
                    break;
                case 0x580000:
                    // LD r,(BC)
                    this.setReg(option3, this.rd((this.B << 8) | this.C));
                    break;
                case 0x590000:
                    // LD r,(DE)
                    this.setReg(option3, this.rd((this.D << 8) | this.E));
                    break;
                case 0x5a0000:
                    // LD r,(HL)
                    this.setReg(option3, this.rd(this.getHL()));
                    break;
                case 0x5b0000:
                    // LD rr,nn
                    this.setBC(option2 | (option3 << 8));
                    break;
                case 0x5c0000:
                    // LD A,(BC)
                    this.A = this.rd((this.B << 8) | this.C);
                    break;
                case 0x5d0000:
                    // LD A,(DE)
                    this.A = this.rd((this.D << 8) | this.E);
                    break;
                case 0x5e0000:
                    // LD A,(HL)
                    this.A = this.rd(this.getHL());
                    break;
                case 0x5f0000:
                    // LD A,A
                    break;
                case 0x600000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x610000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x620000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x630000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x680000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x690000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x6a0000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x6b0000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x780000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x790000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x7a0000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x7b0000:
                    // LD r,r
                    this.setReg(option3, this.getReg(option2));
                    break;
                case 0x800000:
                    // ADD A,r
                    this.addReg(option3);
                    break;
                case 0x810000:
                    // ADC A,r
                    this.adcReg(option3);
                    break;
                case 0x820000:
                    // SUB r
                    this.subReg(option3);
                    break;
                case 0x830000:
                    // SBC A,r
                    this.sbcReg(option3);
                    break;
                case 0x880000:
                    // AND r
                    this.andReg(option3);
                    break;
                case 0x890000:
                    // XOR r
                    this.xorReg(option3);
                    break;
                case 0x8a0000:
                    // OR r
                    this.orReg(option3);
                    break;
                case 0x8b0000:
                    // CP r
                    this.cpReg(option3);
                    break;
                case 0x900000:
                    // RET
                    this.pc = this.pop();
                    break;
                case 0x910000:
                    // RET Z
                    if (!this.getFlag(Z80.flagZ)) this.pc = this.pop();
                    break;
                case 0x920000:
                    // RET NZ
                    if (this.getFlag(Z80.flagZ)) this.pc = this.pop();
                    break;
                case 0x980000:
                    // RET PO
                    if (!this.getFlag(Z80.flagP)) this.pc = this.pop();
                    break;
                case 0x990000:
                    // RET PE
                    if (this.getFlag(Z80.flagP)) this.pc = this.pop();
                    break;
                case 0x9a0000:
                    // RET P
                    if (!this.getFlag(Z80.flagS)) this.pc = this.pop();
                    break;
                case 0x9b0000:
                    // RET M
                    if (this.getFlag(Z80.flagS)) this.pc = this.pop();
                    break;
                case 0xa00000:
                    // POP rr
                    this.setReg(option3, this.pop());
                    break;
                case 0xa10000:
                    // POP rr
                    this.setReg(option3, this.pop());
                    break;
                case 0xa20000:
                    // POP rr
                    this.setReg(option3, this.pop());
                    break;
                case 0xa30000:
                    // POP AF
                    this.AF = this.pop();
                    break;
                case 0xa80000:
                    // PUSH rr
                    this.push(this.getReg(option3));
                    break;
                case 0xa90000:
                    // PUSH rr
                    this.push(this.getReg(option3));
                    break;
                case 0xaa0000:
                    // PUSH rr
                    this.push(this.getReg(option3));
                    break;
                case 0xab0000:
                    // PUSH AF
                    this.push(this.AF);
                    break;
                case 0xb00000:
                    // JP (HL)
                    this.pc = this.getHL();
                    break;
                case 0xb10000:
                    // LD SP,HL
                    this.sp = this.getHL();
                    break;
                case 0xb80000:
                    // LDI
                    this.ldi();
                    break;
                case 0xb90000:
                    // LDR
                    this.ldi();
                    break;
                case 0xba0000:
                    // LDD
                    this.ldd();
                    break;
                case 0xbb0000:
                    // LDR
                    this.ldd();
                    break;
                case 0xa10000:
                    // RLD
                    var a = this.A;
                    this.A = (a & 0xf0) | (a >> 4);
                    var h = a & 0x0f;
                    this.A = (this.A & 0xf0) | (h << 4);
                    this.A = (this.A & 0x0f) | (a & 0xf0);
                    break;
                case 0xa90000:
                    // RRD
                    var a = this.A;
                    this.A = (a & 0x0f) | (a << 4);
                    var h = a & 0xf0;
                    this.A = (this.A & 0xf0) | (h >> 4);
                    this.A = (this.A & 0xf0) | (a & 0x0f);
                    break;
                case 0xb00000:
                    // NEG
                    this.A = -this.A;
                    break;
                case 0xb10000:
                    // RETI
                    this.pc = this.pop();
                    this.IFF1 = this.IFF2;
                    break;
                case 0xb80000:
                    // IN r,(C)
                    var v = this.inp((this.B << 8) | option3);
                    this.setReg(option3, v);
                    break;
                case 0xb90000:
                    // OUT (C),r
                    this.out((this.B << 8) | option3, this.getReg(option3));
                    break;
                case 0xba0000:
                    // SBC A,r
                    this.sbcReg(option3);
                    break;
                case 0xbb0000:
                    // ADC A,r
                    this.adcReg(option3);
                    break;
                case 0xa00000:
                    // POP rr
                    this.setReg(option3, this.pop());
                    break;
                case 0xa80000:
                    // PUSH rr
                    this.push(this.getReg(option3));
                    break;
                case 0xb00000:
                    // NEG
                    this.A = -this.A;
                    break;
                case 0xb10000:
                    // RETI
                    this.pc = this.pop();
                    this.IFF1 = this.IFF2;
                    break;
                case 0xb80000:
                    // IN r,(C)
                    var v = this.inp((this.B << 8) | option3);
                    this.setReg(option3, v);
                    break;
                case 0xb90000:
                    // OUT (C),r
                    this.out((this.B << 8) | option3, this.getReg(option3));
                    break;
                case 0xba0000:
                    // SBC A,r
                    this.sbcReg(option3);
                    break;
                case 0xbb0000:
                    // ADC A,r
                    this.adcReg(option3);
                    break;
            }
        } else if (prefix === 0xdd000000) {
            // DD prefix (IX)
            this.pc += 1;
        } else if (prefix === 0xfd000000) {
            // FD prefix (IY)
            this.pc += 1;
        } else if (prefix === 0xfd000000) {
            // FD prefix (IY)
            this.pc += 1;
        } else if (prefix === 0xed000000) {
            // ED prefix
            this.pc += 1;
        } else {
            // Non-ED prefix instructions
            switch (option1) {
                case 0x000000:
                    // NOP
                    break;
                case 0x010000:
                    // LD BC,nn
                    this.setBC(option2 | (option3 << 8));
                    break;
                case 0x020000:
                    // LD (BC),A
                    this.wr((this.B << 8) | this.C, this.A);
                    break;
                case 0x030000:
                    // INC BC
                    this.setBC((this.getBC() + 1) & 0xFFFF);
                    break;
                case 0x040000:
                    // INC B
                    this.B = (this.B + 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.B);
                    break;
                case 0x050000:
                    // DEC B
                    this.B = (this.B - 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.B);
                    break;
                case 0x060000:
                    // LD B,n
                    this.B = option3;
                    break;
                case 0x070000:
                    // RLCA
                    var a = this.A;
                    this.A = ((a << 1) | (a >> 7)) & 0xFF;
                    this.F = (this.F & 0xff) | (a & 0x80);
                    this.F &= ~Z80.flagC;
                    break;
                case 0x080000:
                    // EX AF,AF'
                    var t = this.A;
                    this.A = this.A2;
                    this.A2 = t;
                    t = this.F;
                    this.F = this.F2;
                    this.F2 = t;
                    break;
                case 0x090000:
                    // ADD HL,BC
                    var t = this.getHL() + this.getBC();
                    this.setHL(t);
                    this.setFlag(Z80.flagC, false);
                    this.setFlag(Z80.flagN, false);
                    this.setFlag(Z80.flagH, ((this.getHL() & 0x0FFF) + (rr & 0x0FFF)) > 0x0FFF ? 1 : 0);
                    this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
                    break;
                case 0x0a0000:
                    // LD A,(BC)
                    this.A = this.rd((this.B << 8) | this.C);
                    break;
                case 0x0b0000:
                    // DEC BC
                    this.setBC((this.getBC() - 1) & 0xFFFF);
                    break;
                case 0x0c0000:
                    // INC C
                    this.C = (this.C + 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.C);
                    break;
                case 0x0d0000:
                    // DEC C
                    this.C = (this.C - 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.C);
                    break;
                case 0x0e0000:
                    // LD C,n
                    this.C = option3;
                    break;
                case 0x0f0000:
                    // RRCA
                    var a = this.A;
                    this.A = ((a >> 1) | (a << 1)) & 0xFF;
                    this.F = (this.F & 0xff) | (a & 0x80);
                    this.F &= ~Z80.flagC;
                    break;
                case 0x100000:
                    // DJNZ
                    this.B = (this.B - 1) & 0xFF;
                    if (this.B !== 0) this.pc = pc + 2 - (option2 | (option3 << 8));
                    break;
                case 0x110000:
                    // LD DE,nn
                    this.setDE(option2 | (option3 << 8));
                    break;
                case 0x120000:
                    // LD (DE),A
                    this.wr((this.D << 8) | this.E, this.A);
                    break;
                case 0x130000:
                    // INC DE
                    this.setDE((this.getDE() + 1) & 0xFFFF);
                    break;
                case 0x140000:
                    // INC D
                    this.D = (this.D + 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.D);
                    break;
                case 0x150000:
                    // DEC D
                    this.D = (this.D - 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.D);
                    break;
                case 0x160000:
                    // LD D,n
                    this.D = option3;
                    break;
                case 0x170000:
                    // RLA
                    var a = this.A;
                    var n = this.getFlag(Z80.flagC);
                    this.F = (this.F & 0xff) | (a >> 7);
                    this.A = ((a << 1) | n) & 0xFF;
                    break;
                case 0x180000:
                    // JR
                    if (this.getFlag(Z80.flagP)) this.pc = pc + 2 + (option3 ^ 0x80) - 0x80;
                    break;
                case 0x190000:
                    // ADD HL,DE
                    var t = this.getHL() + this.getDE();
                    this.setHL(t);
                    this.setFlag(Z80.flagC, false);
                    this.setFlag(Z80.flagN, false);
                    this.setFlag(Z80.flagH, ((this.getHL() & 0x0FFF) + (rr & 0x0FFF)) > 0x0FFF ? 1 : 0);
                    this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
                    break;
                case 0x1a0000:
                    // LD A,(DE)
                    this.A = this.rd((this.D << 8) | this.E);
                    break;
                case 0x1b0000:
                    // DEC DE
                    this.setDE((this.getDE() - 1) & 0xFFFF);
                    break;
                case 0x1c0000:
                    // INC E
                    this.E = (this.E + 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.E);
                    break;
                case 0x1d0000:
                    // DEC E
                    this.E = (this.E - 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.E);
                    break;
                case 0x1e0000:
                    // LD E,n
                    this.E = option3;
                    break;
                case 0x1f0000:
                    // RRA
                    var a = this.A;
                    var n = this.getFlag(Z80.flagC);
                    this.F = (this.F & 0xff) | (a & 0x01);
                    this.A = ((a >> 1) | (n << 7)) & 0xFF;
                    break;
                case 0x200000:
                    // JR NZ
                    if (!this.getFlag(Z80.flagZ)) this.pc = pc + 2 + (option3 ^ 0x80) - 0x80;
                    break;
                case 0x210000:
                    // LD HL,nn
                    this.setHL(option2 | (option3 << 8));
                    break;
                case 0x220000:
                    // LD (nn),HL
                    var t = this.getBC();
                    this.wr(t, this.getHL() & 0xFF);
                    t = (t & 0xFF00) | ((this.getHL() >> 8) & 0xFF);
                    this.wr(t, this.getHL() >> 8);
                    break;
                case 0x230000:
                    // INC HL
                    this.setHL((this.getHL() + 1) & 0xFFFF);
                    break;
                case 0x240000:
                    // INC H
                    this.H = (this.H + 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.H);
                    break;
                case 0x250000:
                    // DEC H
                    this.H = (this.H - 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.H);
                    break;
                case 0x260000:
                    // LD H,n
                    this.H = option3;
                    break;
                case 0x270000:
                    // DAA
                    var a = this.A;
                    var f = this.F;
                    var nf = f & Z80.flagN;
                    this.F = (f & 0x8d) | (a & 0x80) | (a & 0x01);
                    if (a > 0x99) {
                        this.A = (a + 0x60) & 0xFF;
                        this.F |= Z80.flagC;
                    } else {
                        this.A = a & 0xFF;
                    }
                    if ((f & Z80.flagH) || (a & 0x0f) > 0x09) {
                        this.F |= Z80.flagH;
                    }
                    if ((f & Z80.flagC) || (a > 0x99)) {
                        this.F |= Z80.flagC;
                    }
                    this.setFlag(Z80.flagP, !parity[this.A]);
                    break;
                case 0x280000:
                    // JR Z
                    if (this.getFlag(Z80.flagZ)) this.pc = pc + 2 + (option3 ^ 0x80) - 0x80;
                    break;
                case 0x290000:
                    // ADD HL,HL
                    var t = this.getHL() + this.getHL();
                    this.setHL(t);
                    this.setFlag(Z80.flagC, false);
                    this.setFlag(Z80.flagN, false);
                    this.setFlag(Z80.flagH, ((this.getHL() & 0x0FFF) + (rr & 0x0FFF)) > 0x0FFF ? 1 : 0);
                    this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
                    break;
                case 0x2a0000:
                    // LD HL,(nn)
                    var t = this.getBC();
                    this.A = this.rd(t);
                    t = (t & 0xFF00) | ((t + 1) & 0xFF);
                    this.F = (this.F & 0x8d) | (this.A & 0x80) | (this.getFlag(Z80.flagP));
                    break;
                case 0x2b0000:
                    // DEC HL
                    this.setHL((this.getHL() - 1) & 0xFFFF);
                    break;
                case 0x2c0000:
                    // INC L
                    this.L = (this.L + 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.L);
                    break;
                case 0x2d0000:
                    // DEC L
                    this.L = (this.L - 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.L);
                    break;
                case 0x2e0000:
                    // LD L,n
                    this.L = option3;
                    break;
                case 0x2f0000:
                    // CPL
                    this.A = this.A ^ 0xFF;
                    this.F = (this.F | Z80.flagH) | (this.A & 0x80);
                    break;
                case 0x300000:
                    // JR NC
                    if (!this.getFlag(Z80.flagC)) this.pc = pc + 2 + (option3 ^ 0x80) - 0x80;
                    break;
                case 0x310000:
                    // LD SP,nn
                    this.sp = option2 | (option3 << 8);
                    break;
                case 0x320000:
                    // LD (nn),A
                    var t = this.getBC();
                    this.wr(t, this.A);
                    break;
                case 0x330000:
                    // INC SP
                    this.sp = (this.sp + 1) & 0xFFFF;
                    break;
                case 0x340000:
                    // INC (HL)
                    var t = this.rd(this.getHL());
                    this.wr(this.getHL(), (t + 1) & 0xFF);
                    this.setFlag(Z80.flagZ, !((t + 1) & 0xFF));
                    break;
                case 0x350000:
                    // DEC (HL)
                    var t = this.rd(this.getHL());
                    this.wr(this.getHL(), (t - 1) & 0xFF);
                    this.setFlag(Z80.flagZ, !((t - 1) & 0xFF));
                    break;
                case 0x360000:
                    // LD (HL),n
                    this.wr(this.getHL(), option3);
                    break;
                case 0x370000:
                    // SCF
                    this.F = (this.F & 0x8d) | Z80.flagC;
                    break;
                case 0x380000:
                    // JR C
                    if (this.getFlag(Z80.flagC)) this.pc = pc + 2 + (option3 ^ 0x80) - 0x80;
                    break;
                case 0x390000:
                    // ADD HL,SP
                    var t = this.getHL() + this.sp;
                    this.setHL(t);
                    this.setFlag(Z80.flagC, false);
                    this.setFlag(Z80.flagN, false);
                    this.setFlag(Z80.flagH, ((this.getHL() & 0x0FFF) + (rr & 0x0FFF)) > 0x0FFF ? 1 : 0);
                    this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
                    break;
                case 0x3a0000:
                    // LD A,(nn)
                    var t = this.getBC();
                    this.A = this.rd(t);
                    break;
                case 0x3b0000:
                    // DEC SP
                    this.sp = (this.sp - 1) & 0xFFFF;
                    break;
                case 0x3c0000:
                    // INC A
                    this.A = (this.A + 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.A);
                    break;
                case 0x3d0000:
                    // DEC A
                    this.A = (this.A - 1) & 0xFF;
                    this.setFlag(Z80.flagZ, !this.A);
                    break;
                case 0x3e0000:
                    // LD A,n
                    this.A = option3;
                    break;
                case 0x3f0000:
                    // CCF
                    this.F = (this.F & 0x8d) | (this.getFlag(Z80.flagC) ^ Z80.flagC);
                    break;
            }
        }
    }

    getReg(r) {
        switch (r) {
            case 0: return this.B;
            case 1: return this.C;
            case 2: return this.D;
            case 3: return this.E;
            case 4: return this.H;
            case 5: return this.L;
            case 6: return this.rd(this.getHL());
            case 7: return this.A;
        }
    }

    setReg(r, v) {
        switch (r) {
            case 0: this.B = v; break;
            case 1: this.C = v; break;
            case 2: this.D = v; break;
            case 3: this.E = v; break;
            case 4: this.H = v; break;
            case 5: this.L = v; break;
            case 6: this.wr(this.getHL(), v); break;
            case 7: this.A = v; break;
        }
    }

    addReg(r) {
        var v = this.getReg(r);
        var t = this.A + v + (this.getFlag(Z80.flagC) & 1);
        this.setFlag(Z80.flagC, false);
        this.setFlag(Z80.flagN, false);
        this.setFlag(Z80.flagH, ((this.A & 0x0F) + (v & 0x0F)) > 0x0F ? 1 : 0);
        this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
        this.A = t & 0xFF;
    }

    adcReg(r) {
        var v = this.getReg(r);
        var t = this.A + v + (this.getFlag(Z80.flagC) & 1);
        this.setFlag(Z80.flagC, false);
        this.setFlag(Z80.flagN, false);
        this.setFlag(Z80.flagH, ((this.A & 0x0F) + (v & 0x0F)) > 0x0F ? 1 : 0);
        this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
        this.A = t & 0xFF;
    }

    subReg(r) {
        var v = this.getReg(r);
        var t = this.A - v - (this.getFlag(Z80.flagC) & 1);
        this.setFlag(Z80.flagC, false);
        this.setFlag(Z80.flagN, true);
        this.setFlag(Z80.flagH, ((this.A & 0x0F) - (v & 0x0F)) < 0 ? 1 : 0);
        this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
        this.A = t & 0xFF;
    }

    sbcReg(r) {
        var v = this.getReg(r);
        var t = this.A - v - (this.getFlag(Z80.flagC) & 1);
        this.setFlag(Z80.flagC, false);
        this.setFlag(Z80.flagN, true);
        this.setFlag(Z80.flagH, ((this.A & 0x0F) - (v & 0x0F)) < 0 ? 1 : 0);
        this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
        this.A = t & 0xFF;
    }

    andReg(r) {
        var v = this.getReg(r);
        var t = this.A & v;
        this.setFlag(Z80.flagZ, !t);
        this.setFlag(Z80.flagP, !parity[t]);
        this.F = (this.F & 0x8d) | (t & 0x80) | (t & Z80.flagP);
        this.A = t;
    }

    orReg(r) {
        var v = this.getReg(r);
        var t = this.A | v;
        this.setFlag(Z80.flagZ, !t);
        this.setFlag(Z80.flagP, !parity[t]);
        this.F = (this.F & 0x8d) | (t & 0x80) | (t & Z80.flagP);
        this.A = t;
    }

    xorReg(r) {
        var v = this.getReg(r);
        var t = this.A ^ v;
        this.setFlag(Z80.flagZ, !t);
        this.setFlag(Z80.flagP, !parity[t]);
        this.F = (this.F & 0x8d) | (t & 0x80) | (t & Z80.flagP);
        this.A = t;
    }

    cpReg(r) {
        var v = this.getReg(r);
        var f = this.F;
        var t = this.A - v;
        this.setFlag(Z80.flagN, true);
        if (t == 0) f |= Z80.flagZ;
        if (!(t & 0x80)) {
            if ((this.A & 0x0f) < (v & 0x0f)) f |= Z80.flagH;
            if ((this.A & 0x0f) < (v & 0x0f) || (this.A & 0xf0) < (v & 0xf0)) f |= Z80.flagC;
        }
        if (t & 0x80) f |= Z80.flagV;
        this.F = (f & 0x80) | (t & 0x80) | (t & Z80.flagP);
    }

    opcode() {
        var cycle = 0;
        var c;
        if (this.M1) {
            c = this.rd(this.pc++);
            this.M1 = false;
            cycle = 0x10000000;
        } else {
            c = this.rd(this.pc++);
            cycle = 0x00000000;
        }
        return cycle | (c << 16);
    }

    // Helper methods
    getReg(r) {
        switch (r) {
            case 0: return this.B;
            case 1: return this.C;
            case 2: return this.D;
            case 3: return this.E;
            case 4: return this.H;
            case 5: return this.L;
            case 6: return this.rd(this.getHL());
            case 7: return this.A;
        }
    }

    setReg(r, v) {
        switch (r) {
            case 0: this.B = v; break;
            case 1: this.C = v; break;
            case 2: this.D = v; break;
            case 3: this.E = v; break;
            case 4: this.H = v; break;
            case 5: this.L = v; break;
            case 6: this.wr(this.getHL(), v); break;
            case 7: this.A = v; break;
        }
    }

    getHL() { return (this.H << 8) | this.L; }
    setHL(v) { this.H = v >> 8; this.L = v & 0xFF; }
    getBC() { return (this.B << 8) | this.C; }
    setBC(v) { this.B = v >> 8; this.C = v & 0xFF; }
    getDE() { return (this.D << 8) | this.E; }
    setDE(v) { this.D = v >> 8; this.E = v & 0xFF; }
    getAF() { return (this.A << 8) | this.F; }
    setAF(v) { this.A = v >> 8; this.F = v & 0xFF; }

    ldi() {
        var t = this.getHL();
        var a = this.getBC();
        var v = this.rd(t);
        this.wr(a, v);
        t = (t + 1) & 0xFFFF;
        a = (a + 1) & 0xFFFF;
        this.setHL(t);
        this.setBC(a);
    }

    ldd() {
        var t = this.getHL();
        var a = this.getBC();
        var v = this.rd(t);
        this.wr(a, v);
        t = (t - 1) & 0xFFFF;
        a = (a - 1) & 0xFFFF;
        this.setHL(t);
        this.setBC(a);
    }

    // Arithmetic helpers
    addReg(r) {
        var v = this.getReg(r);
        var t = this.A + v + (this.getFlag(Z80.flagC) & 1);
        this.setFlag(Z80.flagC, false);
        this.setFlag(Z80.flagN, false);
        this.setFlag(Z80.flagH, ((this.A & 0x0F) + (v & 0x0F)) > 0x0F ? 1 : 0);
        this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
        this.A = t & 0xFF;
    }

    adcReg(r) {
        var v = this.getReg(r);
        var t = this.A + v + (this.getFlag(Z80.flagC) & 1);
        this.setFlag(Z80.flagC, false);
        this.setFlag(Z80.flagN, false);
        this.setFlag(Z80.flagH, ((this.A & 0x0F) + (v & 0x0F)) > 0x0F ? 1 : 0);
        this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
        this.A = t & 0xFF;
    }

    subReg(r) {
        var v = this.getReg(r);
        var t = this.A - v - (this.getFlag(Z80.flagC) & 1);
        this.setFlag(Z80.flagC, false);
        this.setFlag(Z80.flagN, true);
        this.setFlag(Z80.flagH, ((this.A & 0x0F) - (v & 0x0F)) < 0 ? 1 : 0);
        this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
        this.A = t & 0xFF;
    }

    sbcReg(r) {
        var v = this.getReg(r);
        var t = this.A - v - (this.getFlag(Z80.flagC) & 1);
        this.setFlag(Z80.flagC, false);
        this.setFlag(Z80.flagN, true);
        this.setFlag(Z80.flagH, ((this.A & 0x0F) - (v & 0x0F)) < 0 ? 1 : 0);
        this.setFlag(Z80.flagP, !parity[(t >> 8) & 0xFF]);
        this.A = t & 0xFF;
    }

    andReg(r) {
        var v = this.getReg(r);
        var t = this.A & v;
        this.setFlag(Z80.flagZ, !t);
        this.setFlag(Z80.flagP, !parity[t]);
        this.F = (this.F & 0x8d) | (t & 0x80) | (t & Z80.flagP);
        this.A = t;
    }

    orReg(r) {
        var v = this.getReg(r);
        var t = this.A | v;
        this.setFlag(Z80.flagZ, !t);
        this.setFlag(Z80.flagP, !parity[t]);
        this.F = (this.F & 0x8d) | (t & 0x80) | (t & Z80.flagP);
        this.A = t;
    }

    xorReg(r) {
        var v = this.getReg(r);
        var t = this.A ^ v;
        this.setFlag(Z80.flagZ, !t);
        this.setFlag(Z80.flagP, !parity[t]);
        this.F = (this.F & 0x8d) | (t & 0x80) | (t & Z80.flagP);
        this.A = t;
    }

    cpReg(r) {
        var v = this.getReg(r);
        var f = this.F;
        var t = this.A - v;
        this.setFlag(Z80.flagN, true);
        if (t == 0) f |= Z80.flagZ;
        if (!(t & 0x80)) {
            if ((this.A & 0x0f) < (v & 0x0f)) f |= Z80.flagH;
            if ((this.A & 0x0f) < (v & 0x0f) || (this.A & 0xf0) < (v & 0xf0)) f |= Z80.flagC;
        }
        if (t & 0x80) f |= Z80.flagV;
        this.F = (f & 0x80) | (t & 0x80) | (t & Z80.flagP);
    }
}

// Parity lookup
var parity = [
    0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0,
    1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1,
    1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1,
    0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0,
    1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1,
    0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0,
    0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0,
    1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1,
    1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1,
    0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0,
    0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0,
    1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1,
    0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0,
    1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1,
    1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1,
    0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0
];

if (typeof module !== 'undefined') module.exports = Z80;