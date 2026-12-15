// Server pengembangan tanpa bundler: `npm run serve`.
//
// Cadangan untuk komputer yang tidak bisa menjalankan Vite, misalnya Windows dengan
// Smart App Control yang memblokir modul native Rolldown ("An Application Control
// policy has blocked this file"). Skrip ini hanya memakai modul bawaan Node.js:
// tidak ada file native, WebAssembly, atau dependensi tambahan.
//
// Cara kerja: file proyek disajikan apa adanya, lalu index.html disisipi import map
// supaya browser bisa me-resolve `three/webgpu`, `tweakpane`, dst. langsung dari
// node_modules. Tidak ada hot reload; cukup refresh browser setelah mengubah kode.
//
//   npm run serve                 → http://localhost:5173
//   npm run serve -- --port 8080  → port lain
//   npm run serve -- --host       → bisa dibuka dari HP di jaringan yang sama

import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createReadStream, existsSync, promises as fs } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const publicDir = path.join(root, 'public');

const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const port = Number(argValue('--port') ?? process.env.PORT) || 5173;
const exposeOnNetwork = args.includes('--host');

const IMPORT_MAP = {
  imports: {
    three: '/node_modules/three/build/three.webgpu.js',
    'three/webgpu': '/node_modules/three/build/three.webgpu.js',
    'three/tsl': '/node_modules/three/build/three.tsl.js',
    'three/addons/': '/node_modules/three/examples/jsm/',
    tweakpane: '/node_modules/tweakpane/dist/tweakpane.js',
    '@tweakpane/plugin-essentials': '/node_modules/@tweakpane/plugin-essentials/dist/tweakpane-plugin-essentials.js',
  },
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
  '.hdr': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
};

if (!existsSync(path.join(root, 'node_modules', 'three'))) {
  console.error('node_modules belum ada. Jalankan `npm install` dulu di folder ini, lalu `npm run serve`.');
  process.exit(1);
}

/** Cari file untuk path URL: public/ dulu (seperti Vite), lalu akar proyek. */
async function resolveFile(urlPath) {
  let rel;
  try {
    rel = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (rel.endsWith('/')) rel += 'index.html';
  // Tolak file/folder tersembunyi (.env, .git, dst.).
  if (rel.split('/').some((part) => part.startsWith('.') && part.length > 0)) return null;

  for (const base of [publicDir, root]) {
    const file = path.resolve(base, `.${rel}`);
    const inside = path.relative(base, file);
    if (inside.startsWith('..') || path.isAbsolute(inside)) continue;
    try {
      const stat = await fs.stat(file);
      if (stat.isFile()) return { file, size: stat.size };
    } catch {
      // coba lokasi berikutnya
    }
  }
  return null;
}

async function serveIndex(res, file, headOnly) {
  const html = await fs.readFile(file, 'utf8');
  const map = `<script type="importmap">${JSON.stringify(IMPORT_MAP)}</script>\n    `;
  const body = html.replace('<script type="module"', `${map}<script type="module"`);
  res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
  res.end(headOnly ? undefined : body);
}

async function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const headOnly = req.method === 'HEAD';
  const urlPath = new URL(req.url, 'http://localhost').pathname;
  const found = await resolveFile(urlPath);

  if (!found) {
    res.writeHead(404, { 'Content-Type': MIME['.txt'] });
    res.end(headOnly ? undefined : `404: ${urlPath}`);
    return;
  }
  if (path.basename(found.file) === 'index.html' && path.dirname(found.file) === root) {
    await serveIndex(res, found.file, headOnly);
    return;
  }

  const type = MIME[path.extname(found.file).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': found.size, 'Cache-Control': 'no-cache' });
  if (headOnly) res.end();
  else createReadStream(found.file).pipe(res);
}

function fail(err) {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} sedang dipakai. Coba: npm run serve -- --port ${port + 1}`);
  } else {
    console.error(err);
  }
  process.exit(1);
}

const server = http.createServer(handle);
server.on('error', fail);

// Hanya loopback kecuali --host. Di Windows `localhost` bisa mengarah ke ::1 (IPv6),
// jadi loopback IPv6 ikut didengarkan kalau tersedia.
if (!exposeOnNetwork) {
  const server6 = http.createServer(handle);
  server6.on('error', () => {});
  server6.listen(port, '::1');
}

server.listen(port, exposeOnNetwork ? '0.0.0.0' : '127.0.0.1', () => {
  console.log('\n  Ocean Voyage (tanpa bundler) siap:\n');
  console.log(`  ➜  Lokal:    http://localhost:${port}/`);
  if (exposeOnNetwork) {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const net of list ?? []) {
        if (net.family === 'IPv4' && !net.internal) console.log(`  ➜  Jaringan: http://${net.address}:${port}/`);
      }
    }
    console.log('     (dari alamat jaringan, browser memakai WebGL2: WebGPU butuh localhost/HTTPS)');
  }
  console.log('\n  Tekan Ctrl+C untuk berhenti. Refresh browser setelah mengubah kode.\n');
});
