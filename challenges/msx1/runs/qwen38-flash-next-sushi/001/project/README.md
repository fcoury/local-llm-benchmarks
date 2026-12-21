# MSX1 emulator

A browser MSX1 built around the BIOS images in `bios/` and the cartridges in
`rom/`. Plain ES modules, no build step, no dependencies.

```
node tools/serve.mjs 8080      # or: python3 -m http.server 8080
```

then open <http://localhost:8080/>. A server is needed because the page imports
modules and fetches the ROM files; opening `index.html` from the file system
will not work.

## What is emulated

| part | model |
| --- | --- |
| CPU | Z80, 1.789772 MHz (crystal / 2), all documented opcodes plus the 8080 leftovers `D3`/`DB` that C-BIOS uses, T-state accounting per instruction |
| VDP | TMS9918 (60 Hz) or TMS9928 (50 Hz), 16 kB VRAM, screens 0-3 (text, graphics I, graphics II, multicolour) plus their magnified variants, 32 sprites with the 4-per-line, y=208 and early-warning rules, status register F / 5th-sprite / collision bits, and the `$9A`/`$9B` palette registers |
| PSG | AY-3-8910: three tones, noise, envelope shapes, the mixer and volume registers, port A/B, 16-level DAC summing, resampled to the output rate |
| PPI | Intel 8255: primary slot select on port A, keyboard rows on port B, row select / cassette motor / caps LED / click on port C |
| slots | 4 primary slots with the `$FFF8`-`$FFFF` secondary slot select, 8 kB pages |
| carts | Mirrored, Normal, paged (`page2`, `page23`, ...), ASCII8, ASCII16, Konami, Konami SCC (with the SCC wave device) |

The VDP register map, table mirroring and read-ahead follow the TMS9918 datasheet
behaviour that MSX1 software relies on; colour-table entries index the fixed
16-colour palette and the `out` ports `$9A`/`$9B` remap that palette.

In screen 2 the 2 kB pattern bank a character reads from is bits 9-8 of its
name-table index - the character row divided by 8 - ANDed with R4.1/R4.0, and
the colour table is indexed by the same number. A game that leaves those bits
clear uses one 2 kB table for all 24 rows: C-BIOS does exactly that (`R4=$00`)
and draws its logo in rows 4-13 with pattern numbers above `$80`, so a renderer
that always applies the three banks cuts the picture in half at row 8.

## Using it

* The page boots with `bios/cbios_msx1.rom`. Pick another BIOS image from the
  drop-down for a cold start.
* Click a title in the cartridge list, drop a `.rom` on the screen, or use the
  file picker. The mapper drop-down overrides the detected type if a title needs
  a different one.
* Keys go to the MSX while **send keys to the MSX** is ticked; `F10` pauses,
  `F9` toggles 3× speed, and `Ctrl+C` / `Ctrl+[` are MSX STOP / BREAK. Tick
  **arrows = joystick A** for titles that want the stick on PSG port A.
* Sound starts with the first click or key press (browsers require a gesture).
  **Sound off** silences the PSG without stopping emulation.
* `TMS9928 (50 Hz)` matches European machines and changes the frame rate; the
  switch reboots because the VDP type is fixed hardware. A manifest entry may
  carry `hz`, and inserting that cartridge then selects the region its software
  was timed against (the list marks those entries `· 50Hz`); `?hz=60` or `?hz=50`
  in the page address, or a manual change of the menu, wins over the hint.
* Save state / Load state keep the whole machine in `localStorage`; Screenshot
  downloads what the canvas shows. `tools/` can also read those state files.
* The status bar shows the VDP mode, all eight registers, the status byte, the
  CPU registers and the frame counter, which is usually enough to tell whether a
  title is waiting for something.

For debugging from the console the page exposes `msx`:
`msx.machine`, `msx.insert('pac-01.rom')`, `msx.key('Space')`, `msx.pause(true)`,
`msx.saveState()`, `msx.screenColors()`.

## Layout

