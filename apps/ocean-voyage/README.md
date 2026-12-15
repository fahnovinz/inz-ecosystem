# Ocean Voyage

Scene laut sinematik di browser: kapal berlayar di laut lepas dengan langit berawan.
Dibangun dengan three.js `WebGPURenderer` + TSL (Three Shading Language). Kalau browser
tidak punya WebGPU, renderer otomatis jatuh ke WebGL2 dengan shader yang sama.

> Status: **Fase 1 selesai** (setup, deteksi backend, langit). Laut, kapal, kamera chase,
> post-processing, dan panel kontrol menyusul di fase berikutnya.

## Menjalankan

Butuh Node.js 18+.

```bash
cd apps/ocean-voyage
npm install
npm run dev
```

Buka `http://localhost:5173`. Untuk build produksi: `npm run build`, lalu `npm run preview`.

### Parameter URL (untuk tes)

| Parameter | Efek |
|-----------|------|
| `?webgl` | Paksa backend WebGL2 walaupun WebGPU tersedia |
| `?light=brightDay` | Preset cahaya awal: `brightDay`, `overcast`, `goldenHour`, `storm` |

Badge di pojok kiri atas menunjukkan backend aktif (biru = WebGPU, oranye = WebGL2).
Arahkan kursor ke badge oranye untuk melihat alasan fallback.

## Kontrol (sementara)

| Input | Aksi |
|-------|------|
| Drag mouse / sentuh | Putar kamera (orbit) |
| Scroll / pinch | Zoom |
| `F` | Tampilkan/sembunyikan FPS |

## Struktur

```
src/
  config.js            semua parameter visual + preset (satu-satunya file untuk tweak)
  main.js              bootstrap & loop
  core/renderer.js     deteksi WebGPU, fallback WebGL2, resize, render scale
  core/noiseTexture.js tekstur noise prosedural (dipakai awan & laut)
  sky/atmosphere.js    model langit Preetham (CPU + TSL)
  sky/sky.js           kubah langit, awan, matahari, transisi preset
  ui/hud.js            badge backend + FPS
```

## Catatan teknis

- **Langit**: model analitik Preetham dengan kompresi luminans di horizon supaya
  horizon tidak putih total. Fungsi langit ditulis sekali di TSL dan akan dipakai ulang
  untuk pantulan dan kabut laut, jadi horizon laut selalu menyatu dengan langit.
- **Awan**: satu lapisan di ketinggian ~1.6 km, diproyeksikan ke kulit bola (bumi
  melengkung), noise Perlin-Worley dari tekstur prosedural, bayangan-diri satu sampel ke
  arah matahari, hamburan maju (tepi berkilau), dan perspektif udara ke horizon.
- **Aset**: tidak ada aset eksternal. Semua noise dibuat di CPU saat start.
