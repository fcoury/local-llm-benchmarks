// Browser front-end for the MSX1 emulator.
// Uses the same ES modules as the Node test harness: ../emu/machine.js.
import { MSX, createMapper, FPS, CPU_CLOCK, CYCLES_PER_FRAME } from '/emu/machine.js';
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
let framesThisSec = 0, lastFpsTs = 0;
let pausedManually = false;
// ---- wall-clock frame pacing ----
// requestAnimationFrame fires at the display's refresh rate, which is not the MSX rate
// (60 Hz, 75 Hz, 100 Hz, 120 Hz, 144 Hz, ...) and can skip or repeat. Instead of running
// one emulated frame per RAF callback, the board advances on a monotonic CPU-time clock
// tied to wall-clock time: each callback runs exactly the whole emulated frames that are
// due (0, 1 or 2 frames depending on the refresh rate), so games always play at the real
// MSX pace (~59.92 frames/s = 3.579545 MHz CPU time regardless of the display).
const MAX_CATCHUP_FRAMES = 12;      // at most ~200 ms of frames per callback (tab switch / stall)
// Each emulated frame has a global index: machineBase + round(machine.now / CYCLES_PER_FRAME).
// T-states and frame counts align to this 1-cycle grid because runFrame() is invoked from
// the global frame boundary (machine.now ≈ k * CYCLES_PER_FRAME) and each frame executes
// at least CYCLES_PER_FRAME T-states. After a Reset the machine keeps its board time, so
// its index (and the audio timeline) just continues. A new machine starts a new numbering
// (machineBase counts frames consumed by previous machines) and its audio timeline restarts
// at board time 0, so the global index keeps advancing without repeating.
let runStartWall = 0;               // performance.now() when the loop (re)started at runStartIdx
let runStartIdx = 0;                // global frame index corresponding to runStartWall
let machineBase = 0;                // global index of frame 0 of the current machine
let lastGlobalIdx = 0;              // global index of the last frame already emulated
function globalIndex() {
  return machineBase + Math.round(machine.now / CYCLES_PER_FRAME);
}
function restartPacing() {
  runStartWall = performance.now();
  runStartIdx = globalIndex();
  lastGlobalIdx = runStartIdx;
}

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
  const nowWall = (Number.isFinite(ts) && ts > 0) ? ts : performance.now();
  // Index of the emulated frame that the wall clock is currently inside.
  const elapsed = Math.max(0, nowWall - runStartWall);
  // (+1e-9: frame k is due at exactly k*1000/FPS ms; guard against float round-off there)
  const dueIdx = runStartIdx + Math.floor(elapsed * FPS / 1000 + 1e-9);
  // Run every frame up to the wall-clock index (normally 0, 1 or 2 per callback). If the
  // loop was stalled for a long time (hidden tab), skip the missed time instead of
  // fast-forwarding: audio stayed in wall-clock sync, so old frames would drag the picture
  // behind the sound.
  if (lastGlobalIdx < dueIdx - MAX_CATCHUP_FRAMES) lastGlobalIdx = dueIdx - MAX_CATCHUP_FRAMES;
  let ran = 0;
  while (lastGlobalIdx < dueIdx) {
    machine.runFrame();
    lastGlobalIdx++;
    ran++;
  }
  if (ran) {
    framesThisSec += ran;
    Sound.pump();
    uploadPixels();
  }
  if (nowWall - lastFpsTs >= 500) {
    $('fps').textContent = Math.round(framesThisSec * 1000 / (nowWall - lastFpsTs)) + ' fps';
    framesThisSec = 0; lastFpsTs = nowWall;
    updateStats();
  }
  rafId = requestAnimationFrame(tick);
}

function startLoop() {
  if (running) return;
  running = true;
  framesThisSec = 0;
  lastFpsTs = performance.now();
  restartPacing();
  $('state').textContent = 'running';
  rafId = requestAnimationFrame(tick);
}
function stopLoop() {
  running = false;
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
  $('state').textContent = pausedManually ? 'paused' : 'stopped';
  $('fps').textContent = '-- fps';
  // Silence immediately: drop queued audio and close the output gate (fade ~4 ms).
  Sound.pause();
}

