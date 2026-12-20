# MSX1 Emulator (browser)

A self-contained MSX1 emulator in pure JavaScript (ES modules, no dependencies) that runs in the
browser and boots the BIOS images and cartridges supplied in the workspace's `../bios/` and `../rom/`
folders.

## Run

```sh
cd msx
node server.mjs 8080        # http://127.0.0.1:8080/
```

Open <http://127.0.0.1:8080/> in Chromium (or any modern browser). The page automatically boots the
BIOS `cbios_msx1.rom` with `raven.rom`. Pick another BIOS, cartridge and mapper and press
**Load & Boot**. The screen is a 256×192 canvas scaled 3×.

### Keyboard

Click the page, then use the keyboard: arrow keys (or the keypad), **Space** (fire/jump),
**Enter** (RET), letters/digits/punctuation. Key handling uses the MSX international keyboard matrix
(scanned by the BIOS through PPI port C / row read on port B). Keys are released when the window
loses focus; the "Pause" button stops the frame loop and "Reset" re-boots the machine.

Typical keys:

- The Castle: **Space** starts the game, arrows move the hero.
- Magical Tree: arrows move the hand in the "PLAY SELECT" menu, **Space** confirms
  (e.g. arrow-down twice → "1PLAYER with KEYBOARD", then Space starts the game).
- Raven: **Space** on the title screen starts.

### Files

- `emu/z80.js` – Z80 CPU core (base + CB/DD/ED/FD opcodes used by MSX software).
- `emu/vdp.js` – TMS9918A VDP (TEXT, MULTI, GRAPHICS I, GRAPHICS II), sprites, vblank IRQ.
- `emu/psg.js` – AY-3-8910 PSG registers and tone/noise mixing.
- `emu/machine.js` – MSX memory map / slots, PPI, keyboard matrix, PSG/slot ports, frame timing,
  cartridge mappers (linear 16K/32K, simple16k, konami, ascii8, ascii16), reset/boot.
- `web/` – browser UI (canvas, controls, BIOS/ROM/mapper pickers, WASM-free ScriptProcessor audio).
- `server.mjs` – tiny static server with `/api/list` (JSON list of the supplied BIOS/ROM files).
- `test/` – Node harnesses and snapshots used while developing (not needed at runtime).

## Verification done (headless Chromium 159, CDP)

- C-BIOS boot screen rendered, then Raven title screen; `Space` starts gameplay (score/HUD appear).
- The Castle: title → `Space` → playfield; holding `ArrowRight` moves the hero (verified by the
  sprite attribute table and by pixel diff of screenshots taken before/after).
- Magical Tree: title with "PLAY SELECT" cursor; two real `ArrowDown` key events move the cursor to
  "1PLAYER with KEYBOARD"; `Space` starts the stage.

- C-BIOS boot splash (no cartridge): the full "C-BIOS v0.32" logo (both character thirds) is shown
  through the whole wait, then the "No cartridge found" screen.
- Antarctic Adventure: title → `2` → keyboard gameplay; the 32×32 penguin (four 16×16 sprites) is
  drawn coherently in keyboard gameplay and in the attract-mode demo (keydown checks, multi-frame
  canvas captures at the title, HUD, penguin, gaps/map screens).

All of the graphical issues reported earlier are now fixed and covered by
`test/regression_visual.mjs` (headless, no browser needed).

## Emulator fixes

- **Z80 DD/FD indexed forms** (`emu/z80.js`): register-to-memory opcodes such as
  `LD (IX+d),r` (`DD 77 d`) really take a displacement byte, which previously was not
  consumed in the DL prefix decoder. This corrupted the instruction stream in Antarctic
  Adventure, Raven and Magical Tree (broken title/attract mode, menu handing, stage state).
  It also fixes a null-`machine` guard in the web stats update.
- **TMS9918A sprite priority** (`emu/vdp.js`): lower-numbered SAT entries are in front; the
  sprite pass now draws forward so the earlier sprite claims the per-pixel mask. Previously
  the later (red body) sprite overwrote the black face pattern of the emerging seal.
