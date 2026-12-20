import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MSXMachine } from '../src/machine.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bios = {
  name: 'cbios_msx1.rom',
  data: fs.readFileSync(path.join(ROOT, 'bios/cbios_msx1.rom')),
};
const romDirectory = path.join(ROOT, 'rom');
const names = fs.readdirSync(romDirectory).filter((name) => name.endsWith('.rom')).sort();

test('all supplied cartridges boot without unknown opcodes and produce a picture', { timeout: 120000 }, () => {
  assert.ok(names.length > 0);
  for (const name of names) {
    const machine = new MSXMachine({
      bios,
      rom: { name, data: fs.readFileSync(path.join(romDirectory, name)) },
    });
    let greatestPicture = 0;
    for (const target of [300, 600, 1200]) {
      machine.runFrames(target - machine.frames);
      const state = machine.state();
      greatestPicture = Math.max(greatestPicture, state.nonzeroPixels);
      assert.deepEqual(state.unknownOpcodes, [], `${name} executed an unknown opcode`);
    }
    assert.equal(machine.frames, 1200, name);
    assert.ok(greatestPicture > 0, `${name} never produced a picture`);
  }
});

test('the default BIOS and cartridge reach an animated, nonblank display', () => {
  const machine = new MSXMachine({
    bios,
    rom: { name: 'magical-tree.rom', data: fs.readFileSync(path.join(romDirectory, 'magical-tree.rom')) },
  });
  machine.runFrames(1200);
  const first = machine.state();
  machine.runFrames(60);
  const second = machine.state();
  assert.ok(first.nonzeroPixels > 0);
  assert.notEqual(first.frameHash, second.frameHash);
  assert.deepEqual(second.unknownOpcodes, []);
});
