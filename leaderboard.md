# Results by configuration

Each row describes the strongest evidence recovered for that configuration. The [full index](challenges/msx1/README.md) includes interrupted trials and less successful checkpoints. Earlier trials often used a longer prompt that explicitly prohibited consulting existing implementations. The short prompt allowed a wider range of strategies.

| Model and engine | Observed result | Key limitation |
|---|---|---|
| [Qwen3.8 Flash Next · Sushi](challenges/msx1/runs/qwen38-flash-next-sushi/001/) | Steered in Antarctic Adventure. Recognizable output on 11 of 13 cartridges. | Guided. Two boot failures, corrupted Circus Charlie and Castle graphics, audio quality unresolved |
| [Hy4 Flash · Sushi](challenges/msx1/runs/hy4-flash-sushi/001/) | Keyboard selection reached the Antarctic Adventure map. Castle Excellent reached a room. | Guided, jsMSX reuse, sprite accuracy and stable gameplay unresolved |
| [DeepSeek 1214 · Sushi](challenges/msx1/runs/deepseek-1214-sushi-stq27/009/) | Antarctic Adventure took 280 frames over the same distance as openMSX. Audio controls tested in an earlier round. | Multiple interventions. Castle walks still about 13% fast |
| [DeepSeek 1214 · DwarfStar](challenges/msx1/runs/deepseek-1214-dwarfstar-q2/001/) | CPU, video, audio and machine code delivered | No browser entry point |
| [DeepSeek 1214 · oMLX](challenges/msx1/runs/deepseek-1214-oq2e/003/) | Partial TypeScript implementation | 169 video-module diagnostics |
| [Mistral 5 Nano · MLX](challenges/msx1/runs/mistral-5-nano/003/) | Browser smoke passed | Corrupt frame in the independent Antarctic Adventure control |
| [Mistral 5 Nano · Sushi](challenges/msx1/runs/mistral-5-nano/004/) | HTTP delivery confirmed | Gameplay unverified |
| [Glimmer 1.5 · Meta Metal](challenges/msx1/runs/glimmer-1.5/002/) | Browser UI delivered | Blank sampled BIOS frame, disk interruption |
| [Qwen4 · NanoAttention](challenges/msx1/runs/qwen4-nano/001/) | Browser loaded the files | No visible boot in the 64K or greedy 256K checks |

## Performance context

The 94 GiB and 104 GiB Hy4 memory probes measured 54.7 and 57.0 decode tokens/s on one short Rust response each, with equal draft acceptance. These probes do not estimate sustained coding throughput. Earlier DeepSeek Sushi and DwarfStar samples covered different contexts and workloads. No speed ranking is assigned.