// ---- sound ----
// Architecture
// -----------
// The PSG is clocked like the hardware: PSG register clock = CPU_CLOCK / 16. Every frame,
// the emulated CPU queues its PSG port writes with the CPU time they happened (see
// machine.psgEvents / machine.syncPSGTo). Right after each frame we synthesize the audio
// samples for that frame, stamping each sample with its absolute CPU time (sample k is at
// CPU time k * CPU_CLOCK / sampleRate) and calling machine.syncPSGTo() so register writes
// take effect at the exact sample where the CPU made them. This gives sample-accurate pitch,
// timing and game-sound sync and cannot drift, because audio is generated only when frames
// are generated.
//
// The synthesized samples go into a small ring buffer that the audio node (ScriptProcessor)
// drains in real time. If the frame loop is paused, emulation stops, no samples are produced, and
// the ring runs dry within milliseconds; Pause also flushes the ring and ramps the output gain to
// zero at once, so silence is immediate. Run restores the gain and resumes generating samples.
// "Sound" off/on is a gain gate (PSG/emulation continues unchanged, like a muted TV).
const MASTER_GAIN = 0.55;
const RING_SIZE = 8192;             // samples (power of two, ~170 ms at 48 kHz)
const FADE_SAMPLES = 192;           // ~4 ms fade applied when the ring underruns mid-buffer
const PROCESSOR_CHUNK = 1024;       // ScriptProcessor buffer (at 48 kHz ~21 ms)

