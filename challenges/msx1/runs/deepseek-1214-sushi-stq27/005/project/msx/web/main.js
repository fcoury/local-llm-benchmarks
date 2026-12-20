// Browser front-end for the MSX1 emulator.
// Uses the same ES modules as the Node test harness: ../emu/machine.js.
import { MSX, createMapper, FPS } from '/emu/machine.js';
import { COLORS } from '/emu/machine.js';

const $ = (id) => document.getElementById(id);
const canvas = $('screen');
const ctx = canvas.getContext('2d');
const imageData = ctx.createImageData(256, 192);
const pixels = new Uint32Array(imageData.data.buffer);

// ---- Keyboard matrix: "Most used International Matrix" (msx.org wiki: Keyboard) ----
// Rows 0..10, bit 7..0. Bit value = (key target) or null.
const K = {
  // row 0: digits/symbols (main unshifted char in the first listed column per bit)
  0: { 7: '7', 6: '6', 5: '5', 4: '4', 3: '3', 2: '2', 1: '1', 0: '0' },
  // row 1: punctuation
  1: { 7: ';', 6: ']', 5: '[', 4: '\\', 3: '=', 2: '-', 1: '9', 0: '8' },
  // row 2: letters
  2: { 7: 'b', 6: 'a', 5: null, /* ACCENT / dead key */ 4: '/', 3: '.', 2: ',', 1: '`', 0: "'" },
  3: { 7: 'j', 6: 'i', 5: 'h', 4: 'g', 3: 'f', 2: 'e', 1: 'd', 0: 'c' },
  4: { 7: 'r', 6: 'q', 5: 'p', 4: 'o', 3: 'n', 2: 'm', 1: 'l', 0: 'k' },
  5: { 7: 'z', 6: 'y', 5: 'x', 4: 'w', 3: 'v', 2: 'u', 1: 't', 0: 's' },
  // row 6: F3 F2 F1 CODE CAPS GRAPH CTRL SHIFT
  6: { 7: 'F3', 6: 'F2', 5: 'F1', 4: 'CODE', 3: 'CAPS', 2: 'GRAPH', 1: 'CTRL', 0: 'SHIFT' },
  // row 7: RET SELECT BS STOP TAB ESC F5 F4
  7: { 7: 'RET', 6: 'SELECT', 5: 'BS', 4: 'STOP', 3: 'TAB', 2: 'ESC', 1: 'F5', 0: 'F4' },
  // row 8: → ↓ ↑ ← DEL INS HOME SPACE
  8: { 7: 'RIGHT', 6: 'DOWN', 5: 'UP', 4: 'LEFT', 3: 'DEL', 2: 'INS', 1: 'HOME', 0: 'SPACE' },
  // row 9: keypad 4 3 2 1 0 / + *
  9: { 7: 'KP4', 6: 'KP3', 5: 'KP2', 4: 'KP1', 3: 'KP0', 2: 'KP/', 1: 'KP+', 0: 'KP*' },
  // row 10: keypad . , - 9 8 7 6 5
  10: { 7: 'KP.', 6: 'KP,', 5: 'KP-', 4: 'KP9', 3: 'KP8', 2: 'KP7', 1: 'KP6', 0: 'KP5' },
};
const KEYMAP = {}; // logical name -> {row, bit}
for (const [row, bits] of Object.entries(K)) {
  for (const [bit, name] of Object.entries(bits)) {
    if (name) KEYMAP[name] = { row: Number(row), bit: Number(bit) };
  }
}

// Map KeyboardEvent.code (physical key) to matrix cell.
const CODE_TO = {
  Digit0: '0', Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4',
  Digit5: '5', Digit6: '6', Digit7: '7', Digit8: '8', Digit9: '9',
  Semicolon: ';', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Equal: '=', Minus: '-',
  Slash: '/', Period: '.', Comma: ',', Backquote: '`', Quote: "'",
  KeyB: 'b', KeyA: 'a', KeyJ: 'j', KeyI: 'i', KeyH: 'h', KeyG: 'g',
  KeyF: 'f', KeyE: 'e', KeyD: 'd', KeyC: 'c', KeyR: 'r', KeyQ: 'q',
  KeyP: 'p', KeyO: 'o', KeyN: 'n', KeyM: 'm', KeyL: 'l', KeyK: 'k',
  KeyZ: 'z', KeyY: 'y', KeyX: 'x', KeyW: 'w', KeyV: 'v', KeyU: 'u',
  KeyT: 't', KeyS: 's',
  F3: 'F3', F2: 'F2', F1: 'F1',
  CapsLock: 'CAPS',
  ControlLeft: 'CTRL', ControlRight: 'CTRL',
  ShiftLeft: 'SHIFT', ShiftRight: 'SHIFT',
  AltLeft: 'GRAPH', AltRight: 'GRAPH',
  Enter: 'RET', NumpadEnter: 'RET',
  NumpadAdd: 'KP+', NumpadSubtract: 'KP-', NumpadMultiply: 'KP*',
  NumpadDivide: 'KP/', NumpadDecimal: 'KP.', NumpadComma: 'KP,',
  Numpad0: 'KP0', Numpad1: 'KP1', Numpad2: 'KP2', Numpad3: 'KP3', Numpad4: 'KP4',
  Numpad5: 'KP5', Numpad6: 'KP6', Numpad7: 'KP7', Numpad8: 'KP8', Numpad9: 'KP9',
  Backspace: 'BS', Tab: 'TAB', Escape: 'ESC', Delete: 'DEL', Insert: 'INS',
  Home: 'HOME', Pause: 'STOP', F4: 'F4', F5: 'F5',
  ArrowRight: 'RIGHT', ArrowDown: 'DOWN', ArrowUp: 'UP', ArrowLeft: 'LEFT',
  Space: 'SPACE',
};

