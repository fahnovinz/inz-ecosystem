// Semua parameter visual dikumpulkan di sini. Ubah angka di file ini untuk
// tweak tampilan tanpa menyentuh modul lain.
//
// Konvensi arah dunia:
//   - Kapal menghadap -Z (maju = -Z), kanan kapal = +X, atas = +Y.
//   - Azimuth matahari dalam derajat: 0 = tepat di depan kapal (-Z),
//     90 = kanan (+X), 180 = belakang (+Z).
//   - Satuan jarak: meter.

export const config = {
  renderer: {
    // Batas atas devicePixelRatio (layar retina 3x terlalu mahal untuk iGPU).
    maxPixelRatio: 2,
    // Skala resolusi render (1 = native). Fase 5 akan mengaturnya otomatis.
    renderScale: 1,
    // Tone mapping: 'aces' | 'agx' | 'neutral'
    toneMapping: 'aces',
  },

  camera: {
    fov: 55,
    near: 0.5,
    far: 60000,
    // Posisi awal (dipakai sebelum kamera chase ada di Fase 4).
    position: [0, 7, 22],
    target: [0, 5, -40],
  },

  sky: {
    // Ukuran piringan matahari (radian, ~0.53 derajat seperti aslinya, sedikit diperbesar).
    sunAngularRadius: 0.0075,
    sunDiscIntensity: 30,
    // Kompresi luminans langit (Reinhard). Kecil = horizon lebih redup & kontras.
    // 0 = mati (model Preetham murni, horizon cenderung putih total).
    horizonCompression: 1.5,
    // Kecepatan transisi antar preset cahaya (semakin besar semakin cepat).
    transitionSpeed: 1.6,

    clouds: {
      // Ketinggian lapisan awan (m). Mempengaruhi seberapa cepat awan "mengecil" ke horizon.
      altitude: 1600,
      // Satu ubin tekstur noise = berapa meter di lapisan awan.
      tileSize: 16000,
      // Lebar transisi tepi awan (0.05 tajam, 0.4 sangat lembut).
      softness: 0.22,
      // Jarak di mana awan larut ke kabut atmosfer (m).
      fadeDistance: 70000,
      // Pengali kecepatan angin untuk gerak awan (awan asli terlalu lambat untuk sinematik).
      speedMultiplier: 6,
      // Kecepatan lapisan detail relatif terhadap lapisan utama (efek awan "bergolak").
      detailDrift: 1.7,
    },
  },

  // Preset cahaya: tiap preset mengatur matahari, atmosfer, awan, dan eksposur.
  // Nilai di-interpolasi halus saat berganti preset.
  lightPresets: {
    brightDay: {
      label: 'Bright day',
      sunElevation: 48,
      sunAzimuth: 35,
      sunIntensity: 1.0,
      turbidity: 2.2,
      rayleigh: 1.0,
      mieCoefficient: 0.004,
      mieDirectionalG: 0.8,
      overcast: 0.0,
      overcastColor: [0.62, 0.66, 0.7],
      cloudCoverage: 0.52,
      cloudDensity: 0.9,
      cloudDarkness: 0.0,
      windSpeed: 9,
      windDirection: 210,
      exposure: 0.52,
    },
    overcast: {
      label: 'Overcast',
      sunElevation: 38,
      sunAzimuth: 20,
      sunIntensity: 0.35,
      turbidity: 6,
      rayleigh: 0.7,
      mieCoefficient: 0.006,
      mieDirectionalG: 0.72,
      overcast: 0.85,
      overcastColor: [0.6, 0.63, 0.66],
      cloudCoverage: 0.64,
      cloudDensity: 0.85,
      cloudDarkness: 0.18,
      windSpeed: 13,
      windDirection: 200,
      exposure: 0.62,
    },
    goldenHour: {
      label: 'Golden hour',
      sunElevation: 4.5,
      sunAzimuth: 18,
      sunIntensity: 1.25,
      turbidity: 3.2,
      rayleigh: 1.9,
      mieCoefficient: 0.006,
      mieDirectionalG: 0.86,
      overcast: 0.0,
      overcastColor: [0.55, 0.48, 0.44],
      cloudCoverage: 0.46,
      cloudDensity: 0.8,
      cloudDarkness: 0.05,
      windSpeed: 7,
      windDirection: 230,
      exposure: 0.95,
    },
    storm: {
      label: 'Storm',
      sunElevation: 24,
      sunAzimuth: 60,
      sunIntensity: 0.15,
      turbidity: 9,
      rayleigh: 0.5,
      mieCoefficient: 0.008,
      mieDirectionalG: 0.7,
      overcast: 0.96,
      overcastColor: [0.36, 0.39, 0.42],
      cloudCoverage: 0.74,
      cloudDensity: 0.95,
      cloudDarkness: 0.6,
      windSpeed: 26,
      windDirection: 190,
      exposure: 0.78,
    },
  },

  // Preset yang aktif saat aplikasi dibuka. Bisa juga lewat URL: ?light=goldenHour
  initial: {
    light: 'brightDay',
  },

  hud: {
    showFps: true,
  },
};
