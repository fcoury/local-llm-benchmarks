import test from 'node:test';
import assert from 'node:assert/strict';
import { LinearCartridge, BankedCartridge } from '../src/cartridge.js';
import { Keyboard, MSXMachine } from '../src/machine.js';

test('linear cartridge header offset maps to its init address', () => {
  const data = new Uint8Array(0x8000);
  data.set([0x41, 0x42, 0x00, 0x80, 0x5a], 0x4000);
  const cartridge = new LinearCartridge(data, 'offset.rom');
  assert.equal(cartridge.read(0x8000), 0x41);
  assert.equal(cartridge.read(0x8004), 0x5a);
});

test('ASCII16 starts both windows at bank zero and switches them independently', () => {
  const data = new Uint8Array(3 * 0x4000);
  for (let bank = 0; bank < 3; bank++) data[bank * 0x4000] = bank + 1;
  const cartridge = new BankedCartridge(data, 'ascii.rom', 'ascii16');
  assert.equal(cartridge.read(0x4000), 1);
  assert.equal(cartridge.read(0x8000), 1);
  cartridge.write(0x6000, 1);
  cartridge.write(0x7000, 2);
  assert.equal(cartridge.read(0x4000), 2);
  assert.equal(cartridge.read(0x8000), 3);
});

test('Konami SCC bank registers use the documented addresses', () => {
  const data = new Uint8Array(8 * 0x2000);
  for (let bank = 0; bank < 8; bank++) data[bank * 0x2000] = bank + 1;
  const cartridge = new BankedCartridge(data, 'konami.rom', 'konami');
  assert.equal(cartridge.read(0x4000), 1);
  assert.equal(cartridge.read(0x6000), 2);
  cartridge.write(0x5000, 4);
  cartridge.write(0x7000, 5);
  cartridge.write(0x9000, 6);
  cartridge.write(0xb000, 7);
  assert.equal(cartridge.read(0x4000), 5);
  assert.equal(cartridge.read(0x6000), 6);
  assert.equal(cartridge.read(0x8000), 7);
  assert.equal(cartridge.read(0xa000), 8);
});

test('MSX keyboard matrix handles simultaneous keys and release', () => {
  const keyboard = new Keyboard();
  keyboard.keyDown('ArrowRight');
  keyboard.keyDown('Space');
  assert.equal(keyboard.readRow(8), 0x7e);
  keyboard.keyUp('ArrowRight');
  assert.equal(keyboard.readRow(8), 0xfe);
  keyboard.keyUp('Space');
  assert.equal(keyboard.readRow(8), 0xff);
  keyboard.keyDown('ShiftLeft');
  assert.equal(keyboard.readRow(6) & 0x01, 0);
  keyboard.releaseAll();
  assert.equal(keyboard.readRow(6), 0xff);
});

test('8255 mode-set writes do not alter the keyboard row selection', () => {
  const machine = new MSXMachine({ bios: { data: new Uint8Array(0xc000) } });
  machine.ppiAA = 0xff;
  machine.writePort(0xab, 0x80);
  assert.equal(machine.ppiAA, 0xff);
  machine.writePort(0xab, 0x00);
  assert.equal(machine.ppiAA, 0xfe);
  machine.writePort(0xab, 0x01);
  assert.equal(machine.ppiAA, 0xff);
});