```
index.html          the page: canvas, controls, ROM list
msx/web.js          browser host: frame loop, painting, Web Audio, key mapping
msx/machine.js      the machine: slots, memory, I/O decode, timing
msx/z80.js          Z80 core
msx/vdp.js          TMS9918/9928: registers, tables, rendering, sprites
msx/psg.js          AY-3-8910 and the sample FIFO
msx/keyboard.js     12x8 keyboard matrix and the PC key mapping
msx/mappers.js      cartridge mappers, ROM type detection
msx/scc.js          SCC wave sound device
tools/serve.mjs         static server for the page
tools/make-manifest.mjs rebuilds manifest.json (add --help for the softwaredb option)
tools/screen-png.mjs    render N frames headlessly into a PNG
tools/screen-art.mjs    the same screen as ASCII art
tools/browser-shot.mjs  the VDP frame buffer and the page as Chromium paints it
tools/compat.mjs        per-cartridge report used for the table below
tools/cpu-unit.mjs      Z80 unit tests
tools/cpu-timing.mjs    measures 41 opcodes against the datasheet T-states
tools/browser-check.mjs headless Chromium smoke test over the DevTools protocol

# reading code and watching what a cartridge does with it
tools/romdis.mjs        disassemble a byte range of a ROM file at a CPU address
tools/zdis.mjs          the Z80 decoder the above share
tools/vram-dump.mjs     what each VDP table actually holds for one ROM
tools/vram-map.mjs      per-512-byte VRAM census with the table windows resolved
tools/vram-copy.mjs     does a byte-by-byte VRAM->VRAM copy survive the port model
tools/vram-writes.mjs   where a cartridge's VRAM traffic goes, address by address
tools/vram-source.mjs   the memory read that fed each byte written to VRAM
tools/pc-hot.mjs        per-instruction histogram of a run, disassembled
tools/t-per-op.mjs      T-states per opcode leading byte in a live run
tools/init-path.mjs     which init routines the boot reaches, frame by frame
tools/isr-work.mjs      trace each pass through a cartridge's VSYNC handler
tools/call-census.mjs   which routines a cartridge calls, per frame
tools/int-watch.mjs     is the frame interrupt still arriving, per frame
tools/boot-io.mjs       VDP/PSG port reads a cartridge makes while it boots
tools/psg-watch.mjs     every PSG register select and port access, from reset
tools/bios-for.mjs      boot one ROM on every BIOS in bios/ and compare
tools/crash-hunt.mjs    dump the instructions before odd-looking PC values
tools/live-dis.mjs      disassemble a running address space (slot switching on)
tools/rom-id.mjs        why a file will not boot: headers, archives, byte density
tools/abzp-probe.mjs    looks for a packed container's payload and its decompressor
tools/play-sheet.mjs    a grid of gameplay frames for several carts, with a scripted player (NOSPR=1 draws no sprites)
tools/dump-screen.mjs   name table, VRAM density and the SCREEN 2 tables as read straight from VRAM
tools/bank-check.mjs    per cart: mode, R4, the screen-2 bank mask and which rows it moves
tools/vdp-unit.mjs      table addressing: the screen-2 bank mask, table bases, graphics I colour index
tools/psg-unit.mjs      PSG select latch, register read-back, port direction and the joystick
tools/psg-ports.mjs     each cart's mixer setup plus a deterministic stick probe
tools/psg-reads.mjs     every IN of the PSG data port, grouped by selected register
tools/cc-cost.mjs       measure a cartridge's VRAM copy: T-states and instructions per byte
tools/cc-body.mjs       dump one iteration of that copy, instruction by instruction
tools/copy-cost.mjs     price one VRAM byte copy instruction by instruction, BIOS calls included
tools/cc-caller.mjs     VRAM bytes moved per requesting chunk, split by leg of the pass
tools/cc-span.mjs       bill a whole build pass per instruction and per 256-byte region
tools/cc-lock.mjs       count each leg of a cartridge's vsync handler, outer pass vs nested
tools/cc-nowrap.mjs     A/B test an 8-bit vsync guard: hold it at 255 and see what finishes
tools/ram-byte-watch.mjs every read and write of one RAM byte, with the instruction that did it
```

`tools/` also holds the one-off watchers each investigation left behind
(`ram-watch`, `watch-write`, `hot-pc`, `trace`, ...); `vendor/` holds the TMS9918
and MSX wiki references and the openMSX mode-handling source those notes were
checked against.

## Checks

```
node tools/cpu-unit.mjs          # 23 Z80 assertions
node tools/cpu-timing.mjs        # 41 opcodes measured against the datasheet
node tools/vdp-unit.mjs          # 21 table-addressing assertions
node tools/psg-unit.mjs          # 8 PSG port/register assertions
node tools/serve.mjs 8123 &      # any port, browser-check reads it from argv
node tools/browser-check.mjs http://127.0.0.1:8123/
```

`browser-check` boots the real page in headless Chromium, verifies the BIOS
paints a screen, inserts a cartridge, sends genuine key events, checks that Web
Audio is pulling samples and round-trips a save state.

