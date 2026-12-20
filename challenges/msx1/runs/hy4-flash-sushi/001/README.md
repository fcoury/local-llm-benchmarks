# Hy4 Flash STQ 4bpw · Sushi 1.9.0-dev2 · Pi

[Prompt](prompt.md) · [Transcript](transcript.md) · [Configuration](run.yaml) · [Metrics](metrics.json) · [Interventions](interventions.md) · [Project](project/)

**Partial, guided and reuse-assisted.** The initial build showed blue or black frames. After vision was enabled, offline Chromium reached menus in Antarctic Adventure, Magical Tree, Circus Charlie and Raven. Antarctic Adventure accepted keyboard selection and reached the map. Both Castle cartridges reached rooms with rendering defects. PAC-01 stayed at BIOS. No BIOS-only option.

The later sprite work is included here. An independent Chromium check with Expert 1.1 and Space reached a Castle Excellent room. Two model-generated comparison frames were byte-identical, so the claimed visual improvement remains unverified. Stable gameplay and audio were not established.

## Provenance

The first import matched jsMSX commit `b33e884436418c033da3792d4d5501d6cc5d38d7` byte for byte in z80.js and keyboard.js. See the retained [GPL](project/LICENSE) and [upstream credit](project/JSMSX-README.md). The implementation includes subsequent integration changes. Run `python3 server.py` inside project after restoring fixtures. Review server binding first.

Source snapshot excludes local fixtures, dependencies and generated captures. Restore fixtures in the project root.

Guided checkpoint at 285 calls, Antarctic Adventure selection

![Guided checkpoint at 285 calls, Antarctic Adventure selection](screenshots/1-start.png)

Same checkpoint, Castle Excellent title

![Same checkpoint, Castle Excellent title](screenshots/3-start.png)

Same checkpoint, The Castle title

![Same checkpoint, The Castle title](screenshots/13-start.png)
