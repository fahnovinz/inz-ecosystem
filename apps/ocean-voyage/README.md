# Ocean Voyage

Scene laut sinematik di browser: kapal berlayar di laut lepas dengan langit berawan.
Dibangun dengan three.js `WebGPURenderer` + TSL (Three Shading Language). Kalau browser
tidak punya WebGPU, renderer otomatis jatuh ke WebGL2 dengan shader yang sama.

> Status: **Fase 4 selesai** (langit, laut, kapal perusak + jejak buih, kamera chase,
> post-processing, panel kontrol). Optimasi performa dan uji resolusi rendah menyusul di Fase 5.

## Menjalankan

Butuh Node.js **20.19+ atau 22.12+** (syarat Vite 8; cek dengan `node -v`) dan Git.

Semua perintah npm harus dijalankan **di dalam folder `apps/ocean-voyage`**, tempat
`package.json` berada. Kalau dijalankan di folder lain, npm akan gagal dengan error
`ENOENT ... package.json`.

```bash
git clone -b claude/zen-faraday-bxynzw https://github.com/fahnovinz/inz-ecosystem.git
cd inz-ecosystem/apps/ocean-voyage
npm install
npm run dev
```

Kalau repositori sudah pernah di-clone, cukup ambil versi terbaru:

```bash
cd inz-ecosystem
git fetch origin
git checkout claude/zen-faraday-bxynzw
git pull
cd apps/ocean-voyage
npm install
npm run dev
```

Buka `http://localhost:5173`. Untuk build produksi: `npm run build`, lalu `npm run preview`.

### Windows: error "An Application Control policy has blocked this file"

Kalau `npm run dev` gagal dengan pesan `Cannot find native binding` dan di bawahnya ada
`An Application Control policy has blocked this file ... rolldown-binding.win32-x64-msvc.node`,
berarti Windows (biasanya **Smart App Control**) memblokir modul native milik Rolldown,
bundler di dalam Vite 8. Saran "hapus package-lock.json" di pesan error itu tidak akan
menolong. Ada dua jalan keluar:

1. **Jalankan tanpa bundler** (tanpa mengubah pengaturan Windows):

   ```powershell
   npm run serve
   ```

   Lalu buka `http://localhost:5173`. `scripts/serve.mjs` hanya memakai modul bawaan Node.js,
   jadi tidak ada yang bisa diblokir. File disajikan apa adanya, dan `index.html` disisipi
   *import map* supaya browser memuat three.js dan Tweakpane langsung dari `node_modules`.
   Tampilan dan performanya sama dengan `npm run dev`. Bedanya hanya tidak ada hot reload
   (refresh browser setelah mengubah kode), dan `npm run build` tetap butuh Vite.
   Opsi lain: `npm run serve -- --port 8080`, atau `npm run serve -- --host` supaya bisa
   dibuka dari HP di jaringan yang sama (dari alamat jaringan browser memakai WebGL2,
   karena WebGPU butuh localhost atau HTTPS).
2. **Matikan Smart App Control**: *Windows Security → App & browser control → Smart App
   Control → Off*. Setelah itu `npm run dev` dan `npm run build` jalan normal. Trade-off:
   perlindungan Windows berkurang, dan di sebagian versi Windows 11 fitur ini tidak bisa
   dinyalakan lagi tanpa reset/instal ulang Windows. Kalau laptop dikelola kantor
   (kebijakan WDAC), opsi ini biasanya tidak tersedia; pakai opsi 1.

Rolldown memang punya versi WebAssembly, tapi versi itu belum bisa membaca path Windows
(`C:\...`), jadi tidak dipakai sebagai solusi.

### Parameter URL (untuk tes)

| Parameter | Efek |
|-----------|------|
| `?webgl` | Paksa backend WebGL2 walaupun WebGPU tersedia |
| `?light=brightDay` | Preset cahaya awal: `brightDay`, `overcast`, `goldenHour`, `storm` |
| `?water=nordicSlate` | Preset air awal: `nordicSlate`, `tropical`, `deepOcean` |
| `?t=20` | Bekukan waktu simulasi laut di detik ke-20 (untuk membandingkan screenshot) |
| `?buoys` | Tampilkan 9 pelampung debug di tinggi air hasil hitungan CPU |
| `?grade=cinematic` | Preset grade awal: `softGlow`, `cinematic`, `natural` |
| `?shot=orbit` | Mode kamera awal: `chase` (default) atau `orbit` |
| `?fov=45` | FOV awal (30–90 derajat) |
| `?grain=0.5` | Kekuatan grain awal (0–1) |
| `?panel=0` | Mulai dengan panel tersembunyi |
| `?nopost` | Matikan post-processing (untuk membandingkan performa) |
| `?debug=foam` | Tampilan debug laut: `foam`, `normal`, `height`, atau `wake` (R = buih, G = aerasi, B = slick) |