## Cartridges in `rom/`

`node tools/make-manifest.mjs /path/to/openMSX/share/softwaredb.xml` matches the
files against the openMSX database, so the list shows real titles and mapper
types; without it the mapper type is guessed by `msx/mappers.js`.

Reported by `node tools/compat.mjs 2400 300`: every title is booted on C-BIOS,
run for 2400 frames, the first 300 of them ignored as the BIOS splash, with a key
pressed about once a second after that. `colours` is the largest number of
distinct VDP colours seen once the splash is gone, and `vdp` is the frame
timing the cartridge was run on - the 50 Hz column entry is the machine that
cartridge's software was timed against, see the `Circus Charlie` note below.
"Screen stays empty" means the game keeps drawing a blank (or near-blank) screen
here; the paragraphs under the table say how far each of those titles gets and
what it is missing.

Four defects were behind the blank cartridges, all of them in the emulator and
none of them specific to a game:

* `INC (HL)` and `DEC (HL)` decoded but did nothing, so they cost 4 T-states and
  changed no memory. C-BIOS advances its text cursor row with `inc (hl)`, which
  means every BIOS print stopped at the first screen row: cartridges that only
  ever got the top row of the C-BIOS banner (`Antarctic Adventure`,
  `Magical Tree`, `King's Valley 2`) never saw a screen because *nothing* was
  being drawn, and the same dead instruction hung the cursor blink.
* The Z80 charged the 4 T-states of the M1 cycle twice - once in the opcode
  fetch, once again inside every instruction body, whose counts are the
  documented totals. Every instruction therefore ran a third slower, and
  `tools/cpu-timing.mjs` now measures all 41 timed opcodes against the
  datasheet. This one matters most for cycle-critical code: `Circus Charlie`
  spends its boot copying VRAM a byte at a time through the BIOS address setters
  and got 39 bytes per frame instead of the 64 a real TMS9918 allows.
* `Block Buster` hung inside the BIOS cursor blink. C-BIOS clears the whole
  system-variable block during boot and never calls `INITMS`, so `CSRSW` stays
  0 where an MSX kernel leaves 1; the cartridge only ever reads `CSRSW`, and the
  BIOS blink loop then never terminates. `msx/machine.js` restores that default
  as the cartridge first takes the CPU (`kernelSeed`).
* The VDP frame flag now goes up on every frame regardless of R1.5, which is
  what a TMS9918 does - R1.5 only gates the INT pin. Carts that run with the
  interrupt disabled and poll bit 7 themselves were waiting for a flag that
  never came.

The screens are judged from the rendered picture, not from the colour count:
`node tools/browser-shot.mjs rom/magical-tree.rom 700 shots/x` captures both the
VDP frame buffer and the page as Chromium paints it.


<!--COMPAT-->

| rom | vdp | mapper | mode | display | colours | note |
| --- | --- | --- | --- | --- | --- | --- |
| Antarctic Adventure | 60 | mirrored | g2 | on | 9 | draws graphics |
| Block Buster | 60 | mirrored | g2 | on | 6 | draws graphics |
| Castle Excellent | 60 | mirrored | g2 | on | 7 | draws graphics |
| Circus Charlie | 50 | mirrored | g2 | on | 10 | draws graphics |
| Fantastic Football | 60 | mirrored | g2 | off | 1 | keeps the display off |
| King's Valley 2 - The Seal Of El Giza | 60 | konamiscc | g2 | on | 10 | draws graphics |
| King's Valley | 60 | ascii16 | g1 | on | 2 | leaves the VDP on the C-BIOS setup |
| Magical Tree | 60 | mirrored | g2 | on | 11 | draws graphics |
| PAC-01 | 60 | mirrored | g2 | on | 15 | draws graphics |
| Playhouse Strippoker | 60 | ascii16 | g2 | on | 14 | draws graphics |
| Raven | 60 | mirrored | g2 | on | 15 | draws graphics |
| S.o.l.o | 60 | mirrored | g2 | on | 12 | draws graphics |
| The Castle | 60 | mirrored | g2 | on | 15 | draws graphics |

The `King's Valley` row is `rom/kings-valley-enhanced.rom`. openMSX's database
knows it by SHA1 as *King's Valley, Enhanced version by NOP* - a modern
re-release shipped as a packed container, not a cartridge image. Its first four
bytes are `ABZP`, which reads like an MSX header but is not one (bytes 2-3 must
be `00 40`), no 8 kB page boundary in the 3.8 MB file carries a header, and the
body is high-entropy data with no decompressible stream at the front
(`node tools/abzp-probe.mjs`). No MSX kernel, real or emulated, boots anything out
of a cartridge slot shaped like that, so the blank screen is a packaging
question rather than an emulation bug.