const Sound = {
  ac: null, node: null, gain: null, analyser: null,
  enabled: true, paused: false,
  ring: null, ringPos: 0, ringFill: 0, ringSize: RING_SIZE,
  // absolute sample cursor of the synthesized stream for the current machine
  kNext: 0, boundMachine: null, machineId: 0, _hasAttached: false, _attachTimer: 0,
  // diagnostics (tests)
  stats: { generated: 0, dropped: 0, underruns: 0, peak: 0, procs: 0, nonzeroProcs: 0 },
  _tap: null,

  init() {
    if (this.ac) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ac = new Ctx();
      this.ring = new Float32Array(this.ringSize);
      this.node = this.ac.createScriptProcessor(PROCESSOR_CHUNK, 0, 1);
      this.gain = this.ac.createGain();
      this.analyser = this.ac.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0;
      this.node.onaudioprocess = (ev) => this.process(ev);
      this.node.connect(this.gain);
      this.gain.connect(this.analyser);
      this.analyser.connect(this.ac.destination);
      this.gain.gain.value = this._gainTarget();
      this.ac.addEventListener('statechange', () => { this._onStateChange(); });
    } catch (e) { console.warn('audio init failed', e); }
  },
  _gainTarget() { return (this.enabled && !this.paused) ? MASTER_GAIN : 0; },
  _applyGain(immediate) {
    if (!this.gain || !this.ac) return;
    const tgt = this._gainTarget();
    const gc = this.gain.gain;
    if (immediate) { gc.cancelScheduledValues(this.ac.currentTime); gc.setValueAtTime(tgt, this.ac.currentTime); }
    else gc.setTargetAtTime(tgt, this.ac.currentTime, 0.004);
  },
  // Bind to a (new) machine: audio timeline starts at its CPU time 0 and the ring is cleared,
  // so the previous game's sound never leaks into the new one.
  attach(m) {
    const switching = this._hasAttached;
    this.boundMachine = m || null;
    this.machineId++;
    this.kNext = 0;
    this.ringPos = 0; this.ringFill = 0;
    if (m) {
      m.autoSyncPSG = false; // we drive syncPSGTo() sample-by-sample
    }
    if (switching && this.ac && this.ac.state === 'running') {
      // The audio graph can still hold up to a couple of ScriptProcessor buffers of the old
      // game, so close the gate for ~70 ms around the switch, then reopen for the new game.
      const t = this.ac.currentTime, gc = this.gain.gain;
      gc.cancelScheduledValues(t);
      gc.setTargetAtTime(0, t, 0.001);
      clearTimeout(this._attachTimer);
      this._attachTimer = setTimeout(() => { this._applyGain(false); }, 70);
    } else {
      this._applyGain(true);
    }
    this._hasAttached = true;
  },
  // Immediate Pause silence: drop queued (not yet heard) samples and close the gain gate.
  pause() {
    this.paused = true;
    this.ringPos = 0; this.ringFill = 0;
    this._applyGain(false);
  },
  // Resume after Pause/Run: reopen the gain. Audio continues from the next generated sample.
  unpause() {
    this.paused = false;
    this._applyGain(false);
  },
  setEnabled(on) {
    this.enabled = !!on;
    this._applyGain(false);
  },
  _onStateChange() {
    // When the AudioContext becomes running (first user gesture, or after it was suspended
    // with the tab), align the synthesized stream with the machine's current CPU time: any
    // time that passed without an audio sink is skipped instead of played as backlog.
    if (this.ac && this.ac.state === 'running' && machine && this.boundMachine === machine) {
      const sr = this.ac.sampleRate;
      const due = Math.floor(machine.now * sr / CPU_CLOCK) + 1;
      if (this.kNext < due) this.kNext = due;
      this._applyGain(false);
    }
  },
  // Generate the samples for everything the CPU has executed since the previous pump and
  // push them to the ring. Called after each emulated frame. Harmless when audio isn't
  // initialized or the context isn't running.
  // When muted (Sound off or paused) or without an audio sink, no samples are synthesized;
  // the chip is still advanced/updated (syncPSGTo) so its registers stay current.
  pump() {
    const m = machine;
    if (!m) return;
    if (this.boundMachine !== m) this.attach(m);
    const tEnd = m.now;
    if (!this.ac || m.autoSyncPSG) { m.syncPSGTo(tEnd); return; }
    if (this.ac.state !== 'running') { m.syncPSGTo(tEnd); return; }
    const sr = this.ac.sampleRate;
    if (!this.enabled || this.paused) {
      m.syncPSGTo(tEnd);
      const due = Math.floor(tEnd * sr / CPU_CLOCK) + 1;
      if (due > this.kNext) this.kNext = due;
      this.ringPos = 0; this.ringFill = 0;
      return;
    }
    const ring = this.ring, size = this.ringSize;
    let k = this.kNext;
    // samples k are at CPU time k * CPU_CLOCK / sr; generate all of them up to tEnd
    let n = 0;
    while (k * CPU_CLOCK <= tEnd * sr) {
      const tCpu = Math.floor(k * CPU_CLOCK / sr);
      m.syncPSGTo(tCpu);
      const s = m.psg.mix();
      this.stats.generated++;
      const a = Math.abs(s); if (a > this.stats.peak) this.stats.peak = a;
      if (ring !== null) {
        if (this.ringFill >= size) {
          // overfull (frames faster than the audio sink): drop the oldest sample
          this.ringPos = (this.ringPos + 1) & (size - 1);
          this.ringFill--;
          this.stats.dropped++;
        }
        ring[(this.ringPos + this.ringFill) & (size - 1)] = s;
        this.ringFill++;
      }
      if (this._tap) this._tap(s, tCpu);
      k++;
      n++;
      if (n > 100000) break; // sanity guard
    }
    this.kNext = k;
  },
  process(ev) {
    const out = ev.outputBuffer.getChannelData(0);
    const n = out.length;
    this.stats.procs++;
    if (!this.enabled || this.paused || !this.ring || this.ringFill === 0) {
      out.fill(0);
      return;
    }
    const ring = this.ring, size = this.ringSize;
    const take = Math.min(n, this.ringFill);
    let any = false;
    for (let i = 0; i < take; i++) {
      const v = ring[this.ringPos];
      this.ringPos = (this.ringPos + 1) & (size - 1);
      out[i] = v;
      if (v !== 0) any = true;
    }
    this.ringFill -= take;
    if (any) this.stats.nonzeroProcs++;
    if (take < n) {
      // ring ran dry mid-buffer (Pause, tab hidden): fade the tail out over ~4 ms so the
      // transition to silence doesn't click.
      const fs = Math.min(FADE_SAMPLES, take);
      for (let i = take - fs; i < take; i++) {
        const g = (take - i) / fs;
        out[i] = out[i] * g * g;
      }
      for (let i = take; i < n; i++) out[i] = 0;
      this.stats.underruns++;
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
    machineBase = lastGlobalIdx + 1; // new machine: its own board-time and frame numbering
    machine = buildMachine(biosBytes, romBytes, mapperName, romName);
    $('romsize').textContent = romName ? romName + ' ' + (romBytes.length / 1024) + 'K, mapper ' + mapperName : 'none (BASIC)';
    pausedManually = false;
    Sound.paused = false;
    Sound.attach(machine);      // new audio timeline for the new game (clears the ring)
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
  // Reset the emulated machine (CPU/VDP/RAM/PSG registers). Board time (machine.now) and the
  // audio timeline (Sound.kNext) deliberately continue: the PSG and the audio stream are not
  // restarted on a reset, matching hardware. The boot-up is nearly silent (PSG volume 0).
  machine.reset();
  // re-apply boot slot map
  if (romName) machine.bootWithCart(); else machine.bootWithoutCart();
  uploadPixels();
  updateStats();
  pausedManually = false;
  Sound.paused = false;
  Sound._applyGain(false);
  $('state').textContent = 'stopped';
  startLoop();
}

// ---- events ----
canvas.addEventListener('click', async () => {
  canvas.focus();
  await Sound.resume();
  if (machine && !running && !pausedManually) startLoop();
});
$('run').onclick = async () => {
  pausedManually = false;
  await Sound.resume();
  Sound.paused = false;
  Sound._applyGain(false);
  if (machine) startLoop(); else await boot();
};
$('pause').onclick = () => { pausedManually = true; stopLoop(); $('state').textContent = 'paused'; };
$('reset').onclick = () => reset();
$('load').onclick = () => boot();
$('rom').onchange = () => updateRomInfo();
$('sound').onchange = (e) => { Sound.setEnabled(e.target.checked); };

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
  Sound,
  KEYMAP,
  press(code) { return keyDown(code); },
  release(code) { return keyUp(code); },
  releaseAll,
};

loadList().then(() => boot()).catch((e) => { $('state').textContent = 'load error: ' + e.message; });
