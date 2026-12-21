// Browser host for the MSX1 machine: fetches the BIOS and cartridge images that
// sit next to this file, drives the frame loop, paints the VDP frame onto a
// canvas, feeds the PSG to Web Audio and maps PC keys to the MSX matrix.
//
// Nothing here is needed by the emulator core, so the core stays testable from
// node (see tools/*.mjs).

import { Machine } from './machine.js';
import { TMS9918, TMS9928 } from './vdp.js';
import { MAPPER_TYPES, detectType } from './mappers.js';

// The TMS9918 draws 256x192 of a 228x262 line raster; what is left of a TV
// picture is the border.  8 pixels on each side looks right.
const BW = 8, BH = 8;
const CW = 256 + BW * 2, CH = 192 + BH * 2;

const STATE_KEY = 'msx1.state';
const JOY_KEYS = {
  ArrowUp: 0, ArrowDown: 1, ArrowLeft: 2, ArrowRight: 3, KeyZ: 4, KeyX: 5,
};
// Keys the page itself would otherwise swallow.
const CAPTURED = new Set([
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'Tab', 'Backspace', 'Enter',
  'NumpadEnter', 'Escape', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Home', 'Insert', 'Delete', 'CapsLock',
]);

const el = {};
let machine = null;
let ctx = null, image = null, image32 = null;
const conv = new Map();

let running = true;
let turbo = false;
let lastTs = 0, acc = 0;
let videoFrames = 0, emuFrames = 0, statAt = 0, fpsText = '';

let manifest = { bios: [], rom: [] };
let inserted = null;            // { name, bytes, mapper }
let hzForced = false;           // the region came from the URL or the menu, not a cart hint
let biosName = '';

let actx = null, proc = null, gain = null;
let soundOn = false;
let volume = 0.6;

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------
export async function boot() {
  for (const id of ['bios', 'hz', 'power', 'reset', 'pause', 'turbo', 'sound', 'vol', 'fs',
    'screen', 'stage', 'mapper', 'eject', 'romlist', 'file', 'capture', 'joykeys',
    'save', 'load', 'snap', 'stateinfo', 'status']) {
    el[id] = document.getElementById(id);
  }
  ctx = el.screen.getContext('2d', { alpha: false });
  image = ctx.createImageData(CW, CH);
  image32 = new Uint32Array(image.data.buffer);

  manifest = await loadManifest();
  // ?hz=50 / ?hz=60 picks the VDP for this page load, so a capture is
  // reproducible from its address alone.
  const q = new URLSearchParams(location.search);
  const qhz = Number(q.get('hz'));
  if (qhz === 50 || qhz === 60) { el.hz.value = String(qhz); hzForced = true; }
  fillBiosList();
  fillMapperList();
  fillRomList();
  wireUi();
  fit();

  await rebuild();
  running = true;
  lastTs = 0;
  requestAnimationFrame(loop);
  setStatus('ready');

  // Console handle: msx.machine, msx.insert('pac-01.rom'), msx.key('Space', true)
  window.msx = {
    get machine() { return machine; },
    insert: (name) => {
      const r = manifest.rom.find((x) => x.name === name || x.name === `${name}.rom`);
      if (!r) throw new Error(`unknown rom ${name}`);
      return insertRom(r);
    },
    eject, insertRom, key: (code, down = true) => machine && (down ? machine.keyDown(code) : machine.keyUp(code)),
    pause: setPause, turbo: setTurbo, sound: setSound, rebuild, restart, saveState, loadStateText,
    // Advance to an exact frame inside the real page and repaint it, so
    // tools/browser-shot.mjs can compare the browser screen with the headless
    // render of the same frame.
    step(n = 1) { for (let i = 0; i < n; i++) machine.runFrame(); paint(); },
    // Advance to an exact frame inside the real page and repaint it, so
    // tools/browser-shot.mjs can compare the browser screen with the headless
    // render of the same frame.
    step(n = 1) { for (let i = 0; i < n; i++) machine.runFrame(); paint(); },
    manifest: () => manifest,
    get audio() { return actx; },
    // Distinct colours currently on the canvas, used by tools/browser-check.mjs.
    canvasColors() {
      const c = el.screen;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const s = new Set();
      for (let i = 0; i < d.length; i += 4) s.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
      return s.size;
    },
    screenColors() { return new Set(machine.vdp.frame).size; },
  };
}

async function loadManifest() {
  try {
    const r = await fetch('manifest.json', { cache: 'no-store' });
    if (r.ok) return await r.json();
  } catch (e) { /* fall through to the built-in defaults */ }
  return {
    bios: [{ name: 'cbios_msx1.rom', path: 'bios/cbios_msx1.rom', size: 49152 }],
    rom: [],
  };
}