`Circus Charlie` needed the other region, not a patch. Its opening screens are
built inside the VSYNC handler it installs at `$402c` (it writes `jp $402c` over
`$fd9a`; the main program is nothing but `jr $40a9`), and that handler guards the
job with an 8-bit count of its own interrupts: `$e005` is incremented on every
vsync and only decremented once the job has unwound, so the job gets 256 vsyncs.
If the count wraps first, the guard admits a second copy of the job from inside
the first, that copy restarts from the beginning, and nothing is ever painted -
which is what `node tools/cc-lock.mjs` measures: 711 handler entries in 720
frames, the guarded leg taken 3 times, its unwinding `dec (hl)` never.
`node tools/cc-nowrap.mjs` turns that into an A/B test: holding the counter at
255 for 13 frames lets the job finish, `$e000` advances and the screen appears.

The job is 16 kB of VRAM moved a byte at a time by `$458f`, which re-programs the
VDP address once for the read and once for the write of every byte - four 2 kB
chunks before `$4344`, because `$4b49` tail-jumps into the rotation at `$4b68`,
and four more inside `$45bb` (`node tools/cc-caller.mjs`). `node
tools/copy-cost.mjs` prices one iteration at 61 instructions and 457 T-states
against 455 from the datasheet, so the loop is faithful and the trouble is its
volume: 16,384 x 457 = 7.49M T-states of copying, against a window of
256 x 29,868 = 7.65M on a 60 Hz frame. That leaves 620 T-states per frame for
everything an interrupt costs, and no faithful machine gets there: the interrupt
entry, C-BIOS's own vsync service (~470 T), the game's `$7a3d` object tick
(~360 T) and its two `RDPSG` joystick reads (~120 T) are more. Measured, the pass
runs 264 frames at 60 Hz. On a TMS9928 (313 lines, 35,682 T per frame) it ends
with the counter never having wrapped, `$e000` walking 0, 1, 2 ... 7, the name
table filling, and the attract sequence painting the tent, the ring and the menu.

So this is software timed against a 50 Hz VDP: its manifest entry carries
`hz: 50` and the page boots it on a TMS9928, while `?hz=60` in the address bar
still runs it the way a Japanese machine would - black screen and all. Verified
in the real page with `HZ=50 node tools/browser-shot.mjs circus-charlie.rom 1400
shots/cc-web-pal`: 11 colours on the VDP frame buffer and the same 11 on the
canvas. Two independent re-measurements land on the same story: `node
tools/vram-tables.mjs rom/circus-charlie.rom 2000 <hz>` finds 128 non-zero
name-table bytes and 631 sprite-pattern bytes at 60 Hz against 698 and 1704 at
50 Hz - the rotation never completes - and `node tools/cc-pace.mjs 600 <hz>`
counts the work pass being entered twice in 600 frames at 60 Hz against 128
times at 50 Hz, with the pacing byte ending at `$9a` rather than `$00`. What it
was not, each re-checked while chasing it: the VRAM read path
(`node tools/vram-readcheck.mjs`, 26,587 reads replayed, no mismatch), the
register block, which is the documented MSX1 SCREEN 2 set, the mapper, the
interrupt delivery and its one-instruction `EI` delay, and the CPU's instruction
timings (`node tools/cpu-timing.mjs`, 41 opcodes).

`Fantastic Football` is the one genuine ROM left showing nothing. It is now
pinned down much more precisely, because WebMSX can be driven from the test
harness and asked what its own CPU and memory are doing
(`tools/webmsx-eval.mjs` plus the `tools/wmsx-*.js` injects - the bundle keeps
device state in constructor closures but exposes `cpu.eval()`, so `PC`, `SP`,
`IX` and `bus.read()` are all readable from the page).

* The mapper and file layout are not it: WebMSX loads the same 48 kB image the
  same way we do (`Address: 0x0000 - 0xbfff, Mirrored: true`), and with the
  cartridge slot forced into page 2 by hand our map really does expose the
  header - `node tools/ff-handprobe.mjs` prints `AB` at `$8000` for slot 1 and
  no header for the working carts' `$4000`.