// keyboard event code -> matrix cell, or null if not mapped
function cellForCode(code) {
  if (CODE_TO[code]) return KEYMAP[CODE_TO[code]] || null;
  if (code === 'PageUp') return KEYMAP.F5;
  return null;
}
// event.code -> canonical code used to release the same key (aliases)
function canonicalCode(code) {
  if (code === 'NumpadEnter') return 'Enter';
  if (code === 'ControlRight') return 'ControlLeft';
  if (code === 'ShiftRight') return 'ShiftLeft';
  if (code === 'AltRight') return 'AltLeft';
  return code;
}

// Keyboard state: set physical key down/up.
// Enter via NumpadEnter and Enter must release together; we track by matrix cell,
// not by code, to avoid stuck keys: a cell is down if any mapped code is down.
const downCodes = new Map(); // code -> {row,bit}
function keyDown(code) {
  const c = canonicalCode(code);
  const cell = cellForCode(c);
  if (!cell) return false;
  if (downCodes.has(c)) return true;
  downCodes.set(c, cell);
  machine.keyboard.setKey(cell.row, cell.bit, true);
  return true;
}
function keyUp(code) {
  const c = canonicalCode(code);
  const cell = downCodes.get(c);
  if (!cell) return false;
  downCodes.delete(c);
  machine.keyboard.setKey(cell.row, cell.bit, false);
  return true;
}
function releaseAll() {
  for (const [, cell] of downCodes) machine.keyboard.setKey(cell.row, cell.bit, false);
  downCodes.clear();
}

// ---- machine ----
let machine = null;
let running = false;
let rafId = 0;
let romName = null;
let biosName = null;
let lastTs = 0;
let framesThisSec = 0, lastFpsTs = 0;
let pausedManually = false;

function buildMachine(biosBytes, romBytes, mapperName, cartName) {
  const m = new MSX();
  m.installBios(biosBytes);
  if (romBytes) {
    if (mapperName === 'auto' || !mapperName) mapperName = 'linear';
    m.installCart(romBytes, createMapper(romBytes, mapperName), 1);
    m.bootWithCart();
  } else {
    m.bootWithoutCart();
  }
  return m;
}

function uploadPixels() {
  const fb = machine.vdp.fb;
  pixels.set(fb);
  ctx.putImageData(imageData, 0, 0);
}

function updateStats() {
  if (!machine) return;
  const r = machine.vdp.regs;
  const mode = (r[1] & 0x10) ? 'TEXT' : (r[1] & 0x08) ? 'MULTI' : (r[0] & 0x02) ? 'G2' : 'G1';
  $('mode').textContent = 'VDP ' + mode;
  $('pcstat').textContent = '0x' + machine.cpu.pc.toString(16).toUpperCase().padStart(4, '0');
}

function tick(ts) {
  if (!running) return;
  if (!lastTs) lastTs = ts;
  // Run constant number of emulated frames per animation frame, paced to ~59.9 Hz.
  // 59736 T/frame; browsers run RAF at 60 Hz (16.67 ms), one frame per RAF.
  machine.runFrame();
  framesThisSec++;
  uploadPixels();
  if (ts - lastFpsTs >= 500) {
    $('fps').textContent = Math.round(framesThisSec * 1000 / (ts - lastFpsTs)) + ' fps';
    framesThisSec = 0; lastFpsTs = ts;
    updateStats();
  }
  rafId = requestAnimationFrame(tick);
}

function startLoop() {
  if (running) return;
  running = true;
  lastTs = 0; framesThisSec = 0; lastFpsTs = 0;
  $('state').textContent = 'running';
  rafId = requestAnimationFrame(tick);
}
function stopLoop() {
  running = false;
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
  $('state').textContent = pausedManually ? 'paused' : 'stopped';
  $('fps').textContent = '-- fps';
}