async function fetchBytes(path) {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

// ---------------------------------------------------------------------------
// machine lifecycle
// ---------------------------------------------------------------------------
function selectedBios() {
  return manifest.bios.find((b) => b.name === el.bios.value) || manifest.bios[0];
}

async function rebuild(withPowerUp = true) {
  const hz = Number(el.hz.value);
  machine = new Machine({ vdp: hz === 50 ? TMS9928 : TMS9918 });
  machine.onFrame = () => { emuFrames++; };
  const bios = selectedBios();
  biosName = bios ? bios.name : '';
  const bytes = await fetchBytes(bios.path);
  machine.loadBios(bytes, bios.name);
  if (inserted) machine.loadCart(inserted.bytes, el.mapper.value, inserted.name);
  if (withPowerUp) machine.powerUp();
  clearAudioBuffer();
  acc = 0;
}

function restart() {
  machine.powerUp();
  machine.clearKeys();
  machine.clearJoystick();
  clearAudioBuffer();
  acc = 0;
}

function applyCart() {
  if (!inserted) {
    machine.ejectCart();
  } else {
    machine.loadCart(inserted.bytes, el.mapper.value, inserted.name);
  }
  restart();
}

async function insertRom(entry) {
  const bytes = entry.bytes || await fetchBytes(entry.path);
  const mapper = el.mapper.value && el.mapper.value !== 'auto'
    ? el.mapper.value : (entry.mapper || detectType(bytes));
  inserted = { name: entry.name, bytes, mapper };
  if (Array.from(el.mapper.options).some((o) => o.value === mapper)) el.mapper.value = mapper;
  // The 50/60 Hz choice belongs to the machine, not to the cartridge - but a
  // cart's work-per-frame budget was written against the machine it was sold
  // for, and software that builds a screen inside its vsync handler can only
  // finish it inside the interrupt window it counts on.  `hz` in the manifest
  // names that machine; the URL parameter and the menu always win over it.
  const want = Number(entry.hz) || 60;
  if (!hzForced && (want === 50 || want === 60) && Number(el.hz.value) !== want) {
    el.hz.value = String(want);
    await rebuild();
    setStatus(`VDP set to ${want} Hz for ${entry.title || entry.name}`);
  }
  fillRomList();
  applyCart();
  setStatus(`inserted ${entry.name} (${bytes.length} bytes, mapper ${mapper})`);
}

function eject() {
  inserted = null;
  fillRomList();
  applyCart();
  setStatus('cartridge ejected');
}

// ---------------------------------------------------------------------------
// frame loop
// ---------------------------------------------------------------------------
function loop(ts) {
  requestAnimationFrame(loop);
  if (!lastTs) lastTs = ts;
  let dt = (ts - lastTs) / 1000;
  lastTs = ts;
  if (dt > 0.25) dt = 0.25;            // the tab was hidden: do not catch up
  if (running && machine) {
    acc += dt * machine.hz * (turbo ? 3 : 1);
    let n = Math.floor(acc);
    if (n > 0) {
      acc -= n;
      const cap = turbo ? 12 : 4;
      if (n > cap) n = cap;
      for (let i = 0; i < n; i++) machine.runFrame();
    }
  } else {
    acc = 0;
  }
  paint();
  videoFrames++;
  if (ts - statAt > 250) {
    const secs = (ts - statAt) / 1000;
    fpsText = `${(videoFrames / secs).toFixed(0)} video · ${(emuFrames / secs).toFixed(0)} emu`;
    videoFrames = 0; emuFrames = 0; statAt = ts;
    updateStatus();
  }
}

function rgba(c) {
  let v = conv.get(c);
  if (v === undefined) {
    v = 0xff000000 | ((c & 0xff) << 16) | (c & 0xff00) | ((c >> 16) & 0xff);
    conv.set(c, v);
  }
  return v;
}

function paint() {
  const vdp = machine.vdp;
  image32.fill(rgba(vdp.borderColor));
  const fr = vdp.frame;
  for (let y = 0; y < 192; y++) {
    let d = (y + BH) * CW + BW;
    const end = d + 256;
    let s = y * 256;
    while (d < end) image32[d++] = rgba(fr[s++]);
  }
  ctx.putImageData(image, 0, 0);
}

function fit() {
  const box = el.stage.getBoundingClientRect();
  const scale = Math.max(1, Math.min(Math.floor((box.width - 8) / CW), Math.floor((box.height - 8) / CH)));
  el.screen.style.width = CW * scale + 'px';
  el.screen.style.height = CH * scale + 'px';
}

// ---------------------------------------------------------------------------
// audio
// ---------------------------------------------------------------------------
function ensureAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return actx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  actx = new AC();
  gain = actx.createGain();
  gain.gain.value = volume;
  proc = actx.createScriptProcessor(2048, 0, 2);
  proc.onaudioprocess = pullAudio;
  proc.connect(gain);
  gain.connect(actx.destination);
  return actx;
}

