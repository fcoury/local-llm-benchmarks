import fs from 'node:fs';
const a = JSON.parse(fs.readFileSync('/tmp/aa-vram.json'));
const v = Uint8Array.from(a);
console.log('len', v.length, 'nonzero', [...v].filter((x) => x).length);
// Determine SAT by looking at known sprite positions? Print tables and candidate sprite groups.
for (const addr of [0x1b00, 0x1c00, 0x1d00, 0x1e00, 0x1f00]) {
  console.log('addr', addr.toString(16), Array.from(v.slice(addr, addr + 32)).map(x => x.toString(16).padStart(2, '0')).join(' '));
}
// Dump pattern values for likely sprite sections (8x8 sprite groups).
for (let base = 0; base < 0x2000; base += 0x80) {
  let nz = 0;
  for (let i = 0; i < 0x80; i++) if (v[base + i]) nz++;
  if (nz > 10) console.log('base', base.toString(16), 'nz', nz);
}
