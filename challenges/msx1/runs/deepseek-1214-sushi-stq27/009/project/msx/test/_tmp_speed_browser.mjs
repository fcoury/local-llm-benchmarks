import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { BrowserPage, sleep } from './_tmp_bc.mjs';

const CHROME = '/Users/LOCAL_USER/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell';
const profile = fs.mkdtempSync('/tmp/msx-speed-prof-');
const port = 9500 + Math.floor(Math.random() * 200);
const proc = spawn(CHROME, [
  '--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required',
  '--use-mock-keychain', '--password-store=basic', '--headless',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--window-size=1200,900', 'about:blank'
], { stdio: 'ignore', detached: true });
let page;
try {
  let entry = null;
  for (let i = 0; i < 100 && !entry; i++) {
    await sleep(100);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      entry = list.find((x) => x.type === 'page');
    } catch {}
  }
  if (!entry) throw new Error('no chrome');
  page = new BrowserPage(entry.webSocketDebuggerUrl);
  page.port = port; page.proc = proc;
  await page.ready;
  await page.send('Page.enable'); await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.navigate('http://127.0.0.1:18080/');
  await page.waitFor(`window.msx && window.msx.running`, 15000);
  // load AA
  await page.eval(`document.getElementById('rom').value = 'antartic-adventure.rom'; document.getElementById('load').click(); true`);
  await page.waitFor(`window.msx.machine && window.msx.running && document.getElementById('romsize').textContent.includes('antartic-adventure')`, 15000);
  await sleep(4500);
  // start game with 2
  await page.key('Digit2', '2', 50);
  await sleep(1000);
  const m0 = await page.eval(`(() => { const m = window.msx.machine; return { now: m.now, frame: m.frameCount, e0e3: m.ram[0xe0e3], t: performance.now() }; })()`);
  await sleep(10000);
  const m1 = await page.eval(`(() => { const m = window.msx.machine; return { now: m.now, frame: m.frameCount, e0e3: m.ram[0xe0e3], t: performance.now(), fps: document.getElementById('fps').textContent }; })()`);
  console.log(JSON.stringify(m0), JSON.stringify(m1));
  const elapsed = (m1.t - m0.t) / 1000;
  console.log('wall', elapsed.toFixed(2), 's; frames', m1.frame - m0.frame, 'fps', ((m1.frame - m0.frame) / elapsed).toFixed(1),
    '; countdown', m0.e0e3, '->', m1.e0e3, '; fps label', m1.fps);
  // instrument tick: count how many runFrame calls and callbacks occur in 2 seconds
  await page.eval(`window.__cnt = { frames: 0, cbs: 0, orig: window.msx.machine.runFrame.bind(window.msx.machine) }; (function wrap(){ const m = window.msx.machine; const o = m.runFrame.bind(m); m.runFrame = function(){ window.__cnt.frames++; return o(); }; let rafCallbacks = 0; const origRaf = window.requestAnimationFrame; })(); true`);
} finally {
  try { page && await page.close(); } catch {}
  try { process.kill(-proc.pid, 'SIGKILL'); } catch {}
  await sleep(200);
  fs.rmSync(profile, { recursive: true, force: true });
}
