// Memasang Rolldown (bundler Vite 8) versi WebAssembly.
//
// Dipakai kalau Windows memblokir modul native Rolldown dengan pesan
// "An Application Control policy has blocked this file" (Smart App Control).
// Versi WebAssembly dijalankan oleh node.exe sendiri, jadi tidak ikut diblokir.
// Rolldown otomatis memakainya saat binding native gagal dimuat.
//
// Paket ini ditandai cpu "wasm32", jadi npm melewatinya kecuali dengan --force,
// dan tidak disimpan ke package.json (--no-save). Jalankan ulang skrip ini
// setiap kali selesai `npm install`.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const rolldownPkg = new URL('../node_modules/rolldown/package.json', import.meta.url);
let version;
try {
  ({ version } = JSON.parse(readFileSync(rolldownPkg, 'utf8')));
} catch {
  console.error('Rolldown belum terpasang. Jalankan `npm install` dulu, lalu ulangi `npm run setup:wasm`.');
  process.exit(1);
}

const pkg = `@rolldown/binding-wasm32-wasi@${version}`;
console.log(`Memasang ${pkg} (versi WebAssembly, cocok dengan rolldown ${version})...`);
execSync(`npm install --no-save --force ${pkg}`, { stdio: 'inherit' });
console.log('\nSelesai. Sekarang jalankan: npm run dev');
