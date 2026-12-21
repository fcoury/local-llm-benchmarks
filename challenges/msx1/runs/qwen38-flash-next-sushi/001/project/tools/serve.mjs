// Tiny static file server for the emulator page (ES modules need http://).
//
//   node tools/serve.mjs [port]      default port 8080
//
// Serves the folder this project lives in; nothing else.
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { readFile, stat } from 'node:fs/promises';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const PORT = Number(process.argv[2] || 8080);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.rom': 'application/octet-stream',
  '.dsk': 'application/octet-stream',
  '.bin': 'application/octet-stream',
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    if (!p || p.endsWith(sep)) p += 'index.html';
    const file = join(ROOT, p);
    if (!file.startsWith(ROOT)) { res.writeHead(403).end('forbidden'); return; }
    const st = await stat(file);
    if (st.isDirectory()) { res.writeHead(301, { location: url.pathname + '/' }).end(); return; }
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
      'content-length': body.length,
      'cache-control': 'no-store',
    }).end(body);
  } catch (err) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end(`404 ${req.url}\n`);
  }
}).listen(PORT, () => console.log(`MSX1 emulator: http://localhost:${PORT}/  (root ${ROOT})`));