Parameter bisa digabung, misalnya `?light=goldenHour&water=tropical`.

Badge di pojok kiri atas menunjukkan backend aktif (biru = WebGPU, oranye = WebGL2).
Arahkan kursor ke badge oranye untuk melihat alasan fallback.

## Kontrol

### Panel bawah

Panel horizontal di bawah layar. Di layar sempit (HP portrait) panel bisa digeser ke samping.

| Kontrol | Pilihan |
|---------|---------|
| **Grade** | Soft glow · Cinematic · Natural (transisi halus) |
| **Light** | Bright day · Overcast · Golden hour · Storm (langit, matahari, ombak, kabut ikut berubah) |
| **Water** | Nordic slate · Tropical · Deep ocean |
| **Shot** | Orbit · Chase |
| **FOV** | Slider 30–90° (berubah halus seperti zoom lensa) |
| **Grain** | Slider 0–1 |

### Keyboard, mouse, dan sentuhan

| Input | Aksi |
|-------|------|
| `H` | Sembunyikan/tampilkan panel (di HP: tombol **Kontrol** di kanan bawah) |
| `C` | Ganti shot: chase ↔ orbit |
| `F` | Tampilkan/sembunyikan FPS |
| Drag mouse / satu jari | Putar kamera (mode orbit) |
| Scroll / pinch | Zoom (mode orbit) |
| Klik kanan + drag / dua jari | Geser kamera (mode orbit) |

## Mengganti model kapal

Taruh file `ship.glb` di `public/models/`. Saat start, aplikasi memeriksa file itu. Kalau ada,
model dimuat dengan `GLTFLoader`. Kalau tidak ada atau gagal dimuat, kapal perusak prosedural
bawaan yang dipakai.

Atur orientasi, skala, dan garis air di `config.ship.model` (`src/config.js`):

| Kunci | Arti |
|-------|------|
| `url` | Lokasi model, default `/models/ship.glb` |
| `rotationY` | Rotasi (derajat) supaya haluan menghadap -Z |
| `scale` | Skala seragam |
| `fitLength` | Kalau diisi, model diskalakan supaya panjangnya sekian meter |
| `waterlineOffset` | Geser naik/turun (m) supaya garis air di y = 0 |

Panjang dan lebar dibaca dari bounding box, lalu dipakai untuk titik apung dan lebar wake.
Detail dan catatan lisensi ada di [`public/models/README.md`](public/models/README.md).
Pakai hanya model dengan lisensi yang jelas (misalnya CC0 atau CC-BY).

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
  ocean/wake.js        jejak kapal: buih turbulen, lengan & gelombang Kelvin, slick
  ocean/ocean.js       penyatu modul laut
  sky/sunLight.js      lampu matahari + langit untuk objek (warna dari modul langit)
  ship/hullShape.js    bentuk lambung (dipakai geometri kapal & wake)
  ship/destroyerModel.js kapal perusak prosedural gaya kelas Arleigh Burke
  ship/shipMaterials.js material kapal (cat haze gray, boot topping, dek helikopter)
  ship/shipLoader.js   muat GLB dari public/models, fallback ke kapal prosedural
  ship/ship.js         gerak maju + apung (heave, pitch, roll)
  camera/cameraRig.js  kamera chase (diredam) + orbit, FOV halus, transisi antar mode
  postfx/postfx.js     bloom, color grading, tone mapping, FXAA, vignette, grain
  ui/panel.js          panel kontrol bawah (Tweakpane + plugin-essentials)
  ui/hud.js            badge backend + FPS
