import test from 'node:test';
import assert from 'node:assert/strict';
import { Z80, FLAG } from '../src/z80.js';

function makeCPU(program) {
  const memory = new Uint8Array(0x10000);
  memory.set(program, 0x100);
  const machine = {
    read8: (address) => memory[address & 0xffff],
    write8: (address, value) => { memory[address & 0xffff] = value & 0xff; },
    readPort: () => 0,
    writePort: () => {},
  };
  const cpu = new Z80(machine);
  cpu.pc = 0x100;
  cpu.sp = 0x8000;
  return { cpu, memory, machine };
}

function steps(cpu, count) {
  for (let i = 0; i < count; i++) cpu.step();
}

test('Z80 executes immediate loads, arithmetic, and absolute memory operations', () => {
  const { cpu, memory } = makeCPU([
    0x3e, 0x7f,       // LD A,7fh
    0xc6, 0x01,       // ADD A,1
    0x32, 0x00, 0x20, // LD (2000h),A
    0x3e, 0x01,       // LD A,1
    0x3a, 0x00, 0x20, // LD A,(2000h)
  ]);
  steps(cpu, 5);
  assert.equal(cpu.a, 0x80);
  assert.equal(memory[0x2000], 0x80);
  assert.equal(cpu.flag(FLAG.P), true);
  assert.equal(cpu.flag(FLAG.S), true);
});

test('Z80 indexed displacement and indexed memory operands work together', () => {
  const { cpu, memory } = makeCPU([
    0xdd, 0x21, 0x00, 0x20, // LD IX,2000h
    0xdd, 0x36, 0x03, 0x42, // LD (IX+3),42h
    0xdd, 0x46, 0x03,       // LD B,(IX+3)
    0xdd, 0x7e, 0x03,       // LD A,(IX+3)
  ]);
  steps(cpu, 4);
  assert.equal(cpu.ix, 0x2000);
  assert.equal(memory[0x2003], 0x42);
  assert.equal(cpu.b, 0x42);
  assert.equal(cpu.a, 0x42);
});

test('Z80 LDIR copies a block and stops at the requested length', () => {
  const { cpu, memory } = makeCPU([
    0x21, 0x00, 0x20, // LD HL,2000h
    0x11, 0x00, 0x30, // LD DE,3000h
    0x01, 0x03, 0x00, // LD BC,3
    0xed, 0xb0,       // LDIR
    0x76,             // HALT
  ]);
  memory.set([1, 2, 3], 0x2000);
  for (let i = 0; i < 20 && !cpu.halted; i++) cpu.step();
  assert.equal(cpu.halted, true);
  assert.deepEqual([...memory.slice(0x3000, 0x3003)], [1, 2, 3]);
  assert.equal(cpu.getBC(), 0);
  assert.equal(cpu.getHL(), 0x2003);
  assert.equal(cpu.getDE(), 0x3003);
});

test('Z80 mode 1 interrupt pushes PC and enters the BIOS vector', () => {
  const { cpu, memory } = makeCPU([0x00]);
  cpu.pc = 0x1234;
  cpu.sp = 0x8000;
  cpu.iff1 = true;
  cpu.interruptMode = 1;
  cpu.interruptPending = true;
  memory[0x38] = 0x00;
  const cycles = cpu.step();
  assert.equal(cpu.pc, 0x38);
  assert.equal(cpu.sp, 0x7ffe);
  assert.equal(memory[0x7ffe], 0x34);
  assert.equal(memory[0x7fff], 0x12);
  assert.equal(cpu.iff1, false);
  assert.equal(cycles, 13);
});

test('Z80 instruction timings include index prefixes and indexed memory access', () => {
  const cases = [
    { program: [0x40], cycles: 4 },       // LD B,B
    { program: [0xdd, 0x44], cycles: 8 }, // LD B,IXH
    { program: [0xdd, 0x7e, 0x01], cycles: 19 }, // LD A,(IX+1)
    { program: [0xdd, 0x86, 0x01], cycles: 19 }, // ADD A,(IX+1)
    { program: [0xdd, 0xcb, 0x01, 0x00], cycles: 23 }, // RLC (IX+1)
    { program: [0xdd, 0xcb, 0x01, 0x46], cycles: 20 }, // BIT 0,(IX+1)
  ];
  for (const { program, cycles } of cases) {
    const { cpu } = makeCPU(program);
    assert.equal(cpu.step(), cycles, program.map((value) => value.toString(16)).join(' '));
  }
});
