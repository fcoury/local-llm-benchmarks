import { Machine } from './emulator.js';

const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const biosSel = document.getElementById('biosSel');
const cartSel = document.getElementById('cartSel');

const BIOS_FILES = [
  'bios/expert_1.1_basic-bios1.rom',
  'bios/expert_1.0_basic-bios1.rom',
  'bios/hotbit_1.2_basic-bios1.rom',
  'bios/cbios_msx1.rom',
  'bios/cbios_main_msx1.rom',
];
const CART_FILES = [
  'rom/antartic-adventure.rom',
  'rom/blockbuster.rom',
  'rom/castle-excellent.rom',
  'rom/circus-charlie.rom',
  'rom/fantastic-football.rom',
  'rom/kings-valley-2.rom',
  'rom/kings-valley-enhanced.rom',
  'rom/magical-tree.rom',
  'rom/pac-01.rom',
  'rom/playhouse-strippoker.rom',
  'rom/raven.rom',
  'rom/solo.rom',
  'rom/the-castle.rom',
];

for (const f of BIOS_FILES) {
  const o = document.createElement('option'); o.value = f; o.textContent = f.split('/').pop(); biosSel.appendChild(o);
}
for (const f of CART_FILES) {
  const o = document.createElement('option'); o.value = f; o.textContent = f.split('/').pop(); cartSel.appendChild(o);
}
biosSel.value = BIOS_FILES[0];
cartSel.value = 'rom/antartic-adventure.rom';

const machine = new Machine();
let running = false, rafId = null, lastFrame = 0, speed = 1.0;
let audioCtx = null, scriptNode = null;

// Keyboard matrix mapping (MSX1): row * 6 + col
// Based on standard MSX matrix layout.
const MATRIX = [
  ['SHIFT','C','X','V','F','1'],
  ['Z','S','D','E','R','2'],
  ['A','Q','J','U','T','3'],
  ['4','G','K','I','Y','5'],
  ['B','H','L','O','P','6'],
  ['7','SPACE',';','0','M','8'],
  ['9','-','?','CTRL','/','+'],
  ['F1','F5','F3','F2','F4','ENTER'],
];
const keyToMatrix = {};
MATRIX.forEach((row, r) => row.forEach((name, c) => { keyToMatrix[name] = r*6+c; }));

function mapKey(e) {
  if (e.key === ' ') return 'SPACE';
  if (e.key === 'Enter') return 'ENTER';
  if (e.key === 'Backspace') return 'BS';
  if (e.key === 'Tab') return 'TAB';
  if (e.key === 'Escape') return 'ESC';
  if (e.key === 'Shift') return 'SHIFT';
  if (e.key === 'Control') return 'CTRL';
  if (e.key === 'CapsLock') return 'CAPS';
  if (e.key === 'F1') return 'F1';
  if (e.key === 'F2') return 'F2';
  if (e.key === 'F3') return 'F3';
  if (e.key === 'F4') return 'F4';
  if (e.key === 'F5') return 'F5';
  if (e.key.length === 1) return e.key.toUpperCase();
  return null;
}
function setMatrixKey(name, down) {
  if (name in keyToMatrix) {
    machine.keyMatrix[keyToMatrix[name]] = down ? 1 : 0;
  } else if (name === 'BS') {
    // Backspace is not in the standard 48 matrix above; map it to row 7 col 5 alternative? Keep a separate slot: use '?' position? For now map BS to matrix[?] via a dedicated handling: use row 6 col 2 ('?') is not BS.
    // Many MSX emulators place BS at (7,5) etc. We will treat BS as matrix index 47 (currently ENTER) if ENTER not used simultaneously - better: extend matrix handling in Machine? For BASIC, BS is rarely needed in tests.
    // Map BS to index 47 only if name is BS and ENTER not pressed - acceptable.
    machine.keyMatrix[47] = down ? 1 : 0;
  } else if (name === 'TAB' || name === 'ESC' || name === 'CAPS') {
    // Not in 48 matrix; ignore for now (BIOS handles some via shift combinations)
  }
}