* The cartridge's main loop at `$808b` gates on the `A` that survives
  `call $bc48` / `call $e46c`, and only `A == 0` falls through to `$809f`, which
  reaches the game's init at `$8868` and the display enable. `$bc48` is a
  driver: it picks a stream from `$f80c` (`$8c5a` when zero, `$9516` otherwise),
  unpacks it with `call $89e8`, then sets the VDP address and calls through the
  block it just produced. One of the blocks it lays down is the game's own
  predicate at `$c2e0`, which returns exactly the three values the loop branches
  on (`$00`, `$80`, `$40`). The bytes our decompressor produces there match the
  reference byte for byte, so the unpack itself is right (`node
  tools/ff-dec-out.mjs rom/fantastic-football.rom 300`).
* Where the machines part company is what the decompressor unpacks during the
  boot phase. In our machine `call $bc48` fills exactly one block, `$c000-$c37a`
  - the predicate - and nothing else for the rest of the run, while the
  reference's PC-stamped write monitor shows the same decoder at `pc=$8a0d`/
  `$8a78` continuing on into `$c4a0`, `$dc00` and `$e460`, so that by the time
  its loop first fetches `$e46c` that address holds real code
  (`ld a,$f4` / `ld bc,$2a00` / `ret`). In ours `$e460` is still `$00`, so the
  "call" is a slide through the kernel's memory-probe pattern that hands back
  whatever the decompressor left in `A` - `$40`, with S set - and `$f0`
  (`ret p`) is therefore never taken. `node tools/ff-writes.mjs` lists every
  region above `$c000` we touch in 700 frames; `node tools/ff-cursor.mjs` shows
  the loop then repeating with identical registers, i.e. a fixed point: `$f80c`
  is written `$40`, the `$80ad` path masks it to `$00`, and `$bc48` re-reads the
  same stream at `$8c5a` forever. The display is never enabled (`R1=$a2`).
* What that call degenerates to is now measured rather than inferred, and so is
  the byte the unpacked predicate polls. Page 3 is slot 3, which this machine
  attaches as RAM (`machine.js`, `attachRam(3, 0)`), so the call lands in a field
  of `$00` and slides through NOPs to the end of the page; `node
  tools/ff-ram.mjs` counts the writes per 256-byte region and dumps the bytes -
  12 loop passes, `$e460` still zero, and the only writes ever seen in the
  `$e4xx` region are the kernel's own sizing pass at `$0a2c` in frame 0. The
  predicate at `$c2e0` tests `$f3e8`, which is *not* the VDP status: C-BIOS
  composes it at `$1846-$1859` from two VRAM reads (`$bf03`, `$c04f`) inside the
  frame interrupt, and only every third frame (`$f3f6` counts down). While the
  game is stuck its VRAM never changes, so that byte reads `$f1` on every one of
  those frames (`node tools/ff-synchr.mjs`); the reference's varying value is a
  consequence of it having got further, not a second cause.
* There is no emulator-side patch in play. The bare `ret` at `$fd9f` is the
  cartridge's own doing: its entry sequence at `$800a` saves five bytes from
  `$f7e9`, copies them to `$fd9f` (INTVDP) with `ldir`, and then writes `$c9`
  there itself. `$fd9f` is also the decoder's end-of-block dispatch target, so
  whether a block continues into installed code or simply returns is decided by
  what the game unpacked earlier - which is the difference above.
* No honest combination of the BIOS kernels in `bios/` and power-on RAM
  contents (zero, `$00`, `$ff`, random) ever lets the game reach its own init
  - `node tools/ff-gate-matrix.mjs rom/fantastic-football.rom`.
* Running it against a real MSX-BASIC image is not the way out either, and the
  comparison is not even fair. Under `expert_1.0_basic-bios1` and
  `hotbit_1.2_basic-bios1` the display does come up (`R1=$e0`), because the
  kernel turned it on and the game never got far enough to change it, but the
  CPU parks in a tight loop at `$7d0d`-`$7d0f` and the screen is one flat colour
  with a few white cells - the kernel's own screen, not the title. `loadBios` maps a 32 kB image over
  `$0000-$7FFF`, whereas an MSX1 selects the main kernel at `$0000-$3FFF` *and*
  `$C000-$FFFF` and gives `$4000-$BFFF` to BASIC or the cartridge, so none of
  these images reproduces the layout the game was authored against (`node
  tools/bios-map.mjs` prints the map that results, per page).
