import test from 'node:test';
import assert from 'node:assert/strict';
import { TMS9918, VDP_WIDTH } from '../src/vdp.js';

function register(vdp, number, value) {
  vdp.writePort(0x99, value);
  vdp.writePort(0x99, 0x80 | number);
}

function pixel(vdp, x, y) {
  const offset = (y * VDP_WIDTH + x) * 4;
  return [...vdp.frame.slice(offset, offset + 3)];
}

function disableSprites(vdp, table) {
  for (let sprite = 0; sprite < 32; sprite++) vdp.vram[table + sprite * 4] = 208;
}

test('VDP port address and data transfers use the read buffer correctly', () => {
  const vdp = new TMS9918();
  vdp.vram[0x123] = 0x5a;
  vdp.vram[0x124] = 0xa5;
  vdp.writePort(0x99, 0x23);
  vdp.writePort(0x99, 0x01); // bit 6 clear: read mode
  assert.equal(vdp.readPort(0x98), 0x5a);
  assert.equal(vdp.readPort(0x98), 0xa5);
  vdp.writePort(0x99, 0x25);
  vdp.writePort(0x99, 0x41); // bit 6 set: write mode
  vdp.writePort(0x98, 0x3c);
  assert.equal(vdp.vram[0x125], 0x3c);
});

test('VDP multicolor mode maps two bytes to four 4x4 color quadrants', () => {
  const vdp = new TMS9918();
  register(vdp, 0, 0x00);
  register(vdp, 1, 0xc8);
  register(vdp, 2, 0x02); // name table 0800h
  register(vdp, 4, 0x00); // pattern table 0000h
  register(vdp, 5, 0x36);
  disableSprites(vdp, 0x1b00);
  vdp.vram[0x0800] = 2;
  vdp.vram[0x0820] = 2;
  vdp.vram[16] = 0x12;
  vdp.vram[17] = 0x34;
  vdp.vram[18] = 0x56;
  vdp.vram[19] = 0x78;
  vdp.render();
  assert.equal(vdp.getMode(), 'multicolor');
  assert.deepEqual(pixel(vdp, 0, 0), vdp.palette[1]);
  assert.deepEqual(pixel(vdp, 4, 0), vdp.palette[2]);
  assert.deepEqual(pixel(vdp, 0, 4), vdp.palette[3]);
  assert.deepEqual(pixel(vdp, 4, 4), vdp.palette[4]);
  assert.deepEqual(pixel(vdp, 0, 8), vdp.palette[5]);
  assert.deepEqual(pixel(vdp, 4, 12), vdp.palette[8]);
});

test('VDP Graphic II uses all three pattern and color bands', () => {
  const vdp = new TMS9918();
  register(vdp, 0, 0x02);
  register(vdp, 1, 0xc0);
  register(vdp, 2, 0x06); // name table 1800h
  register(vdp, 3, 0x7f); // color table 0000h, normal band bits
  register(vdp, 4, 0x07); // pattern table 2000h, normal band bits
  register(vdp, 5, 0x36); // sprite attributes 1b00h
  register(vdp, 6, 0x07); // sprite patterns 3800h
  register(vdp, 7, 0x00);
  disableSprites(vdp, 0x1b00);
  for (const [row, color] of [[0, 0x21], [8, 0x43], [16, 0x65]]) {
    const name = 0x1800 + row * 32;
    const band = row >> 3;
    vdp.vram[name] = 1;
    vdp.vram[0x2000 + band * 0x800 + 8] = 0x80;
    vdp.vram[band * 0x800 + 8] = color;
  }
  vdp.render();
  assert.equal(vdp.getMode(), 'graphic2');
  assert.deepEqual(pixel(vdp, 0, 0), vdp.palette[2]);
  assert.deepEqual(pixel(vdp, 0, 64), vdp.palette[4]);
  assert.deepEqual(pixel(vdp, 0, 128), vdp.palette[6]);
});

test('VDP renders an 8x8 sprite at its translated coordinates', () => {
  const vdp = new TMS9918();
  register(vdp, 0, 0x00);
  register(vdp, 1, 0xc0);
  register(vdp, 2, 0x06);
  register(vdp, 3, 0x08);
  register(vdp, 4, 0x00);
  register(vdp, 5, 0x02); // sprite attributes 0100h
  register(vdp, 6, 0x01); // sprite patterns 0800h
  register(vdp, 7, 0x00);
  disableSprites(vdp, 0x100);
  vdp.vram.set([10, 37, 0, 3], 0x100);
  vdp.vram[0x800] = 0x80;
  vdp.render();
  assert.deepEqual(pixel(vdp, 5, 11), vdp.palette[3]);
});

test('VDP palette writes use the documented red, blue, and green bit fields', () => {
  const vdp = new TMS9918();
  vdp.writePort(0x9a, 0x45);
  vdp.writePort(0x9a, 0x03);
  assert.deepEqual(vdp.palette[0], [
    Math.round(4 * 255 / 7),
    Math.round(3 * 255 / 7),
    Math.round(5 * 255 / 7),
  ]);
});

test('VDP vertical blank sets status and can raise an interrupt', () => {
  const vdp = new TMS9918();
  register(vdp, 1, 0xe0);
  vdp.tick(228 * 211);
  assert.equal(vdp.status & 0x80, 0x80);
  assert.equal(vdp.irq, true);
  assert.equal(vdp.consumeFrame(), true);
  assert.equal(vdp.readPort(0x99) & 0x80, 0x80);
  assert.equal(vdp.irq, false);
  const disabled = new TMS9918();
  register(disabled, 1, 0xe0);
  disabled.tick(228 * 211);
  assert.equal(disabled.irq, true);
  register(disabled, 1, 0xc0);
  assert.equal(disabled.irq, false);
});
