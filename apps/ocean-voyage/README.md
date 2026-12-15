# Ocean Voyage

Scene laut sinematik di browser: kapal berlayar di laut lepas dengan langit berawan.
Dibangun dengan three.js `WebGPURenderer` + TSL (Three Shading Language). Kalau browser
tidak punya WebGPU, renderer otomatis jatuh ke WebGL2 dengan shader yang sama.

> Status: **Fase 2 selesai** (setup, langit, laut). Kapal, kamera chase, post-processing,
> dan panel kontrol menyusul di fase berikutnya.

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
| `?water=nordicSlate` | Preset air awal: `nordicSlate`, `tropical`, `deepOcean` |
| `?t=20` | Bekukan waktu simulasi laut di detik ke-20 (untuk membandingkan screenshot) |
| `?buoys` | Tampilkan 9 pelampung debug di tinggi air hasil hitungan CPU |
| `?debug=foam` | Tampilan debug laut: `foam`, `normal`, atau `height` |

Parameter bisa digabung, misalnya `?light=goldenHour&water=tropical`.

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
  core/presetBlender.js transisi halus antar preset (cahaya & air)
  sky/atmosphere.js    model langit Preetham (CPU + TSL)
  sky/sky.js           kubah langit, awan, matahari
  ocean/waves.js       spektrum Gerstner berlapis + evaluasi CPU (untuk apung kapal)
  ocean/waveBaker.js   bake gelombang ke tekstur: compute (WebGPU) / fragment (WebGL2)
  ocean/oceanMesh.js   mesh polar yang mengikuti kamera
  ocean/oceanMaterial.js shading laut (TSL)
  ocean/ocean.js       penyatu modul laut
  ui/hud.js            badge backend + FPS
```

## Catatan teknis

- **Langit**: model analitik Preetham dengan kompresi luminans di horizon supaya
  horizon tidak putih total. Fungsi langit ditulis sekali di TSL dan akan dipakai ulang
  untuk pantulan dan kabut laut, jadi horizon laut selalu menyatu dengan langit.
- **Awan**: satu lapisan di ketinggian ~1.6 km, diproyeksikan ke kulit bola (bumi
  melengkung), noise Perlin-Worley dari tekstur prosedural, bayangan-diri satu sampel ke
  arah matahari, hamburan maju (tepi berkilau), dan perspektif udara ke horizon.
- **Gelombang**: 4 kaskade Gerstner (swell 613 m, wind 97 m, chop 17 m, ripple 3 m;
  total 60 gelombang). Vektor gelombang dikuantisasi ke kisi 2π/L sehingga tiap kaskade
  periodik sempurna dan bisa di-bake ke tekstur berulang setiap frame. Di WebGPU bake
  memakai compute shader; di WebGL2 rumus TSL yang sama dijalankan sebagai pass fragment.
  Hasil kedua backend identik (diuji dengan `?t=`).
- **Apung (persiapan Fase 3)**: kaskade swell dan wind menggeser mesh, dan rumus yang
  sama dievaluasi di CPU (`ocean.heightAt(x, z)`), jadi kapal nanti duduk tepat di
  permukaan tanpa readback GPU. `?buoys` memperlihatkannya.
- **Mesh**: polar, berpusat di kamera, ~92 ribu vertex sampai radius 32 km. Kerapatan
  vertex ∝ 1/jarak, dan level mip tekstur dipilih dari jarak antar vertex supaya ombak
  yang lebih pendek dari resolusi mesh tersaring (tidak berkedip).
- **Shading laut**: normal per-piksel dari turunan semua kaskade, pantulan langit memakai
  fungsi TSL langit yang sama, Fresnel dengan koreksi kemiringan sub-piksel (laut jauh
  lebih gelap dari langit sehingga garis horizon terlihat), specular GGX matahari, warna
  badan air + subsurface di puncak ombak yang membelakangi matahari, buih dari Jacobian
  (dengan jejak waktu supaya buih tertinggal di belakang puncak), dan kabut yang menyatu
  ke warna langit tepat di horizon.
- **Kondisi laut ikut preset cahaya**: `waveScale`, `choppiness`, dan `fogDensity` ada di
  tiap preset cahaya, jadi Storm otomatis berombak besar dan berkabut.
- **Aset**: tidak ada aset eksternal. Semua noise dibuat di CPU saat start.
