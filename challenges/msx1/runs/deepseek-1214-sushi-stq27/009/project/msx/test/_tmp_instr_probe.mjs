// Unit tests for host Z80 cycle counts (from Tom Harte / jsmoo generated vectors expectations).
import { Z80 } from '../emu/z80.js';
const cases = [
  { name: 'CB RLC B', bytes: [0xCB, 0x00], expect: 8 },
  { name: 'CB RLC (HL)', bytes: [0xCB, 0x06], expect: 15 },
  { name: 'CB BIT 0,B', bytes: [0xCB, 0x40], expect: 8 },
  { name: 'CB BIT 0,(HL)', bytes: [0xCB, 0x46], expect: 12 },
  { name: 'DD LD A,(IX+d)', bytes: [0xDD, 0x7E, 0x05], expect: 19 },
  { name: 'DD LD (IX+d),n', bytes: [0xDD, 0x36, 0x05, 0x55], expect: 19 },
  { name: 'DD INC (IX+d)', bytes: [0xDD, 0x34, 0x05], expect: 23 },
  { name: 'DD LD (IX+d),B', bytes: [0xDD, 0x70, 0x05], expect: 19 },
  { name: 'DD LD B,(IX+d)', bytes: [0xDD, 0x46, 0x05], expect: 19 },
  { name: 'DD ADD A,(IX+d)', bytes: [0xDD, 0x86, 0x05], expect: 19 },
  { name: 'DD LD IXH,n', bytes: [0xDD, 0x26, 0x55], expect: 11 },
  { name: 'DD LD B,IXH', bytes: [0xDD, 0x44], expect: 8 },
  { name: 'DD LD IXH,B', bytes: [0xDD, 0x60], expect: 8 },
  { name: 'DD ADD A,IXH', bytes: [0xDD, 0x84], expect: 8 },
  { name: 'DD INC B', bytes: [0xDD, 0x04], expect: 8 },
  { name: 'DD PUSH IX', bytes: [0xDD, 0xE5], expect: 15 },
  { name: 'DD POP IX', bytes: [0xDD, 0xE1], expect: 14 },
  { name: 'DD CB RLC (IX+d)', bytes: [0xDD, 0xCB, 0x05, 0x06], expect: 23 },
  { name: 'DD CB BIT (IX+d)', bytes: [0xDD, 0xCB, 0x05, 0x46], expect: 20 },
  { name: 'DD CB RES (IX+d)', bytes: [0xDD, 0xCB, 0x05, 0x86], expect: 23 },
  { name: 'ED LD (nn),BC', bytes: [0xED, 0x43, 0x34, 0x12], expect: 20 },
  { name: 'ED SBC HL,BC', bytes: [0xED, 0x42], expect: 15 },
  { name: 'ED NEG', bytes: [0xED, 0x44], expect: 8 },
  { name: 'ED LD I,A', bytes: [0xED, 0x47], expect: 9 },
  { name: 'ED LD (nn),SP', bytes: [0xED, 0x73, 0x34, 0x12], expect: 20 },
  { name: 'ED IN B,(C)', bytes: [0xED, 0x40], expect: 12 },
  { name: 'ED OUT (C),B', bytes: [0xED, 0x41], expect: 12 },
  { name: 'ED RLD', bytes: [0xED, 0x6F], expect: 18 },
  { name: 'ED RETN', bytes: [0xED, 0x45], expect: 14 },
  { name: 'ED LDI', bytes: [0xED, 0xA0], expect: 16 },
  { name: 'ED CPI', bytes: [0xED, 0xA1], expect: 16 },
  { name: 'ED INI', bytes: [0xED, 0xA2], expect: 16 },
  { name: 'ED LDIR (BC=1)', bytes: [0xED, 0xB0], expect: 16, init: { b: 0, c: 1 } },
  { name: 'ED LDIR (BC=2)', bytes: [0xED, 0xB0], expect: 21, init: { b: 0, c: 2 } },
  { name: 'ED IM 1', bytes: [0xED, 0x56], expect: 8 },
  { name: 'JR NZ e (not taken)', bytes: [0x20, 0x05], expect: 7, init: { f: 0x40 } },
  { name: 'JR NZ e (taken)', bytes: [0x20, 0x05], expect: 12, init: { f: 0x00 } },
  { name: 'RET NZ (not taken)', bytes: [0xC0], expect: 5, init: { f: 0x40 } },
  { name: 'RET NZ (taken)', bytes: [0xC0], expect: 11, init: { f: 0x00 } },
  { name: 'CALL NZ (not taken)', bytes: [0xC4, 0x34, 0x12], expect: 10, init: { f: 0x40 } },
  { name: 'DJNZ (not taken)', bytes: [0x10, 0x05], expect: 8, init: { b: 1 } },
  { name: 'DJNZ (taken)', bytes: [0x10, 0x05], expect: 13, init: { b: 2 } },
];
let fails = 0;
for (const t of cases) {
  const c = new Z80(); c.mem = new Uint8Array(65536);
  c.pc = 0x200; c.sp = 0x3000; c.mem[0x3000]=0x00; c.mem[0x3001]=0x30; c.mem[0x3002]=0x00; c.mem[0x3003]=0x30;
  Object.assign(c, t.init || {});
  t.bytes.forEach((b, i) => c.mem[0x200 + i] = b);
  const got = c.step();
  if (got !== t.expect) { fails++; console.log('FAIL', t.name, 'got', got, 'expected', t.expect); }
}
console.log('cycle fails:', fails, '/', cases.length);
