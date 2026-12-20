
import sys, struct
reg8 = ['B','C','D','E','H','L','(HL)','A']
reg16 = ['BC','DE','HL','SP']
reg16af = ['BC','DE','HL','AF']
cc = ['NZ','Z','NC','C','PO','PE','P','M']
alu = ['ADD A,','ADC A,','SUB ','SBC A,','AND ','XOR ','OR ','CP ']
r8x = ['B','C','D','E','IXH','IXL','(IX+d)','A']

def disasm(mem, start, end):
    i = start
    out = []
    while i < end:
        line, n = dis(mem, i)
        out.append('%04X: %-30s' % (i, ' '.join('%02X' % mem[i+k] for k in range(n))))
        out.append(line)
        i += n
    return out

def dis(mem, i):
    b = mem[i]; i += 1
    def by():
        nonlocal i
        v = mem[i]; i += 1; return v
    def wd():
        nonlocal i
        v = mem[i] | (mem[i+1] << 8); i += 2; return v
    def rel(v):
        return (v & 0x80) and v - 256 or v
    # prefixes
    if b in (0xDD, 0xFD):
        ix = 'IX' if b == 0xDD else 'IY'
        b2 = mem[i]
        if b2 == 0xCB:
            d = mem[i+1]; op = mem[i+2]
            g = op >> 6; y = (op>>3)&7; r = op&7
            nm = ['RLC','RRC','RL','RR','SLA','SRA','SLL','SRL'][y] if g==0 else (['BIT','RES','SET'][g-1] + ' %d,'%y)
            rn = [ 'B','C','D','E','H','L','(%s%+d)'%(ix, rel(d)),'A'][r]
            return (nm + rn, 4)
        # treat as IX ops
        return dis_ix(mem, i-1, b2, ix, by)
    if b == 0xED:
        b2 = by()
        nd = {0x44:'NEG',0x45:'RETN',0x4d:'RETI',0x46:'IM 0',0x56:'IM 1',0x5e:'IM 2',0x47:'LD I,A',0x4f:'LD R,A',0x57:'LD A,I',0x5f:'LD A,R',0x67:'RRD',0x6f:'RLD',
              0xa0:'LDI',0xa1:'CPI',0xa2:'INI',0xa3:'OUTI',0xa8:'LDD',0xa9:'CPD',0xaa:'IND',0xab:'OUTD',0xb0:'LDIR',0xb1:'CPIR',0xb2:'INIR',0xb3:'OTIR',
              0xb8:'LDDR',0xb9:'CPDR',0xba:'INDR',0xbb:'OTDR',0x71:'OUT (C),0'}
        if b2 in nd: return (nd[b2], 2)
        if (b2 & 0xc7) == 0x40: return ('IN %s,(C)' % reg8[(b2>>3)&7], 2)
        if (b2 & 0xc7) == 0x41: return ('OUT (C),%s' % reg8[(b2>>3)&7], 2)
        if (b2 & 0xcf) == 0x42: return ('SBC HL,%s' % reg16[(b2>>4)&3], 2)
        if (b2 & 0xcf) == 0x4a: return ('ADC HL,%s' % reg16[(b2>>4)&3], 2)
        if (b2 & 0xcf) == 0x43: return ('LD (%04X),%s' % (wd(), reg16[(b2>>4)&3]), 4)
        if (b2 & 0xcf) == 0x4b: return ('LD %s,(%04X)' % (reg16[(b2>>4)&3], wd()), 4)
        if (b2 & 0xc7) == 0x40: pass
        if b2 in (0x44,0x4c,0x54,0x5c,0x64,0x6c,0x74,0x7c): return ('NEG', 2)
        return ('ED %02X' % b2, 2)
    if b == 0xCB:
        b2 = by(); g = b2>>6; y = (b2>>3)&7; r = b2&7
        nm = ['RLC','RRC','RL','RR','SLA','SRA','SLL','SRL'][y] if g==0 else (['BIT','RES','SET'][g-1])
        return ((nm + ' ' + reg8[r]) if g==1 else (nm + ' ' + reg8[r]), 2)
    if b < 0x40:
        if b == 0x00: return ('NOP',1)
        if b == 0x08: return ("EX AF,AF'",1)
        if b == 0x10: return ('DJNZ %+d' % rel(by()),2)
        if b == 0x18: return ('JR %+d' % rel(by()),2)
        if b in (0x20,0x28,0x30,0x38):
            return ('JR %s,%+d' % (cc[[0,1,0,1,0,1,0,1][(b>>4)&1]+ (0 if b<0x30 else 3)], rel(by())),2)
        if (b & 0xCF) == 0x01: return ('LD %s,%04X' % (reg16[(b>>4)&3], wd()),3)
        if (b & 0xCF) == 0x03: return ('INC %s' % reg16[(b>>4)&3],1)
        if (b & 0xCF) == 0x0B: return ('DEC %s' % reg16[(b>>4)&3],1)
        if (b & 0xCF) == 0x09: return ('ADD HL,%s' % reg16[(b>>4)&3],1)
        if b == 0x02: return ('LD (BC),A',1)
        if b == 0x12: return ('LD (DE),A',1)
        if b == 0x0A: return ('LD A,(BC)',1)
        if b == 0x1A: return ('LD A,(DE)',1)
        if b == 0x22: return ('LD (%04X),HL' % wd(),3)
        if b == 0x2A: return ('LD HL,(%04X)' % wd(),3)
        if b == 0x32: return ('LD (%04X),A' % wd(),3)
        if b == 0x3A: return ('LD A,(%04X)' % wd(),3)
        if b == 0x22: pass
        if (b & 0xC7) == 0x04: return ('INC %s' % reg8[(b>>3)&7],1)
        if (b & 0xC7) == 0x05: return ('DEC %s' % reg8[(b>>3)&7],1)
        if (b & 0xC7) == 0x06: return ('LD %s,%02X' % (reg8[(b>>3)&7], by()),2)
        if b == 0x07: return ('RLCA',1)
        if b == 0x0F: return ('RRCA',1)
        if b == 0x17: return ('RLA',1)
        if b == 0x1F: return ('RRA',1)
        if b == 0x27: return ('DAA',1)
        if b == 0x2F: return ('CPL',1)
        if b == 0x37: return ('SCF',1)
        if b == 0x3F: return ('CCF',1)
        return ('DB %02X' % b, 1)
    if b < 0x80:
        if b == 0x76: return ('HALT',1)
        return ('LD %s,%s' % (reg8[(b>>3)&7], reg8[b&7]),1)
    if b < 0xC0:
        return (alu[(b>>3)&7] + reg8[b&7],1)
    if b in (0xC0,0xC8,0xD0,0xD8,0xE0,0xE8,0xF0,0xF8):
        return ('RET %s' % cc[(b>>3)&7],1)
    if b in (0xC2,0xCA,0xD2,0xDA,0xE2,0xEA,0xF2,0xFA):
        return ('JP %s,%04X' % (cc[(b>>3)&7], wd()),3)
    if b in (0xC3,): return ('JP %04X' % wd(),3)
    if b in (0xC4,0xCC,0xD4,0xDC,0xE4,0xEC,0xF4,0xFC):
        return ('CALL %s,%04X' % (cc[(b>>3)&7], wd()),3)
    if b == 0xCD: return ('CALL %04X' % wd(),3)
    if b == 0xC9: return ('RET',1)
    if b == 0xD3: return ('OUT (%02X),A' % by(),2)
    if b == 0xDB: return ('IN A,(%02X)' % by(),2)
    if b == 0xD9: return ("EX DE,HL",1)
    if b == 0xE3: return ('EX (SP),HL',1)
    if b == 0xE9: return ('JP (HL)',1)
    if b == 0xEB: return ('EX DE,HL',1)
    if b == 0xF3: return ('DI',1)
    if b == 0xF9: return ('LD SP,HL',1)
    if b == 0xFB: return ('EI',1)
    if (b & 0xC7) in (0xC6,): return (alu[(b>>3)&7] + '%02X' % by(),2)
    if (b & 0xC7) in (0xC7,): return ('RST %02X' % (b & 0x38),1)
    if (b & 0xCF) == 0xC5: return ('PUSH %s' % reg16af[(b>>4)&3],1)
    if (b & 0xCF) == 0xC1: return ('POP %s' % reg16af[(b>>4)&3],1)
    return ('DB %02X' % b,1)

def dis_ix(mem, i, b2, ix, byfn):
    return ('IXOP %02X' % b2, 2)