* The loop is reached honestly on both sides, and much later than earlier notes
  in this file claimed. Our kernel is still sizing RAM when the game starts: it
  walks the slots from `$e0` down to `$00` through frame 158, finds the header at
  `$8000` (this is the only image in the set whose `AB` sits in the second page -
  `node tools/rom-pages.mjs` finds no header at `$0000`/`$4000`), selects the
  cartridge for pages 1 and 2, and calls its entry at frame 159
  (`node tools/ff-kernelprobe.mjs`, `node tools/ff-handoff.mjs`). Everything
  sampled before frame ~155 - including the "identical SP/IX at the loop head"
  and the "ours arrives at frame 30" comparisons - was execution through
  unmapped RAM, not the game, and must not be trusted as evidence.
* Two probe properties are worth remembering when reading any of the above. The
  reference's `bus.read` hook is used by its fetch path *and* its data reads, so
  an address appearing in a read trace is not proof the CPU executed it - the
  PC-stamped write monitor (`tools/wmsx-watchpc.js`) is the trustworthy one. And
  `tools/romdis.mjs` needs the image's CPU base explicitly: this 48 kB file maps
  1:1, so `BASE=0`; disassembling it as if it were a 16 kB page at `$8000` makes
  the whole loop look like `$76` filler.
* The blank screen is the gate, not the mode. We end with `R1=$a2`, i.e. bit 6
  (`BL`, display enable in our VDP) clear, where a cartridge that boots ends at
  `$e2`; the game only reaches the code that turns the display on through the
  `$809f` branch, which the fixed point above never takes. So there is no
  separate `CHGMOD` bug to find here. And the `display-on=137/700` the kernel
  matrix prints for this ROM is not the game either: `node tools/ff-window.mjs`
  finds the display enabled in three windows only - f17-21, f26-151, f155-160 -
  carrying `R1=$e0` and the start-up screen's tables (`nt=$1800`, seven colours),
  all of it before the cartridge takes the VDP over at f161 and blanks it.
* What is still open, and narrow: why our `call $bc48` unpacks only the first
  block during the boot phase where the reference's decoder goes on to fill
  `$c4a0`, `$dc00` and `$e460`. The driver is a sequence - decode at `$bc59`,
  then `ld hl,$c000` / `ld de,($f3cb)` / `ld bc,$1700` / `call $5c` at
  `$bc5c-$bc66`, then a second stream selected by `$f80c` from `$bc69` - and our
  machine walks all of it once per pass (`node tools/ff-trail.mjs`), so the stop
  happens inside the bit-stream reader rather than in the driver's control flow.
  `$f3cb` reads `$0000` on both sides at the sampled moments, so the cursor is
  not the difference either.

`tools/crash-hunt.mjs`, `tools/vram-source.mjs` and `tools/call-census.mjs`
cover the older observations.

## Known limits

* Only the MSX1 chips above: no MSX2 VDP, no disk or cassette input, no MIDI, no
  PSG emulation of the resonant RC filters (the mixed square waves are low-passed
  lightly in software).
* The TMS9918's colour clash (four colours per 8-pixel block) is not modelled:
  colour table entries are looked up directly in the palette, so a program that
  writes a colour table byte per character cell shows what the hardware would
  show, and one that relies on clash does not.
* Rendering happens once per frame, when the frame interrupt is raised. Software
  that changes tables in the middle of a frame loses that detail.
* SCC is emulated as a wave table without the SCC's banked registers beyond
  enable/frequency, and SCC+ mode is not implemented.
* A few titles in `rom/` still show an empty or single-colour screen - the table
  above marks them, and the paragraphs under it say how far each one gets. One
  of the files is not a cartridge image at all, so it stays blank on any MSX.
* Fantastic Football is the only title in `rom/` that still never turns the
  display on; the paragraph above says how far it gets. Block Buster and Castle
  Excellent, which an earlier revision of this file said never got past the boot
  screen, now draw pictures - that bullet was simply stale. `ADC`/`SBC HL,rr`
  were fixed this round (Z comes from the whole 16-bit result, P/V reports
  signed overflow; five tests in `node tools/cpu-unit.mjs` pin it) and the
  compat table is unchanged by it. Playhouse Strippoker renders but leaves the
  display blank at the sampled frame, and King's Valley reaches graphics 1 with
  the VDP still on the C-BIOS setup.

## BIOS files

`bios/` holds C-BIOS (MIT, see `bios/LICENSE`) and three MSX1 BIOS images that
came with the project. C-BIOS is the one that boots without an extra BASIC ROM;
the 32 kB `basic-bios` images provide the MSX kernel but no BASIC, so they stop
at an empty screen unless a BASIC cartridge is plugged in.