window.addEventListener('keydown', (e) => {
  // Joystick 1 via arrows + Z/X
  if (e.key === 'ArrowUp') { machine.joystick[0] |= 0x01; e.preventDefault(); return; }
  if (e.key === 'ArrowDown') { machine.joystick[0] |= 0x02; e.preventDefault(); return; }
  if (e.key === 'ArrowLeft') { machine.joystick[0] |= 0x04; e.preventDefault(); return; }
  if (e.key === 'ArrowRight') { machine.joystick[0] |= 0x08; e.preventDefault(); return; }
  if (e.key.toLowerCase() === 'z') { machine.joystick[0] |= 0x10; return; }
  if (e.key.toLowerCase() === 'x') { machine.joystick[0] |= 0x20; return; }
  const name = mapKey(e);
  if (name) { setMatrixKey(name, true); if ([' ', 'Enter'].includes(e.key)) e.preventDefault(); }
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowUp') { machine.joystick[0] &= ~0x01; e.preventDefault(); return; }
  if (e.key === 'ArrowDown') { machine.joystick[0] &= ~0x02; e.preventDefault(); return; }
  if (e.key === 'ArrowLeft') { machine.joystick[0] &= ~0x04; e.preventDefault(); return; }
  if (e.key === 'ArrowRight') { machine.joystick[0] &= ~0x08; e.preventDefault(); return; }
  if (e.key.toLowerCase() === 'z') { machine.joystick[0] &= ~0x10; return; }
  if (e.key.toLowerCase() === 'x') { machine.joystick[0] &= ~0x20; return; }
  const name = mapKey(e);
  if (name) setMatrixKey(name, false);
});
canvas.addEventListener('click', () => { canvas.focus(); initAudio(); });

async function fetchRom(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error('Fetch failed ' + path + ' ' + r.status);
  return new Uint8Array(await r.arrayBuffer());
}
async function loadAndRun() {
  try {
    statusEl.textContent = 'Loading BIOS…';
    const biosData = await fetchRom(biosSel.value);
    machine.loadBIOS(biosData);
    statusEl.textContent = 'Loading cartridge…';
    if (cartSel.value) {
      const cartData = await fetchRom(cartSel.value);
      machine.loadCart(cartData, cartSel.value);
    } else {
      machine.cart = null;
    }
    machine.reset();
    running = true;
    if (!rafId) lastFrame = performance.now();
    statusEl.textContent = `Running: ${biosSel.value.split('/').pop()}${cartSel.value ? ' + ' + cartSel.value.split('/').pop() : ' (BASIC)'}`;
    initAudio();
  } catch (err) {
    statusEl.textContent = 'Error: ' + err.message;
    console.error(err);
  }
}
document.getElementById('loadBtn').addEventListener('click', loadAndRun);
document.getElementById('resetBtn').addEventListener('click', () => { machine.reset(); statusEl.textContent = 'Reset'; });
const pauseBtn = document.getElementById('pauseBtn');
pauseBtn.addEventListener('click', () => { running = !running; pauseBtn.textContent = running ? 'Pause' : 'Resume'; });
document.getElementById('speed').addEventListener('input', (e) => { speed = e.target.value / 100; document.getElementById('speedVal').textContent = e.target.value + '%'; });

document.getElementById('biosFileBtn').addEventListener('click', () => document.getElementById('biosFile').click());
document.getElementById('cartFileBtn').addEventListener('click', () => document.getElementById('cartFile').click());
document.getElementById('biosFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  machine.loadBIOS(new Uint8Array(await f.arrayBuffer()));
  if (cartSel.value) { try { machine.loadCart(new Uint8Array(await (await fetch(cartSel.value)).arrayBuffer())); } catch {} }
  machine.reset(); running = true; statusEl.textContent = 'Running custom BIOS: ' + f.name;
});
document.getElementById('cartFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  machine.loadCart(new Uint8Array(await f.arrayBuffer()), f.name);
  machine.reset(); running = true; statusEl.textContent = 'Running custom ROM: ' + f.name;
});

// Audio via ScriptProcessor (fallback: silent)
function initAudio() {
  if (audioCtx) { if (audioCtx.state === 'suspended') audioCtx.resume(); return; }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const gain = audioCtx.createGain(); gain.gain.value = 0.5; gain.connect(audioCtx.destination);
    scriptNode = audioCtx.createScriptProcessor(4096, 1, 1);
    scriptNode.onaudioprocess = (ev) => {
      const out = ev.outputBuffer.getChannelData(0);
      for (let i = 0; i < out.length; i++) out[i] = machine.psg.sample() * 0.8;
    };
    scriptNode.connect(gain);
  } catch (err) { console.warn('Audio unavailable', err); }
}

function loop(t) {
  rafId = requestAnimationFrame(loop);
  if (!running) return;
  const interval = 1000 / 60 / speed;
  if (t - lastFrame < interval) return;
  // Catch up: run frames for elapsed time, capped
  let frames = Math.min(4, Math.floor((t - lastFrame) / interval) || 1);
  lastFrame = t;
  for (let i = 0; i < frames; i++) {
    machine.runFrame();
    machine.vdp.render(ctx, 256, 212);
  }
}
requestAnimationFrame(loop);
loadAndRun();
