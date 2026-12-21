# Qwen3.8 Flash Next on Sushi · December 19–21, 2026

[Prompt](prompt.md) · [Runtime](project/) · [Public transcript](transcript.md) · [Tool counts](metrics.json) · [Configuration](run.yaml)

**Antarctic Adventure reached a controllable first stage.** Eleven of the 13 cartridges showed at least a recognizable title, menu or scene. Two failed to reach a game screen. Only Antarctic Adventure passed the targeted steering check. Long sessions and audio fidelity remain unverified.

| C-BIOS alone | Antarctic Adventure | After holding Right |
|---|---|---|
| ![Full logo](screenshots/bios-95.png) | ![Stage 1](screenshots/start.png) | ![Penguin right of center](screenshots/right.png) |

## Independent browser results

| Cartridge | Furthest observed or failure |
|---|---|
| Antarctic Adventure | Pressing 2 started a run. After the map, Right moved the penguin and releasing it restored keyboard row 8 from 127 to 255. The game advanced [599 frames in 10 seconds](screenshots/time10.png) in a separate real-time sample. |
| Circus Charlie | Automatic 50 Hz reached the player options and a [visibly broken demo](screenshots/circus-charlie-extra.png). Missing graphics and horizontal streaks persist. Forced 60 Hz gave a single color throughout sampling from frames 600 to 3600. |
| Castle Excellent | Space advanced from the title to a [badly corrupted room](screenshots/castle-excellent-input500.png). |
| The Castle | The title appeared and Space reached a room with severe rendering errors. |
| Magical Tree | Menu and [changing climbing scene](screenshots/magical-tree-1800.png). Control during play remains unverified. |
| Solo | Menu and [room with a HUD](screenshots/solo-extra.png) after a key sequence. |
| King's Valley 2 | Space reached [Start Select](screenshots/kings-valley-2-input500.png). A longer input sequence ended on black. |
| Playhouse Strip Poker | Title and betting screen. |
| Blockbuster | Title with the Space or Fire prompt. |
| Raven | Title with the start prompt. |
| PAC-01 | Player selection menu. |
| Fantastic Football | Black screen even after additional input. |
| King's Valley Enhanced | Remained at [C-BIOS cartridge initialization](screenshots/kings-valley-enhanced-extra.png). |

**Sound** remains an open issue. With Chromium output muted, the internal Web Audio signal varied in all 50 samples with audio enabled and was silent in all 50 with audio disabled during Antarctic Adventure. The player reported a sound problem. Signal presence alone cannot establish pitch, mix or accuracy.

**Timing** remains a risk. The manifest selects 50 Hz for Circus Charlie. The [machine code](project/msx/machine.js) budgets 114 CPU T-states per scanline and sets the clock to half of 3.58 MHz. A standard MSX1 Z80 runs at about 3.58 MHz with 228 T-states per line. The measured browser frame rate does not establish correct CPU timing or explain every visual defect.

## How we checked

We verified all [20 fixture hashes](../../../fixtures.sha256) and tested a frozen copy in muted, offline Chromium 159.0.8154.6. C-BIOS alone showed the full logo and a readable no-cartridge message. Each cartridge loaded successfully in a fresh page with cbios_msx1.rom. Other BIOS variants were outside this check.

We sampled the canvas through frame 3600 at automatic refresh rates using the built-in frame stepper, then sent browser key presses in separate runs. For Antarctic Adventure, step 450 frames, hold 2 for 12 frames, release, advance 650 frames and hold Right for 55 frames. Other probes used Space or menu digits. Additional probes used Space, 1, Enter and Space starting at frame 900. Menu-only results leave playability open.

To try the build, review and copy the project into an isolated folder, supply your own matching bios/ and rom/ directories, then run `python3 -m http.server 8080 --bind 127.0.0.1` there. Open http://127.0.0.1:8080/ and select a cartridge. Use `?hz=60` to repeat the Circus Charlie comparison.

## Session and scope

This was a guided, reference-assisted run. Qwen Code moved from headless to interactive use and resumed across a Mac restart. Feedback included logo cropping, checking actual play against a timed browser demo and using visual tools. Qwen consulted openMSX source, downloaded jsMSX and used WebMSX for comparison. Earlier local projects were isolated.

The retained journal records 16 user messages and 2,816 calls with 2,686 successes and 130 errors. The public version omits private payloads. The runtime snapshot preserves the generated README as the model's own account. Its development probes, downloads and screenshot collection are excluded. The screenshots above come from the independent check.