function pullAudio(e) {
  const chL = e.outputBuffer.getChannelData(0);
  const chR = e.outputBuffer.getChannelData(1);
  const need = chL.length;
  chL.fill(0);
  chR.fill(0);
  if (!machine || !soundOn) return;
  const fifo = machine.audio;
  // The frame loop produces one chip-second per real second; if the browser
  // stalls the queue grows, so drop old samples instead of lagging forever.
  if (fifo.n > 8192) { const drop = fifo.n - 4096; fifo.r = (fifo.r + drop) & fifo.mask; fifo.n -= drop; fifo.frac = 0; }
  const buf = machine.audioSamples;
  let off = 0, guard = 0;
  while (off < need && guard++ < 4) {
    const got = machine.collectAudio(buf, actx.sampleRate);
    if (got <= 0) break;
    for (let i = 0; i < got; i++) {
      chL[off + i] = buf[i * 2];
      chR[off + i] = buf[i * 2 + 1];
    }
    off += got;
  }
}

function clearAudioBuffer() { if (machine) machine.audio.clear(); }

function setSound(on) {
  soundOn = on;
  if (on) ensureAudio();
  if (gain) gain.gain.value = volume;
  el.sound.textContent = on ? 'Sound on' : 'Sound off';
  el.sound.classList.toggle('on', on);
}

// ---------------------------------------------------------------------------
// UI wiring
// ---------------------------------------------------------------------------
function wireUi() {
  el.bios.onchange = async () => { await rebuild(); setStatus('bios swapped, cold start'); };
  el.hz.onchange = async () => { hzForced = true; await rebuild(); };
  el.power.onclick = () => { restart(); setStatus('power on'); };
  el.reset.onclick = () => { machine.softReset(); setStatus('soft reset (NMI)'); };
  el.pause.onclick = () => setPause(!running);
  el.turbo.onclick = () => setTurbo(!turbo);
  el.sound.onclick = () => setSound(!soundOn);
  el.vol.oninput = () => { volume = el.vol.value / 100; if (gain) gain.gain.value = volume; };
  el.fs.onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else el.stage.requestFullscreen && el.stage.requestFullscreen();
  };
  el.mapper.onchange = () => { if (inserted) applyCart(); };
  el.eject.onclick = eject;
  el.file.onchange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    if (files.some((f) => /(^|\.)rom$/i.test(f.name) || /\.(rom|bin)$/i.test(f.name))) {
      const f = files.find((x) => /\.(rom|bin)$/i.test(x.name));
      await insertRom({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    } else if (files[0].name.endsWith('.json')) {
      loadStateText(await files[0].text());
    }
    e.target.value = '';
  };
  el.save.onclick = () => saveState();
  el.load.onclick = () => loadStateText(localStorage.getItem(STATE_KEY));
  el.snap.onclick = snapshot;

  window.addEventListener('resize', () => { fit(); });
  document.addEventListener('fullscreenchange', () => setTimeout(fit, 60));

  // drag a ROM (or a saved state) onto the screen
  const stage = el.stage;
  window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
  window.addEventListener('dragleave', () => document.body.classList.remove('dragging'));
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    document.body.classList.remove('dragging');
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    if (/\.json$/i.test(f.name)) loadStateText(await f.text());
    else await insertRom({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  });

  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  window.addEventListener('blur', () => { if (machine) { machine.clearKeys(); machine.clearJoystick(); } });
  el.screen.addEventListener('mousedown', () => { el.screen.focus(); if (!soundOn) setSound(true); });
}

function setPause(p) {
  running = !p;
  el.pause.textContent = p ? 'Resume' : 'Pause';
  el.pause.classList.toggle('on', p);
}

function setTurbo(t) {
  turbo = t;
  el.turbo.classList.toggle('on', t);
}

function wantKeys(e) {
  if (el.capture.checked) return !isFormField(e.target);
  return !isFormField(e.target) && document.activeElement === el.screen;
}

function isFormField(t) {
  return t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
}

function onKey(e) {
  const code = e.code;
  if (e.type === 'keydown' && code === 'F10' && !e.ctrlKey && !e.altKey) { setPause(!running); e.preventDefault(); return; }
  if (e.type === 'keydown' && code === 'F9' && !e.ctrlKey && !e.altKey) { setTurbo(!turbo); e.preventDefault(); return; }
  if (!machine || !wantKeys(e)) return;
  const down = e.type === 'keydown';
  const known = down ? machine.keyDown(code) : machine.keyUp(code);
  if (el.joykeys.checked && code in JOY_KEYS) machine.setJoystick(0, JOY_KEYS[code], down);
  if (known || CAPTURED.has(code)) e.preventDefault();
  // Browsers only let a page make noise after a gesture, and a keypress is one.
  if (down && !soundOn) setSound(true);
}