- **TMS9918A sprite-per-line limit** (`emu/vdp.js`): only the first four SAT entries that
  cover a scanline are rendered on that line. The fifth entry is counted for the overflow
  flag but not drawn. Previously the fourth and fifth both rendered when the first four
  entries were transparent, leaving the Antarctic Adventure penguin's lower-left quadrant
  protruding below the ice slab in the first crevasse.
- **TMS9918A GRAPHICS II addressing + 16×16 sprites** (`emu/vdp.js`): pattern/colour tables
  use mask-based addressing and 16×16 sprite quadrants are column-major. This fixed the
  C-BIOS logo third (missing lower half) and the Raven lower playfield (wrong colour table
  index), as well as the penguin's fragmented sprite quadrants.

## Audio fixes (sound pipeline)

Reported: sound missing at times; in Antarctic Adventure pressing **Pause** froze the picture but the
audio kept playing (until Sound was turned off). Root causes and fixes:

- **PSG generator rewritten** (`emu/psg.js`) to the AY-3-8910/MSX behaviour (verified against MAME's
  ay8910 model): mixer register 7 is **active low** (0 = source on), e.g. 0xB8 = all three tone
  channels on / noise off. Previously the mixer bits were read inverted, so games' music (tone
  channels) was silenced/mis-enabled and noise/gating was wrong. Envelope generator now follows the
  hardware model: step every `2 * EP` PSG clocks (EP=0 → every clock), 16 shapes with attack,
  alternate and hold semantics, retriggered by a write to R13; noise prescaler (LFSR shifts every
  `2 * noise` clocks, taps bit0^bit3, 17-bit); 12-bit tones; logarithmic DAC (~2^((v-15)/4));
  a channel at volume 0 contributes 0 (no DC offset).
- **PSG timing was double-driven**: the emulator advanced the chip by `psgTicks/16` per frame in
  `machine.js` while the browser audio loop advanced it again asynchronously from wall-clock
  (ScriptProcessor), losing/duplicating writes and bypassing Pause. Now the CPU queues every PSG
  write with its CPU timestamp (`machine.psgEvents`), and `machine.syncPSGTo(cpuTime)` advances the
  chip to `floor(cpuTime / 16)` PSG clocks, applying writes in exact order at their register-clock
  position (monotonic timeline; `machine.psg.ticks` is absolute and survives reset).
- **Browser audio engine rewritten** (`web/main.js`): after each emulated frame, samples for that
  frame are synthesized at 48 kHz (sample k = CPU time `k * CPU_CLOCK / sampleRate`) directly from
  the PSG, so audio is sample-accurately tied to CPU time and can't drift. Samples go into a small
  ring buffer drained by the audio node. **Pause** stops frame generation → the ring drains, the
  gain is closed immediately, so silence is immediate (the ~25 ms residual in measurements is the
  audio graph's already-scheduled ScriptProcessor buffers). **Run** reopens the gain and audio
  resumes with the next frame. **Sound** off/on is a gain gate (the PSG keeps running, like muting
  a TV); while muted no samples are synthesized (ring stays empty), so turning sound on has no
  stale backlog. **Reset** resets CPU/VDP/RAM/PSG registers; the board/audio clock continues
  (like real hardware), the boot phase is silent and the game's sound starts again after the game
  is re-started. **Switching games** (Load) attaches a new machine with its own audio timeline,
  clears the ring and closes the gain for ~70 ms so the previous game's buffered tail never leaks
  into the new game.

### Audio verification (silent on the Mac)

- Node (no audio device): `node msx/test/regression_audio.mjs` — PSG unit checks (tone pitch 499.5
  Hz measured for period 224 vs 499.4 expected, DAC, all envelope shapes, envelope rate, retrigger,
  active-low mixer, noise prescaler, reset) and per-game timeline checks: audio is audible in the
  active window of Antarctic Adventure (keyboard play via `2`), The Castle (hold **Space** to
  start), Magical Tree (Down, Down, Space) and Raven (Space); frame-end sync and sample-accurate
  sync reach the same PSG register state; paused → no samples; Run → audio again; new machine →
  silence. Spectral cross-check: the synthesized output's peak sits at `PSG_CLOCK/(2*period)` of
  the game's tone registers (e.g. AA frame 270: 528 Hz = channel B period 212; frame 330: 394 Hz =
  channel A period 284).
