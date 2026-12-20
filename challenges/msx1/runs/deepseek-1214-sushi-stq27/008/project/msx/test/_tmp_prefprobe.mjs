import { Z80 } from '../emu/z80.js';
function run(bytes, init = {}) {
  const c = new Z80(); c.mem = new Uint8Array(65536);
  c.pc = 0x200; c.sp = 0x3000;
  c.mem[0x3000] = 0x00; c.mem[0x3001] = 0x30;
  Object.assign(c, init);
  bytes.forEach((b, i) => c.mem[0x200 + i] = b);
  return c.step();
}
const items = [
  ['LD A,n', [0x3E, 0x55], {}, 7],
  ['LD A,n DD', [0xDD, 0x3E, 0x55], {}, 11],
  ['LD (mn),A base', [0x32, 0x00, 0x40], {}, 13],
  ['LD (mn),A DD', [0xDD, 0x32, 0x00, 0x40], {}, 17],
  ['LD A,(mn) base', [0x3A, 0x00, 0x40], {}, 13],
  ['LD A,(mn) DD', [0xDD, 0x3A, 0x00, 0x40], {}, 17],
  ['DD LD L,n (2E)', [0xDD, 0x2E, 0x55], {}, 11],
  ['DD LD L,n (2E)', [0xFD, 0x2E, 0x55], {}, 11],
  ['DD JP nn', [0xDD, 0xC3, 0x00, 0x40], {}, 14],
  ['DD CPI', [0xDD, 0xED, 0xA1], {}, 20],
  ['DD NOP', [0xDD, 0x00], {}, 8],
  ['DD ED NEG', [0xDD, 0xED, 0x44], {}, 12],
  ['DD DD NOP', [0xDD, 0xDD, 0x00], {}, 12],
  ['DD INC B', [0xDD, 0x04], {}, 8],
  ['DD ADD A,B', [0xDD, 0x80], {}, 8],
  ['DD ADD A,IXH (84)', [0xDD, 0x84], {}, 8],
  ['DD LD B,IXL (45)', [0xDD, 0x45], {}, 8],
  ['DD LD IXH,A (67)', [0xDD, 0x67], {}, 8],
  ['DD LD A,IXH (7C)', [0xDD, 0x7C], {}, 8],
  ['DD LD A,IXL (7D)', [0xDD, 0x7D], {}, 8],
  ['DD LD B,IXH (44)', [0xDD, 0x44], {}, 8],
  ['DD LD (HL) 0x76 HALT', [0xDD, 0x76], {}, 8],
  ['DD LD (HL),B (70)', [0xDD, 0x70, 0x05], {}, 19],
  ['DD LD (HL),A (77)', [0xDD, 0x77, 0x05], {}, 19],
];
for (const [n, b, i, e] of items) {
  const t = run(b, i);
  console.log(t===e?'ok':'FAIL', n, t, e);
}
