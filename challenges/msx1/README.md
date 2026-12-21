# MSX1 browser challenge

The [minimal prompt](prompts/v2-minimal.md) and [detailed prompt](prompts/v1-detailed.md) cover most trials. Each record links its own prompt, including early variants and later repair requests.

## Reproduce a checkpoint

1. Pick a row with source and copy its project into an isolated directory. Review the model’s code before executing it.
2. Supply the matching bios/ and rom/ folders in that directory. The [20-file manifest](fixtures.sha256) contains SHA-256 digests only. From the project root, use `shasum -a 256 -c /absolute/path/to/fixtures.sha256`. Historical attempts may have used a subset.
3. Hy4 uses `python3 server.py` from the project root. The final DeepSeek Sushi build uses `cd msx` followed by `node server.mjs 8080`. Keep servers on loopback. Other projects vary and some are deliberately preserved in a broken state.
4. Test a real browser with C-BIOS alone where supported, then with a cartridge. Check visible output, keyboard press and release, movement, audio controls and elapsed game time. A status label or a successful HTTP response alone does not demonstrate boot.

## History

Hy4 has three source states in Git. See [before vision](https://github.com/fcoury/local-llm-benchmarks/tree/c759eb9/challenges/msx1/runs/hy4-flash-sushi/001/project), [first guided checkpoint](https://github.com/fcoury/local-llm-benchmarks/tree/5774a72/challenges/msx1/runs/hy4-flash-sushi/001/project) and [the later changes](https://github.com/fcoury/local-llm-benchmarks/compare/5774a72...652bdb2).

DeepSeek Sushi records 001 and 002 cover the initial task and its continuation. Records 003–007 are repairs 1–5. Records 008 and 009 preserve two states of repair 6. Some evidence is cumulative. Each Vibe journal is partial. A dash indicates that no distinct source snapshot was recovered.

| Experiment | Source files | Recorded calls | Observation |
|---|---:|---:|---|
| [hy4-flash-sushi · 001](runs/hy4-flash-sushi/001/) | 12 | 524 | Guided, jsMSX reuse, menus and rooms reached |
| [deepseek-1214-dwarfstar-q2 · 001](runs/deepseek-1214-dwarfstar-q2/001/) | 4 | 472 | Four CommonJS modules |
| [deepseek-1214-oq25e · 001](runs/deepseek-1214-oq25e/001/) | — | 1 | Sandbox and output settings blocked the first attempt |
| [deepseek-1214-oq25e · 002](runs/deepseek-1214-oq25e/002/) | — | 39 | User stopped after 39 tool calls |
| [deepseek-1214-oq2e · 001](runs/deepseek-1214-oq2e/001/) | — | 95 | Stopped after 64 consecutive repeats of a BIOS inspection command |
| [deepseek-1214-oq2e · 002](runs/deepseek-1214-oq2e/002/) | 4 | 79 | CPU and video only |
| [deepseek-1214-oq2e · 003](runs/deepseek-1214-oq2e/003/) | 4 | 87 | CPU and video only |
| [deepseek-1214-sushi-stq27 · 001](runs/deepseek-1214-sushi-stq27/001/) | 15 | 61 | 240 frames with three configurations produced the same flat image |
| [deepseek-1214-sushi-stq27 · 002](runs/deepseek-1214-sushi-stq27/002/) | 43 | 834 | Browser UI delivered |
| [deepseek-1214-sushi-stq27 · 003](runs/deepseek-1214-sushi-stq27/003/) | 43 | 332 | Complete C-BIOS logo and improved running penguin |
| [deepseek-1214-sushi-stq27 · 004](runs/deepseek-1214-sushi-stq27/004/) | 71 | 1208 | The Castle regressed during visual fixes |
| [deepseek-1214-sushi-stq27 · 005](runs/deepseek-1214-sushi-stq27/005/) | 71 | 357 | The Castle worked again in the tested sequence after CPU changes |
| [deepseek-1214-sushi-stq27 · 006](runs/deepseek-1214-sushi-stq27/006/) | 72 | 205 | Audio added |
| [deepseek-1214-sushi-stq27 · 007](runs/deepseek-1214-sushi-stq27/007/) | 72 | 78 | Display pacing improved, but Antarctic Adventure still ran fast |
| [deepseek-1214-sushi-stq27 · 008](runs/deepseek-1214-sushi-stq27/008/) | 99 | 210 | Initial timing investigation |
| [deepseek-1214-sushi-stq27 · 009](runs/deepseek-1214-sushi-stq27/009/) | 126 | 337 | Antarctic Adventure matched openMSX at 280 frames over the sampled distance |
| [glimmer-1.5 · 001](runs/glimmer-1.5/001/) | — | 49 | Stopped for low throughput before any source appeared |
| [glimmer-1.5 · 002](runs/glimmer-1.5/002/) | 7 | 231 | Source and browser UI recovered after a disk-space interruption |
| [mistral-5-nano · 001](runs/mistral-5-nano/001/) | — | 11 | Interrupted for prompt revision |
| [mistral-5-nano · 002](runs/mistral-5-nano/002/) | — | 50 | Stopped after the model proposed incorporating WebMSX |
| [mistral-5-nano · 003](runs/mistral-5-nano/003/) | 10 | 61 | The delivered browser smoke test passed |
| [mistral-5-nano · 004](runs/mistral-5-nano/004/) | 13 | 115 | UI, script and CSS responded over HTTP |
| [qwen4-nano · 001](runs/qwen4-nano/001/) | 12 | 87 | No visible boot across 14 Chromium cases |
| [qwen4-nano · 002](runs/qwen4-nano/002/) | 21 | 349 | All 14 Chromium cases failed at canvas.getContext before loading the fixtures |
| [qwen4-nano · 003](runs/qwen4-nano/003/) | — | 27 | Guard interrupted repeated BIOS inspection after 27 successful tools |
| [qwen4-nano · 004](runs/qwen4-nano/004/) | — | 2 | Two tools, followed by a 16,384-token reasoning response that exhausted the output limit |
| [qwen4-nano · 005](runs/qwen4-nano/005/) | 1 | 60 | Only z80.js was delivered |
| [qwen38-flash-next-sushi · 001](runs/qwen38-flash-next-sushi/001/) | 12 | 2816 | Antarctic Adventure steering verified, 11 of 13 showed recognizable output |
