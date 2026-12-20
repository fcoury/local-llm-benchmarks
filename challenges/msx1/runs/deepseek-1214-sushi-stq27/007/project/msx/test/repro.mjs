// Reproduce the three reported issues in the actual web UI with C-BIOS.
import fs from 'node:fs';
import path from 'node:path';
import { BrowserPage, sleep, loadGame } from './browser_check.mjs';
const out = process.argv[2] || '/tmp/msx-repro';
fs.mkdirSync(out, { recursive: true });
const page = await BrowserPage.attach(9410);
console.log('launched');
try {
  console.log('attached');
  await page.waitFor(`window.msx && window.msx.running`);
  console.log('booted');
  await page.canvasPng(path.join(out, 'raven-default-0.png'));
  await sleep(3000);
  await page.canvasPng(path.join(out, 'raven-default-1.png'));

  // Antarctic Adventure title, select 2-player keyboard (or 2), fall centered
  await loadGame(page, 'antartic-adventure.rom');
  await sleep(4500);
  await page.canvasPng(path.join(out, 'aa-title.png'));
  await page.key('Digit2', '2', 50);
  await sleep(900);
  for (let i = 0; i < 30; i++) {
    await page.canvasPng(path.join(out, `aa-${String(i).padStart(2, '0')}.png`));
    await sleep(250);
  }

  // Magical Tree menu
  await loadGame(page, 'magical-tree.rom');
  await sleep(2500);
  await page.canvasPng(path.join(out, 'mt-title-0.png'));
  await sleep(1500);
  await page.canvasPng(path.join(out, 'mt-menu.png'));
  await page.key('ArrowDown', 'ArrowDown', 40);
  await page.key('ArrowDown', 'ArrowDown', 40);
  await sleep(250);
  await page.canvasPng(path.join(out, 'mt-menu-selected.png'));
  await page.key('Space', ' ', 32);
  await sleep(700);
  await page.canvasPng(path.join(out, 'mt-stage0.png'));
  await page.keyDown('ArrowRight', 'ArrowRight', 39);
  await sleep(1100);
  await page.keyUp('ArrowRight', 'ArrowRight', 39);
  await sleep(150);
  await page.canvasPng(path.join(out, 'mt-right.png'));
  await page.key('Space', ' ', 32);
  await sleep(260);
  await page.canvasPng(path.join(out, 'mt-space.png'));
  await page.keyDown('ArrowLeft', 'ArrowLeft', 37);
  await sleep(1100);
  await page.keyUp('ArrowLeft', 'ArrowLeft', 37);
  await sleep(150);
  await page.canvasPng(path.join(out, 'mt-left.png'));
  await page.keyDown('ArrowRight', 'ArrowRight', 39);
  await sleep(800);
  await page.keyUp('ArrowRight', 'ArrowRight', 39);
  await sleep(150);
  await page.canvasPng(path.join(out, 'mt-right2.png'));
  console.log('wrote', out);
} finally {
  await page.close();
}
