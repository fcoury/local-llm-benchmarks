// Minimal dependency-free static server for the MSX1 web emulator.
// Usage: node server.mjs [port]      (default 8080, binds 127.0.0.1)
// Serves:
//   /                 -> msx/web/index.html and assets
//   /emu/*            -> msx/emu/*  (ES modules shared with the Node tests)
//   /bios/*           -> ../bios/* (read-only; never modified)
//   /rom/*            -> ../rom/*  (read-only; never modified)
//   /api/list         -> JSON { bios: [...], roms: [...] }
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = Number(process.argv[2] || 8080);
const host = '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const mount = {
  '/emu/': path.join(here, 'emu'),
  '/web/': path.join(here, 'web'),
  '/bios/': path.join(root, 'bios'),
  '/rom/': path.join(root, 'rom'),
};

function safeResolve(base, rel) {
  const p = path.normalize(path.join(base, rel));
  if (!p.startsWith(base)) return null;
  return p;
}

function listRoms(dir) {
  try {
    return fs.readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.rom'))
      .map((f) => ({ name: f, size: fs.statSync(path.join(dir, f)).size }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch { return []; }
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/web/index.html';
    if (p === '/api/list') {
      const bios = fs.readdirSync(path.join(root, 'bios'))
        .filter((f) => f.toLowerCase().endsWith('.rom'))
        .map((f) => ({ name: f, size: fs.statSync(path.join(root, 'bios', f)).size }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const roms = listRoms(path.join(root, 'rom'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ bios, roms }));
      return;
    }
    let file = null;
    for (const [prefix, base] of Object.entries(mount)) {
      if (p.startsWith(prefix)) { file = safeResolve(base, p.slice(prefix.length)); break; }
    }
    if (!file) { res.writeHead(404); res.end('not found'); return; }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
  } catch (e) {
    res.writeHead(500); res.end(String(e));
  }
});

server.listen(port, host, () => {
  const addr = server.address();
  console.log(`MSX1 web emulator: http://${addr.address}:${addr.port}/`);
  console.log(`  bios: ${path.join(root, 'bios')}`);
  console.log(`  roms: ${path.join(root, 'rom')}`);
});
