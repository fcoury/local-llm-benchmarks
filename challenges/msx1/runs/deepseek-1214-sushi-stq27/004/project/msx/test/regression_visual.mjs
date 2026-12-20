// Regression checks for the rendering fixes. No browser required.
// Usage: node msx/test/regression_visual.mjs
// (run from the repository root; paths are resolved relative to this file)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VDP, PAL } from '../emu/vdp.js';
import { MSX, createMapper } from '../emu/machine.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');
const read = (p) => fs.readFileSync(p);

function assert(cond, msg) { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  ', msg); }

// --- VDP G2 colour-table mask and sprite-priority unit tests -----------------------------
{
  const v = new VDP();
  const r = v.regs;
  // R3=0x9F R4=0 (C-BIOS mirrored logo registers): table index 0x2000|third|(ch<<3)|y masked
  r[0] = 0x02; r[1] = 0xE0; r[2] = 0x0E; r[3] = 0x9F; r[4] = 0; r[5] = 0x76; r[6] = 0; r[7] = 0x01;
  v.vram[0] = 0; // name char 0 at 0x0000
  v.vram[0x2001] = 0; // colour=0 -> background blue; placeholder
  // Put a distinct pattern byte/colour at 0x0008 / 0x2008 for char 0's first row of third 0
  v.vram[0x2000] = 0x0F; // colour table entry at 0x2000 masked index? handled below
  v.render();
  // Verify the composite mask retains table bit 13 (C13 from R3 bit7) and low 6 bits per datasheet.
  // Indirect assertion: palette colour of a set pixel must be colour 15 (white) when R3=0x9F -> mask 0x27FF.
  for (let y = 0; y < 192; y++) for (let x = 0; x < 256; x++) v.fb[y * 256 + x] = 0;
  for (let i = 0; i < 0x4000; i++) v.vram[i] = 0;
  r[7] = 0x01; // backdrop colour 1
  v.vram[0] = 0; // char 0 at all cells
  v.vram[0 * 8 + 0] = 0xFF; // all pixels set row 0
  v.vram[0x2000] = 0xF0; // both pattern rows of colour nibble: colour 15 on, 0 off
  v.render();
  assert(v.fb[0] === PAL[15], 'G2 mask R3=0x9F retains C13 (pattern row uses colour 15, not mirrored blank)');
}
{
  const v = new VDP();
  const r = v.regs; v.vram.fill(0);
  r[0] = 0x02; r[1] = 0xE2; r[2] = 0x0E; r[3] = 0x7F; r[4] = 0x07; r[5] = 0x76; r[6] = 0x03; r[7] = 0;
  // SAT at 0x3B00. Sprite 0 (front) black colour 1 at x=10,y=10, pattern 0 = solid 8x8.
  // Sprite 1 (behind) red colour 6 at the same x,y, pattern 4 = solid 8x8.
  const sat = 0x3B00;
  v.vram[sat] = 10; v.vram[sat + 1] = 10; v.vram[sat + 2] = 0; v.vram[sat + 3] = 1;
  v.vram[sat + 4] = 10; v.vram[sat + 5] = 10; v.vram[sat + 6] = 4; v.vram[sat + 7] = 6;
  // pattern base 0x1800: patterns 0..7 rows of 0xFF
  for (let p = 0; p < 8; p++) for (let row = 0; row < 8; row++) v.vram[0x1800 + p * 8 + row] = 0xFF;
  // disable G2 background so only sprites on black
  r[1] = 0xE2;
  v.render();
  assert(v.fb[12 * 256 + 12] === PAL[1], 'sprite priority: lower-numbered SAT entry drawn in front');

  // 4-sprite-per-line limit: make entries 0..3 8x8 transparent (colour 0) at y=20..27 and
  // entry 4 an opaque colour 7 sprite; the 5th sprite must not render on those rows.
  v.vram.fill(0);
  r[1] = 0xE2;
  for (let k = 0; k < 4; k++) {
    v.vram[sat + k * 4] = 20; v.vram[sat + k * 4 + 1] = 10; v.vram[sat + k * 4 + 2] = 0; v.vram[sat + k * 4 + 3] = 0;
  }
  v.vram[sat + 16] = 20; v.vram[sat + 17] = 60; v.vram[sat + 18] = 0; v.vram[sat + 19] = 7;
  v.vram[sat + 20] = 0xd0; v.vram[sat + 21] = 0; v.vram[sat + 22] = 0; v.vram[sat + 23] = 0;
  for (let row = 0; row < 8; row++) v.vram[0x1800 + row] = 0xFF;
  v.render();
  const px = v.fb[22 * 256 + 62];
  assert(px === PAL[0], '4-sprite limit: fifth sprite on a scanline is not rendered');
}

// --- Game-level pixel regression (deterministic headless) -------------------------------
function mk(romFile, bios = 'cbios_msx1.rom') {
  const m = new MSX();
  m.installBios(read(path.join(ROOT, 'bios', bios)));
  const rom = read(path.join(ROOT, 'rom', romFile));
  m.installCart(rom, createMapper(rom, 'linear'), 1);
  m.bootWithCart();
  return m;
}
function rgb(m, x, y) { const p = m.vdp.fb[y * 256 + x]; return [p & 255, (p >> 8) & 255, (p >> 16) & 255]; }
function isBlack(m, x, y) { const c = rgb(m, x, y); return c[0] === 0 && c[1] === 0 && c[2] === 0; }
function isDarkRed(m, x, y) { const c = rgb(m, x, y); return c[0] === 212 && c[1] === 82 && c[2] === 77; }

// Antarctic Adventure attract-mode seal: black face pixels (from SAT entry 16/18) must be
// drawn over the red body colour after the sprite priority fix.
{
  const m = mk('antartic-adventure.rom');
  for (let i = 0; i < 1360; i++) m.runFrame();
  let black = 0, red = 0;
  for (let y = 136; y < 166; y++) for (let x = 164; x < 209; x++) {
    if (isBlack(m, x, y)) black++; else if (isDarkRed(m, x, y)) red++;
  }
  assert(black > 60 && red > 20, `AA demo seal face draws black features over red body (black=${black} red=${red})`);
}

// Antarctic Adventure first crevasse: SAT entries 6..9 (invisible y=182) plus penguin entry 12
// filled the 5th sprite slot before the 4-sprite limit fix, drawing a black tail below ice.
{
  const m = mk('antartic-adventure.rom');
  for (let i = 0; i < 240; i++) m.runFrame();
  m.keyboard.setKey(0, 2, true); for (let i = 0; i < 6; i++) m.runFrame(); m.keyboard.setKey(0, 2, false);
  for (let f = 0; f < 846; f++) {
    if (f === 720) m.keyboard.setKey(8, 7, true);
    if (f === 760) m.keyboard.setKey(8, 7, false);
    m.runFrame();
  }
  let below = 0, pe = 0;
  for (let y = 183; y < 192; y++) for (let x = 110; x < 148; x++) if (isBlack(m, x, y)) below++;
  for (let y = 160; y < 183; y++) for (let x = 110; x < 148; x++) if (isBlack(m, x, y)) pe++;
  assert(below === 0 && pe > 100, `AA fall has no penguin pixels below slab bottom (below=${below}, penguin=${pe})`);
}

// Raven after Space: static gameplay frame is clean: green dithered terrain, red HUD/grid,
// and a clear black lower playfield (the old broken colour-mask output filled the field with
// miscoloured/unrelated character cells). Verify playfield colours and black share.
{
  const m = mk('raven.rom');
  for (let i = 0; i < 300; i++) m.runFrame();
  m.keyboard.setKey(8, 0, true); for (let i = 0; i < 8; i++) m.runFrame(); m.keyboard.setKey(8, 0, false);
  for (let i = 0; i < 800; i++) m.runFrame();
  let black = 0, green = 0, red = 0, total = 0;
  for (let y = 72; y < 184; y++) for (let x = 0; x < 208; x++) {
    const c = rgb(m, x, y); total++;
    if (c[0] === 0 && c[1] === 0 && c[2] === 0) black++;
    if ((c[1] === 176 || c[1] === 200) && c[0] < 100) green++;
    if (c[0] > 200 && c[1] < 130) red++;
  }
  assert(black / total > 0.45 && green > 1500 && red > 400,
    `Raven gameplay field has clean black sky, green terrain and red platforms (black=${(100*black/total).toFixed(1)}% green=${green} red=${red})`);
}

// Magical Tree: after exact menu flow (wait, two Down presses, Space), game must be in 1P
// keyboard mode (E002=0x50), stage visible after fade-in, and Right/Left/Space move the
// player's sprite-table entries.
{
  const m = mk('magical-tree.rom');
  for (let i = 0; i < 650; i++) m.runFrame();
  for (let t = 0; t < 2; t++) {
    m.keyboard.setKey(8, 6, true); for (let i = 0; i < 6; i++) m.runFrame();
    m.keyboard.setKey(8, 6, false); for (let i = 0; i < 25; i++) m.runFrame();
  }
  assert(m.ram[0xe042] === 2, 'Magical Tree: two real Down presses select row 3 (E042=2)');
  m.keyboard.setKey(8, 0, true); for (let i = 0; i < 6; i++) m.runFrame();
  m.keyboard.setKey(8, 0, false); for (let i = 0; i < 180; i++) m.runFrame();
  assert(m.ram[0xe002] === 0x50, 'Magical Tree: keyboard 1-player mode selected (E002=0x50)');
  const satBase = ((m.vdp.regs[5] & 0x7f) << 7);
  const px = () => {
    let xs = [];
    for (let k = 8; k < 12; k++) xs.push(m.vdp.vram[satBase + k * 4 + 1]);
    return xs;
  };
  const x0 = px();
  m.keyboard.setKey(8, 7, true); for (let i = 0; i < 30; i++) m.runFrame(); m.keyboard.setKey(8, 7, false);
  for (let i = 0; i < 4; i++) m.runFrame();
  const x1 = px();
  assert(x1[0] > x0[0], `Magical Tree: holding Right moves player (${x0[0]} -> ${x1[0]})`);
  m.keyboard.setKey(8, 4, true); for (let i = 0; i < 30; i++) m.runFrame(); m.keyboard.setKey(8, 4, false);
  for (let i = 0; i < 4; i++) m.runFrame();
  const x2 = px();
  assert(x2[0] < x1[0], `Magical Tree: holding Left moves player back (${x1[0]} -> ${x2[0]})`);
  const ys0 = []; for (let k = 8; k < 12; k++) ys0.push(m.vdp.vram[satBase + k * 4]);
  m.keyboard.setKey(8, 0, true); for (let i = 0; i < 6; i++) m.runFrame(); m.keyboard.setKey(8, 0, false);
  for (let i = 0; i < 10; i++) m.runFrame();
  let changed = 0; for (let k = 8; k < 12; k++) if (m.vdp.vram[satBase + k * 4] !== ys0[k - 8]) changed++;
  assert(changed > 0, 'Magical Tree: Space makes player jump (sprite Y changes)');
}