function fillBiosList() {
  el.bios.innerHTML = '';
  for (const b of manifest.bios) {
    const o = document.createElement('option');
    o.value = b.name;
    o.textContent = `${b.name}  (${(b.size / 1024) | 0} kB)`;
    el.bios.appendChild(o);
  }
}

function fillMapperList() {
  el.mapper.innerHTML = '';
  for (const t of MAPPER_TYPES) {
    const o = document.createElement('option');
    o.value = t;
    o.textContent = t;
    el.mapper.appendChild(o);
  }
  el.mapper.value = 'auto';
}

function fillRomList() {
  el.romlist.innerHTML = '';
  for (const r of manifest.rom) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.textContent = r.title || r.name.replace(/\.rom$/i, '');
    if (inserted && inserted.name === r.name) b.classList.add('sel');
    b.onclick = () => insertRom(r);
    const meta = document.createElement('em');
    meta.textContent = `${(r.size / 1024) | 0}k ${r.mapper}${r.hz ? ` · ${r.hz}Hz` : ''}`;
    li.append(b, meta);
    el.romlist.appendChild(li);
  }
  if (!manifest.rom.length) {
    const li = document.createElement('li');
    li.className = 'hint';
    li.textContent = 'no rom/manifest entries - drop a .rom on the screen';
    el.romlist.appendChild(li);
  }
}

// ---------------------------------------------------------------------------
// state / screenshots
// ---------------------------------------------------------------------------
function bytesToB64(arr) {
  const u = arr instanceof Uint8Array ? arr : Uint8Array.from(arr);
  let s = '';
  const CH2 = 0x8000;
  for (let i = 0; i < u.length; i += CH2) {
    s += String.fromCharCode.apply(String, Array.from(u.subarray(i, i + CH2)));
  }
  return btoa(s);
}

function b64ToBytes(s) {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

function saveState() {
  const s = machine.getState();
  s.ram = bytesToB64(s.ram);
  s.vdp.vram = bytesToB64(s.vdp.vram);
  s.bios = biosName;
  // `s.cart` belongs to the mapper; the file names live in their own field.
  s.meta = inserted ? { name: inserted.name, mapper: el.mapper.value } : null;
  const text = JSON.stringify(s);
  try {
    localStorage.setItem(STATE_KEY, text);
    el.stateinfo.textContent = `saved ${new Date().toLocaleTimeString()} (${(text.length / 1024) | 0} kB)`;
    setStatus(`state saved (${(text.length / 1024) | 0} kB)`);
  } catch (e) {
    setStatus('could not save: ' + e.message);
  }
}

function loadStateText(text) {
  if (!text) { setStatus('no saved state'); return; }
  let s;
  try { s = JSON.parse(text); } catch (e) { setStatus('state file is not JSON'); return; }
  if (!s.cpu || !s.vdp) { setStatus('not an MSX1 state file'); return; }
  const want = s.meta || s.cart;
  if (want && want.name && (!inserted || inserted.name !== want.name)) {
    setStatus(`state expects ${want.name}; insert it first`);
    return;
  }
  s.ram = b64ToBytes(s.ram);
  s.vdp.vram = b64ToBytes(s.vdp.vram);
  machine.setState(s);
  setStatus('state loaded');
}

function snapshot() {
  el.screen.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `msx1-${Date.now()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
}

// ---------------------------------------------------------------------------
// status line
// ---------------------------------------------------------------------------
function setStatus(msg) { el.status.textContent = msg; }

function updateStatus() {
  const v = machine.vdp, c = machine.cpu, t = v.tablesNow();
  const regs = Array.from(v.reg).map((x) => x.toString(16).padStart(2, '0')).join(' ');
  const cart = inserted ? `${inserted.name} [${el.mapper.value}]` : 'no cartridge';
  setStatus(
    `${fpsText} | ${machine.hz} Hz ${running ? '' : 'PAUSED '}${turbo ? 'TURBO ' : ''}| ` +
    `bios ${biosName} | ${cart}\n` +
    `mode ${t.mode}  regs ${regs}  blank ${v.displayOn ? 'no' : 'yes'}  status ${v.status.toString(16)}  ` +
    `pc ${c.pc.toString(16).padStart(4, '0')}  af ${c.af.toString(16).padStart(4, '0')}  hl ${c.hl.toString(16).padStart(4, '0')}  ` +
    `sp ${c.sp.toString(16).padStart(4, '0')}  im ${c.im}  iff1 ${c.iff1 ? 1 : 0}  frames ${v.frames}`
  );
}