- Headless Chrome (`--disable-audio-output`, so nothing is played on the Mac; live AudioContext +
  analyser), driven through the real UI (clicking `#load`/`#pause`/`#run`/`#reset`/`#sound` and
  real key events):
  - Antarctic Adventure: title silent → `2` → music audible (peak 0.10, continuous); **Pause**
    freezes frames and silences (analyser 0 after the ~25 ms buffer tail); **Run** brings the music
    back; **Sound** off → silence, on → music again; while paused, turning Sound on stays silent
    until Run; after **Reset** silence during boot and music again after `2`.
  - Raven: title has sound (peak 0.09) → Space → gameplay audio (peak 0.09, 0.16 moving); Pause /
    Run work.
  - The Castle: title silent until a **long Space hold** (about 1 s; the game shows a "press and
    hold" prompt) → gameplay music (peak 0.18, continuous). Pause / Run work.
  - Magical Tree: title silent → Down, Down, Space → stage audio (peak 0.12, continuous); Pause /
    Run work.
  - Switching AA → Magical Tree: silence immediately after the switch, no AA tail audible, then
    the new game's audio when its stage starts.

### Known limitations (audio)

- Audio uses the deprecated `ScriptProcessorNode` (works in Chromium; the first user gesture resumes
  the AudioContext).
- The analyser is connected after the master gain, so measurements during mute reflect the gain.
- Not verified by ear on real speakers (tests were run silently in headless Chrome/Node); pitch and
  timing are checked numerically.

## VDP fixes (GRAPHICS II mirroring + 16×16 sprites)

- GRAPHICS II pattern/colour table addressing is mask based (TMS9918A datasheet 2.4.2 / fig. 2-12):
  the register base bits act as address masks; a mask bit of 0 makes that table third mirror the
  first (used by C-BIOS' MSX1 logo, R4=0 and R3=0x9F, "SCREEN 2 mirrored"). Previously the renderer
  offset the colour table by the screen third unconditionally, so the lower logo halves were blank,
  and the R4 bits were treated as per-third gates. With the mask model the thirds are distinct when
  R4=7 / R3=0x7F, which is what most games (and Antarctic Adventure) rely on; the Blockbuster
  ROBOSOFT logo also becomes fully visible.
- 16×16 sprite quadrants are column-major per TMS9918A fig. 2-21: pattern (name & 0xFC)+0 = top-left,
  +1 = bottom-left, +2 = top-right, +3 = bottom-right. Previously the quadrants were ordered
  row-major, which fragmented the Antarctic Adventure penguin.

## Known limitations

- The joystick port is not emulated (reads return 0xFF); use keyboard-controlled modes.
- `kings-valley-enhanced.rom` needs an I/O mapper that isn't implemented.
- `playhouse-strippoker.rom` needs the **ascii16** mapper (default `linear` gives a BASIC SYNTAX
  ERROR); with ascii16 its title screen appears (gameplay not verified).
- `solo.rom`, `fantastic-football.rom` and `kings-valley-2.rom` don't reach gameplay: with C-BIOS
  it prints "No cartridge found" (their ROM images don't carry a header C-BIOS accepts) and Expert
  BIOS drops to BASIC. They may need a different ROM container/format.
- Z80 flag/undocumented-instruction details, VDP sprite collision and mid-frame register changes are
  approximations.
- No disk/tape support; cassettes and DOS titles can't load.
