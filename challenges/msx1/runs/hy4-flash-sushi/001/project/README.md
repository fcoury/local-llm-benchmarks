# MSX1 in the browser

A small, self-contained MSX1 emulator that runs in a browser and reads the
BIOS images in `bios/` and the cartridges in `rom/` directly from this
directory. Nothing is uploaded: the files are fetched by your own browser
from the local web server.

## Run it

```sh
python3 server.py
# open http://127.0.0.1:8000/
```

Any static web server works, but the included `server.py` also generates
`bios/index.json` and `rom/index.json` on the fly, so newly added ROMs show
up in the selector without creating a manifest by hand.

> Opening `index.html` directly with `file://` will not work because browsers
> block `fetch()` of local files. Use the server.

On load the page selects `expert_1.1_basic-bios1.rom` and
`castle-excellent.rom` and starts them. Pick a different BIOS/cartridge and
press **Load & run**.

## What is included

| Path | Purpose |
| --- | --- |
| `index.html`, `style.css` | Browser UI |
| `src/main.js` | File discovery, loading, animation loop, controls |
| `src/machine.js` | Slot logic, BIOS/RAM/mapper setup |
| `src/z80.js` | Z80 CPU and MSX I/O ports (derived from jsMSX) |
| `src/vdp.js` | TMS9918A PAL video, text/graphics/sprites |
| `src/psg.js` | AY-3-8910 sound through Web Audio |
| `src/keyboard.js` | MSX keyboard matrix |
| `server.py` | Local static server + directory listings |

## BIOS images

All files in `bios/` are offered in the BIOS drop-down. Recommended:

- `expert_1.1_basic-bios1.rom` – MSX1 BIOS + BASIC (default, best compatibility
  with the included cartridges)
- `expert_1.0_basic-bios1.rom`, `hotbit_1.2_basic-bios1.rom`
- `cbios_main_msx1.rom` – full C-BIOS MSX1 BIOS + BASIC
- `cbios_msx1.rom` – combined C-BIOS image
- `cbios_logo_msx1.rom` – logo-only image, not a full boot BIOS

`bios/LICENSE` is shipped unchanged with the original BIOS files.

## Cartridges and mappers

The emulator supports plain 16/32/48/64 KB cartridges and the bank
switching schemes used by the larger ROMs in `rom/`:

| ROM | Mapper |
| --- | --- |
| `kings-valley-enhanced.rom` | Konami 16 KB, registers at `$6000`/`$7000` |
| `kings-valley-2.rom` | Konami 8 KB, `$5000`/`$7000`/`$9000`/`$B000` |
| `playhouse-strippoker.rom` | Konami 8 KB (RAM-backed game) |
| `pac-01.rom` | ASCII-8 style `$6000`–`$7800` banks |
| other small ROMs | plain (the 10-byte `AB` header is kept so the BIOS can find the entry point) |

Only BIOS images have an optional `AB` header stripped; cartridge headers are
left in place because the MSX BIOS scans `$4000` for them.

Mapper selection uses filename hints plus ROM size (`detectMSXMapper` in
`src/machine.js`), so dropping in another ROM usually needs no changes.

## Controls

- Type on the physical keyboard; it is mapped to the 9-row MSX matrix.
  - `F1`–`F5` are MSX function keys, `F6`/`F7` are SELECT/CODE.
  - `Alt` = GRAPH, `CapsLock` = CAPS, `Esc` = ESC, `Enter` = RETURN.
- Click the screen if keys do not register.
- **Speed**: 0.5×, 1× or 2×.
- **Screen scale**: 1×–5× (256×192 up to 1280×960). Scales only the
  emulator canvas, not the rest of the page; if it is wider than the window,
  the screen area gets its own horizontal scrollbar.
- **Volume / Mute**: controls the emulated PSG. Any click, tap or keypress
  unlocks Web Audio (browsers require a user gesture); the auto-loaded game
  stays silent until you interact once. Some games leave their PSG channels
  muted during attract/gameplay sequences, so not every title produces notes.
- **Fullscreen** enlarges the bezel.
- **Restart** reloads the current BIOS/cartridge.

## Accuracy notes

This is a compact MSX1 implementation, not a cycle-perfect emulator.
Notable limitations:

- No disk drive, MSX2 VDP features, secondary slot expansion or SCC sound.
- The PSG uses a simple square/noise/envelope approximation.
- Sprite collision and 5th-sprite flags are tracked per scanline, but the
  `VDP` status is only sampled once per displayed frame.
- 16 KB and 32 KB VRAM configurations behave as the standard 16 KB MSX1 VDP.

It is sufficient for the included MSX1 games and BASIC BIOS images.

## License

The Z80 core and original keyboard/VDP approach come from
[Marcus Granado's jsMSX](https://github.com/gmarty/jsMSX) (GPL v2); see
`JSMSX-README.md`. This project is distributed under the **GNU GPL v2** – see
`LICENSE`. BIOS files retain their own license in `bios/LICENSE`.
