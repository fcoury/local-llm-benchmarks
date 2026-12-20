import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const serverPort = 8127;
const debugPort = 9333;
const baseURL = `http://127.0.0.1:${serverPort}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class CDPClient {
  constructor(url) {
    this.url = new URL(url);
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.nextId = 1;
    this.pending = new Map();
    this.connected = false;
  }

  async connect() {
    const key = crypto.randomBytes(16).toString('base64');
    this.socket = net.connect(Number(this.url.port), this.url.hostname);
    await new Promise((resolve, reject) => {
      this.socket.once('connect', resolve);
      this.socket.once('error', reject);
    });
    const request = [
      `GET ${this.url.pathname} HTTP/1.1`,
      `Host: ${this.url.host}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${key}`,
      'Sec-WebSocket-Version: 13',
      '\r\n',
    ].join('\r\n');
    let handshake = Buffer.alloc(0);
    await new Promise((resolve, reject) => {
      const onData = (data) => {
        handshake = Buffer.concat([handshake, data]);
        const end = handshake.indexOf('\r\n\r\n');
        if (end < 0) return;
        this.socket.off('data', onData);
        const header = handshake.subarray(0, end).toString();
        if (!header.includes(' 101 ')) {
          reject(new Error(`WebSocket handshake failed: ${header}`));
          return;
        }
        this.buffer = handshake.subarray(end + 4);
        this.connected = true;
        resolve();
      };
      this.socket.on('data', onData);
      this.socket.once('error', reject);
      this.socket.write(request);
    });
    this.socket.on('data', (data) => this.receive(data));
    this.socket.on('error', (error) => this.rejectAll(error));
    this.socket.on('close', () => this.rejectAll(new Error('CDP socket closed')));
    if (this.buffer.length) this.receive(Buffer.alloc(0));
    return this;
  }

  receive(data) {
    this.buffer = Buffer.concat([this.buffer, data]);
    while (this.buffer.length >= 2) {
      const first = this.buffer[0];
      const second = this.buffer[1];
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        length = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLength = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLength + length) return;
      let payload = this.buffer.subarray(offset + maskLength, offset + maskLength + length);
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buffer = this.buffer.subarray(offset + maskLength + length);
      if (opcode === 8) {
        this.socket.end();
        continue;
      }
      if (opcode === 9) {
        this.sendFrame(10, payload);
        continue;
      }
      if (opcode !== 1) continue;
      let message;
      try { message = JSON.parse(payload.toString()); } catch { continue; }
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject, timer } = this.pending.get(message.id);
        this.pending.delete(message.id);
        clearTimeout(timer);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      }
    }
  }

  sendFrame(opcode, payload) {
    const mask = crypto.randomBytes(4);
    let header;
    if (payload.length < 126) {
      header = Buffer.from([0x80 | opcode, 0x80 | payload.length]);
    } else if (payload.length < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(payload.length, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(payload.length), 2);
    }
    const masked = Buffer.from(payload);
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
    this.socket.write(Buffer.concat([header, mask, masked]));
  }

  send(method, params = {}) {
    if (!this.connected) return Promise.reject(new Error('CDP is not connected'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 15000);
      this.pending.set(id, { resolve, reject, timer });
      this.sendFrame(1, Buffer.from(JSON.stringify({ id, method, params })));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }

  rejectAll(error) {
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.pending.clear();
  }

  close() {
    this.connected = false;
    this.socket?.end();
  }
}

async function waitFor(fn, timeout = 30000, interval = 100) {
  const start = Date.now();
  let lastError;
  while (Date.now() - start < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) { lastError = error; }
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for browser condition${lastError ? `: ${lastError.message}` : ''}`);
}

async function getPageSocket() {
  await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
    return response.ok;
  }, 15000);
  const pages = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const page = pages.find((entry) => entry.type === 'page');
  if (!page) throw new Error('Chromium did not provide a page target');
  return page.webSocketDebuggerUrl;
}

async function main() {
  const profile = await mkdtemp(path.join(tmpdir(), 'msx-chromium-'));
  const server = spawn(process.execPath, ['server.js', String(serverPort)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let chromium;
  let client;
  try {
    await waitFor(async () => (await fetch(`${baseURL}/api/files`)).ok, 10000);
    chromium = spawn(process.env.CHROMIUM || 'chromium', [
      '--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
      `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`,
      '--window-size=900,700', 'about:blank',
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    const socketURL = await getPageSocket();
    client = await new CDPClient(socketURL).connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Page.navigate', { url: `${baseURL}/?bios=cbios_msx1.rom&rom=pac-01.rom` });
    await waitFor(() => client.evaluate(`Boolean(window.__msx && window.__msx.machine)`), 30000);
    const result = await waitFor(() => client.evaluate(`(() => {
      const m = window.__msx.machine;
      if (!m || m.vdp.frameNumber < 170) return null;
      const canvas = document.querySelector('#screen');
      const data = canvas.getContext('2d').getImageData(0, 0, 256, 192).data;
      const colors = new Set();
      let nonBlack = 0;
      for (let i = 0; i < data.length; i += 4) {
        const color = data[i] + ',' + data[i + 1] + ',' + data[i + 2];
        colors.add(color);
        if (data[i] || data[i + 1] || data[i + 2]) nonBlack++;
      }
      if (colors.size < 2 || nonBlack < 100) return null;
      return { pc: m.cpu.pc, frames: m.vdp.frameNumber, mode: m.vdp.mode,
        colors: colors.size, nonBlack, cartridge: m.cartridge?.info(), status: document.querySelector('#status').textContent };
    })()`), 60000);
    console.log('browser boot:', JSON.stringify(result));
    if (!result || result.colors < 2 || result.nonBlack < 100) throw new Error('Browser canvas did not render a nonblank MSX frame');

    await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
    const pressed = await client.evaluate(`Array.from(window.__msx.machine.keyboard.pressed)`);
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
    console.log('browser keyboard:', JSON.stringify(pressed));
    if (!pressed.includes('Left')) throw new Error('Browser arrow key did not reach the MSX keyboard');

    const screenshot = await client.send('Page.captureScreenshot', { format: 'png' });
    await writeFile('/tmp/msx-browser-cdp.png', Buffer.from(screenshot.data, 'base64'));
    console.log('browser screenshot: /tmp/msx-browser-cdp.png');
    console.log('Browser smoke test passed');
  } finally {
    client?.close();
    chromium?.kill('SIGTERM');
    server.kill('SIGTERM');
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
