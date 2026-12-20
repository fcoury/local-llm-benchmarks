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

Note: Raven's in-game background renders incorrectly (tile map / pattern mismatch after the intro);
the title screen and the start flow work. See the notes in the final report.

## Known limitations

- Audio uses the deprecated `ScriptProcessorNode` (works in Chromium; the first user gesture resumes
  the AudioContext).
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
