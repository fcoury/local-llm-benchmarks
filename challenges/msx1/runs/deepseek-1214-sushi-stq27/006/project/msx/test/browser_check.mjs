// Minimal dependency-free Chrome DevTools Protocol client for browser checks.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire('/Users/LOCAL_USER/');
const WS = require('ws');

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '../..');

export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

export class BrowserPage {
  constructor(wsUrl) {
    this.ws = new WS(wsUrl);
    this.ready = new Promise((resolve, reject) => {
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
    });
    this.seq = 0;
    this.pending = new Map();
    this.ws.on('message', (data) => {
      const msg = JSON.parse(String(data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
      }
    });
  }
  static async attach(port) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const entry = list.find((x) => x.type === 'page');
    const page = new BrowserPage(entry.webSocketDebuggerUrl);
    page.proc = null; page.port = port;
    await page.ready;
    await page.waitFor(`document.getElementById('screen') && document.readyState === 'complete' && document.getElementById('rom').options.length > 1`);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
    return page;
  }
  static async launch(url = 'about:blank', fixedPort = 0) {
    const port = fixedPort || 9300 + Math.floor(Math.random() * 400);
    const shell = '/Users/LOCAL_USER/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell';
    const proc = spawn(process.env.CHROMIUM || shell, [
      '--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required',
      `--remote-debugging-port=${port}`, '--user-data-dir=/tmp/msx-cdp-' + port, url
    ], { stdio: 'ignore', detached: true });
    let page = null;
    for (let i = 0; i < 80 && !page; i++) {
      await sleep(100);
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const entry = list.find((x) => x.type === 'page');
        if (entry) page = new BrowserPage(entry.webSocketDebuggerUrl);
      } catch {}
    }
    if (!page) { proc.kill(); throw new Error('Could not start Chromium'); }
    page.proc = proc; page.port = port;
    await page.ready;
    await page.waitFor(`document.readyState === 'complete'`);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
    return page;
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails));
    return r.result.value;
  }
  async waitFor(expr, timeout = 30000) {
    const t0 = Date.now();
    for (;;) {
      if (await this.eval(`Boolean(${expr})`)) return;
      if (Date.now() - t0 > timeout) throw new Error('Timed out waiting for: ' + expr);
      await sleep(100);
    }
  }
  async navigate(url) {
    const r = await this.send('Page.navigate', { url });
    console.log('navigate result', JSON.stringify(r));
    await sleep(1200);
    console.log('nav eval', await this.eval(`location.href + ':' + document.readyState`));
  }
  async screenshot(file, clip) {
    const params = { format: 'png', fromSurface: true };
    if (clip) params.clip = clip;
    const r = await this.send('Page.captureScreenshot', params);
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }
  async canvasPng(file) {
    const url = await this.eval(`document.getElementById('screen').toDataURL('image/png')`);
    fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    return file;
  }
  async key(code, key, keyCode) {
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: keyCode });
    await sleep(60);
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: keyCode });
  }
  async keyDown(code, key, keyCode) {
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: keyCode });
  }
  async keyUp(code, key, keyCode) {
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: keyCode });
  }
  async close() {
    this.ws.close();
    if (this.proc) { try { process.kill(-this.proc.pid, 'SIGKILL'); } catch {} }
  }
}

export async function loadGame(page, romName, biosName = 'cbios_msx1.rom', mapper = 'linear') {
  await page.eval(`document.getElementById('bios').value = ${JSON.stringify(biosName)};
    document.getElementById('rom').value = ${JSON.stringify(romName)};
    document.getElementById('mapper').value = ${JSON.stringify(mapper)};
    document.getElementById('load').click(); true`);
  await page.waitFor(`window.msx && window.msx.machine && window.msx.running && document.getElementById('romsize').textContent.includes(${JSON.stringify(romName)})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log('browser_check helper loaded');
}
