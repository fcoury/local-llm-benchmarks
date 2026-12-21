# Local LLM benchmarks

How far can a local coding model get from a two-sentence request to a playable MSX1 emulator? These experiments ran on an Apple M5 Max with 128 GiB of unified memory, December 15–21, 2026.

> We have MSX1 roms and bios on subfolders here. Write an MSX1 emulator that can be used from a browser and works with the bios and roms on the folders.

[Browse all 28 records](challenges/msx1/README.md) · [Compare observed results](leaderboard.md) · [Capture another session](tools/README.md)

| Hy4 Flash · guided checkpoint | DeepSeek · final timing check | Mistral Nano · independent control |
|---|---|---|
| ![Antarctic Adventure selection](challenges/msx1/runs/hy4-flash-sushi/001/screenshots/1-start.png) | ![The Castle room](challenges/msx1/runs/deepseek-1214-sushi-stq27/009/screenshots/castle-play.png) | ![Corrupted graphics](challenges/msx1/runs/mistral-5-nano/003/screenshots/control-antartic-adventure-1200.png) |

## Four places to start

- [Qwen3.8 Flash Next · Sushi](challenges/msx1/runs/qwen38-flash-next-sushi/001/) reached controllable Antarctic Adventure gameplay. The browser check covers all 13 cartridges and documents the remaining graphics and sound issues.
- [Hy4 Flash](challenges/msx1/runs/hy4-flash-sushi/001/) reused jsMSX. After a vision-enabled continuation, several games reached menus and both Castle titles reached rooms. The [transcript](challenges/msx1/runs/hy4-flash-sushi/001/transcript.md) includes two failed requests and recovery.
- [DeepSeek on Sushi](challenges/msx1/runs/deepseek-1214-sushi-stq27/009/) went from a flat framebuffer to matching openMSX in an Antarctic Adventure timing test after multiple rounds of user feedback. Both Castle games still ran fast in sampled walks.
- [Qwen4](challenges/msx1/runs/qwen4-nano/002/) produced a plausible interface. All 14 browser cases failed before BIOS loading.

## How to read the archive

The records include retries and cumulative checkpoints. Prompt, engine, harness, sampling, time spent and human help varied. The comparisons are descriptive. A menu proves visible output, and a working game needs additional evidence for controls, rendering, timing and stability. Generated READMEs and assistant messages contain the models’ own claims. The assessment outside each project describes what was checked separately.

The public transcripts include dialogue and a tool event index. Native logs remain private because commands and outputs can contain local data, binary content and credentials. Some historical journals are incomplete. See [capture and redaction](tools/README.md).

## Source and rights

Treat generated programs and their dependencies as untrusted. Inspect them before running in an isolated workspace. Supply your own lawfully obtained test files. This repository contains no bundled BIOS or cartridge images. Game screenshots document test results. Rights remain with the respective holders.

There is no blanket license grant across these experiments. The Hy4 implementation includes Marcus Granado’s jsMSX under [GPL v2](challenges/msx1/runs/hy4-flash-sushi/001/project/LICENSE). Upstream notices and the [project attribution](challenges/msx1/runs/hy4-flash-sushi/001/project/JSMSX-README.md) are preserved.