scripts/serve.mjs     server tanpa bundler (`npm run serve`), cadangan kalau Vite tidak bisa jalan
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
- **Apung**: kaskade swell dan wind menggeser mesh, dan rumus yang sama dievaluasi di CPU
  (`ocean.heightAt(x, z)`), jadi kapal duduk tepat di permukaan tanpa readback GPU.
  `?buoys` memperlihatkannya.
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
- **Kapal**: perusak prosedural bergaya kelas Arleigh Burke Flight IIA (155 × 20 m), dibangun
  dari primitif: lambung flare dengan haluan miring, superstruktur bersudut dengan empat
  panel radar oktagonal, tiang miring, dua cerobong, meriam 5 inci, VLS depan & belakang,
  hangar, dan dek helikopter. Bukan replika presisi. Semua mesh digabung per material
  (7 draw call).
- **Gerak kapal**: tinggi air diambil di 8 titik lambung, lalu di-fit ke sebuah bidang
  (kuadrat terkecil) untuk mendapat heave, pitch, dan roll. Ketiganya dijalankan lewat
  pegas teredam dengan periode alami kapal (heave 8 s, pitch 7 s, roll 11 s), jadi kapal
  terasa berat dan tidak ikut riak kecil. Saat badai: heave ±2,6 m, pitch dan roll sekitar ±3°.
- **Floating origin**: kalau kapal sudah lebih dari 3,6 km dari titik 0, dunia digeser balik
  dengan kelipatan 900 m. Fase gelombang dihitung di CPU dengan presisi double, dan semua
  skala noise membagi habis 900 m, jadi tidak ada lompatan visual.
- **Wake**: dihitung analitik per piksel di shader laut, tanpa render target tambahan.
  - Buih turbulen di belakang buritan: putih pekat di dekat baling-baling, lalu pecah jadi
    guratan yang memudar dan melebar.
  - Garis buih di lengan Kelvin (±19,47°) dan buih bow wave di sepanjang lambung.
  - Gelombang Kelvin transversal + divergen (solusi fase stasioner, k = g/U²·(1 + tan²θ)),
    hanya berupa normal.
  - Air beraerasi di jalur wake tampak lebih toska, dan riak kecilnya diredam (slick).

  Noise buih menempel di air (koordinat sepanjang lintasan), jadi buih tertinggal dan tidak
  ikut bergeser bersama kapal. Trade-off: model analitik mengasumsikan kapal berlayar lurus.
- **Bayangan**: matahari memberi bayangan ke kapal sendiri (shadow map 2048², area ±95 m
  mengikuti kapal). Laut tidak menerima bayangan; itu sengaja, demi performa.
- **Kamera chase**: di belakang dan sedikit di atas kapal (215 m di belakang, 34 m di atas
  air). Gerak maju kapal diikuti langsung tanpa lag, sementara posisi relatif terhadap kapal
  diredam dalam koordinat silinder. Jadi saat pindah dari orbit, kamera berayun melengkung
  mengelilingi kapal dan tidak menembus lambung. Kamera ikut sedikit heave dan roll kapal,
  ditambah goyangan pelan seperti kamera di kapal pengiring, dan selalu dijaga di atas air.
- **Post-processing** (RenderPipeline three.js, satu rantai TSL untuk WebGPU & WebGL2):
  1. Exposure, lalu bloom lembut setengah resolusi.
  2. White balance, saturasi, dan kontras di ruang linear.
  3. Tone mapping ACES.
  4. Lift/gamma/gain dan split toning di ruang tampilan.
  5. FXAA.
  6. Vignette tipis dan grain film beranimasi (monokrom, paling terlihat di midtone).

  Hasil kedua backend identik (selisih rata-rata 0,3/255).
- **Color grading parametrik, bukan LUT 3D**: semua parameter berupa uniform, jadi
  perpindahan preset halus tanpa kompilasi ulang shader dan bisa diatur di `config.js`.
  Trade-off: look dari software grading eksternal tidak bisa diimpor langsung.
- **Panel**: Tweakpane dengan plugin `@tweakpane/plugin-essentials` untuk tombol segmen
  yang besar dan mudah disentuh. Plugin ini resmi dan berlisensi MIT.
- **Aset**: tidak ada aset eksternal. Semua noise dan kapal dibuat prosedural saat start.
- **Lisensi dependensi**: three.js, Tweakpane, plugin-essentials, dan Vite semuanya MIT.