// ---- sound ----
const Sound = {
  ac: null, node: null, gain: null, buf: null, bufPos: 0, timer: 0, enabled: true,
  init() {
    if (this.ac) return;
    try {
      this.ac = new AudioContext();
      this.node = this.ac.createScriptProcessor(4096, 0, 1);
      this.gain = this.ac.createGain();
      this.gain.gain.value = 0.35;
      this.node.onaudioprocess = (ev) => this.process(ev);
      this.node.connect(this.gain);
      this.gain.connect(this.ac.destination);
    } catch (e) { console.warn('audio init failed', e); }
  },
  process(ev) {
    const out = ev.outputBuffer.getChannelData(0);
    if (!this.enabled || !machine) { out.fill(0); return; }
    const psg = machine.psg;
    // PSG_CLOCK = 3579545/16 = 223.72 kHz register clock. Advance per sample = 223720.7 / sr
    const rate = this.ac.sampleRate;
    const ticksPerSample = (3579545 / 16) / rate;
    let acc = 0;
    for (let i = 0; i < out.length; i++) {
      acc += ticksPerSample;
      const n = acc | 0; acc -= n;
      if (n) psg.advance(n);
      out[i] = psg.mix() * 0.4;
    }
  },
  async resume() {
    this.init();
    if (this.ac && this.ac.state === 'suspended') { try { await this.ac.resume(); } catch {} }
  },
};

// ---- loading ----
async function loadList() {
  const r = await fetch('/api/list');
  const data = await r.json();
  const biosSel = $('bios');
  biosSel.innerHTML = '';
  for (const b of data.bios) {
    // prefer combined 48K cbios file (BIOS + logo) by default
    const o = document.createElement('option');
    o.value = b.name; o.textContent = b.name + ' (' + Math.round(b.size / 1024) + 'K)';
    if (b.name === 'cbios_msx1.rom') o.selected = true;
    biosSel.appendChild(o);
  }
  const romSel = $('rom');
  romSel.innerHTML = '';
  const opt0 = document.createElement('option');
  opt0.value = ''; opt0.textContent = '(no cartridge - boot to BASIC)';
  romSel.appendChild(opt0);
  for (const x of data.roms) {
    const o = document.createElement('option');
    o.value = x.name; o.textContent = x.name + ' (' + Math.round(x.size / 1024) + 'K)';
    romSel.appendChild(o);
  }
  const dflt = data.roms.find((x) => x.name === 'raven.rom') || data.roms[0];
  if (dflt) romSel.value = dflt.name;
  updateRomInfo();
}
function updateRomInfo() {
  const sel = $('rom');
  const opt = sel.options[sel.selectedIndex];
  $('rominfo').textContent = opt ? opt.textContent.replace(/^\(no cartridge[^)]*\)/, 'no ROM') : '';
}
async function getBytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
  return new Uint8Array(await r.arrayBuffer());
}

let lastBiosBytes = null;
async function boot() {
  stopLoop();
  releaseAll();
  biosName = $('bios').value;
  romName = $('rom').value || null;
  const mapperName = $('mapper').value;
  try {
    const [biosBytes, romBytes] = await Promise.all([
      getBytes('/bios/' + encodeURIComponent(biosName)),
      romName ? getBytes('/rom/' + encodeURIComponent(romName)) : Promise.resolve(null),
    ]);
    machine = buildMachine(biosBytes, romBytes, mapperName, romName);
    $('romsize').textContent = romName ? romName + ' ' + (romBytes.length / 1024) + 'K, mapper ' + mapperName : 'none (BASIC)';
    pausedManually = false;
    uploadPixels();
    updateStats();
    startLoop();
    Sound.resume();
  } catch (e) {
    console.error(e);
    $('state').textContent = 'error: ' + e.message;
  }
}
function reset() {
  if (!machine) return;
  stopLoop();
  releaseAll();
  machine.reset();
  // re-apply boot slot map
  if (romName) machine.bootWithCart(); else machine.bootWithoutCart();
  uploadPixels();
  updateStats();
  pausedManually = false;
  $('state').textContent = 'stopped';
  startLoop();
}

// ---- events ----
canvas.addEventListener('click', async () => {
  canvas.focus();
  await Sound.resume();
  if (machine && !running && !pausedManually) startLoop();
});
$('run').onclick = async () => { pausedManually = false; await Sound.resume(); if (machine) startLoop(); else await boot(); };
$('pause').onclick = () => { pausedManually = true; stopLoop(); $('state').textContent = 'paused'; };
$('reset').onclick = () => reset();
$('load').onclick = () => boot();
$('rom').onchange = () => updateRomInfo();
$('sound').onchange = (e) => { Sound.enabled = e.target.checked; if (Sound.gain) Sound.gain.gain.value = e.target.checked ? 0.35 : 0; };

window.addEventListener('keydown', (e) => {
  const cell = cellForCode(canonicalCode(e.code));
  if (!cell) return; // let browser shortcuts through for unmapped keys
  if (e.target && (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' || e.target.tagName === 'SELECT')) return;
  e.preventDefault();
  if (e.repeat) return;
  keyDown(e.code);
  Sound.resume();
}, { passive: false });

window.addEventListener('keyup', (e) => {
  const cell = cellForCode(canonicalCode(e.code));
  if (!cell) return;
  e.preventDefault();
  keyUp(e.code);
}, { passive: false });

window.addEventListener('blur', () => { releaseAll(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });

// expose a tiny API (useful for automated browser tests)
window.msx = {
  get machine() { return machine; },
  get running() { return running; },
  KEYMAP,
  press(code) { return keyDown(code); },
  release(code) { return keyUp(code); },
  releaseAll,
};

loadList().then(() => boot()).catch((e) => { $('state').textContent = 'load error: ' + e.message; });
