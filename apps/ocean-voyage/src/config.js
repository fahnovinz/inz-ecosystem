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
    // Rentang slider FOV di panel (derajat, vertikal).
    fovRange: [30, 90],
    // Kecepatan FOV menuju nilai slider (1/detik). Besar = cepat.
    fovDamping: 5,
    near: 0.5,
    far: 60000,

    // Kamera chase: di belakang dan sedikit di atas kapal, posisi relatif kapal (m).
    chase: {
      distance: 215, // di belakang tengah kapal
      height: 34, // di atas permukaan laut rata-rata
      lateral: 0, // geser ke kanan (+) / kiri (-)
      lookAhead: 40, // titik bidik di depan tengah kapal
      lookHeight: 6,
      // Redaman (1/detik): kecil = kamera lebih "malas" mengikuti belokan & heave.
      positionDamping: 1.4,
      targetDamping: 2.6,
      // Porsi heave kapal yang ikut dirasakan kamera, dan kemiringan horizon dari roll kapal.
      heaveFollow: 0.35,
      rollFollow: 0.18,
      // Goyangan pelan seperti kamera di kapal pengiring (m, Hz).
      swayAmplitude: 0.7,
      swayFrequency: 0.09,
      // Jarak minimum kamera dari permukaan air (m).
      minClearance: 4,
    },

    // Kamera orbit: drag untuk memutar mengelilingi kapal; ikut bergeser bersama kapal.
    orbit: {
      position: [62, 30, 150], // posisi awal relatif tengah kapal
      targetHeight: 9,
      minDistance: 35,
      maxDistance: 1200,
    },
  },

  // Post-processing (urutan: bloom → white balance/saturasi/kontras → tone mapping
  // → lift/gamma/gain + split toning → FXAA → vignette + grain).
  postfx: {
    enabled: true,
    // Anti-aliasing murah setelah tone mapping. Matikan kalau GPU sangat lemah.
    fxaa: true,
    // Kecepatan transisi antar preset grade.
    transitionSpeed: 2.2,
    grain: {
      // Amplitudo maksimum grain saat slider = 1 (dalam nilai warna 0..1).
      intensity: 0.085,
      // Ukuran butir dalam piksel layar (CSS px); dikalikan devicePixelRatio.
      size: 1.15,
    },
    vignette: {
      // Mulai & akhir gradasi vignette (0 = tengah layar, 1 = sudut).
      start: 0.5,
      end: 1.12,
    },
  },

  // Preset color grading. Warna linear; lift/gain/split tint dalam ruang tampilan.
  //  bloom*       : kekuatan, radius (0..1), ambang luminans & kelembutan ambang
  //  exposureBias : stop (+1 = 2x lebih terang) di atas exposure preset cahaya
  //  temperature  : -1 dingin .. +1 hangat; tint: -1 hijau .. +1 magenta
  //  saturation, contrast: 1 = netral
  //  lift/gamma/gain: koreksi bayangan/midtone/highlight per kanal
  //  shadowTint/highlightTint + splitAmount: split toning
  //  vignette     : kegelapan sudut (0..1)
  gradePresets: {
    softGlow: {
      label: 'Soft glow',
      bloomStrength: 0.26,
      bloomRadius: 0.7,
      bloomThreshold: 0.78,
      bloomSoftness: 0.45,
      exposureBias: 0.05,
      temperature: 0.1,
      tint: 0.02,
      saturation: 0.94,
      contrast: 0.92,
      lift: [0.015, 0.017, 0.024],
      gamma: [1.04, 1.03, 1.02],
      gain: [1.0, 0.985, 0.96],
      shadowTint: [0.01, 0.02, 0.05],
      highlightTint: [0.06, 0.03, 0.0],
      splitAmount: 0.5,
      vignette: 0.16,
    },
    cinematic: {
      label: 'Cinematic',
      bloomStrength: 0.22,
      bloomRadius: 0.55,
      bloomThreshold: 0.8,
      bloomSoftness: 0.35,
      exposureBias: -0.08,
      temperature: 0.03,
      tint: 0.0,
      saturation: 0.86,
      contrast: 1.14,
      lift: [0.0, 0.012, 0.02],
      gamma: [0.98, 1.0, 1.02],
      gain: [1.03, 1.0, 0.96],
      shadowTint: [-0.02, 0.025, 0.05],
      highlightTint: [0.07, 0.035, -0.02],
      splitAmount: 0.75,
      vignette: 0.3,
    },
    natural: {
      label: 'Natural',
      bloomStrength: 0.1,
      bloomRadius: 0.35,
      bloomThreshold: 0.95,
      bloomSoftness: 0.2,
      exposureBias: 0.0,
      temperature: 0.0,
      tint: 0.0,
      saturation: 1.0,
      contrast: 1.0,
      lift: [0.0, 0.0, 0.0],
      gamma: [1.0, 1.0, 1.0],
      gain: [1.0, 1.0, 1.0],
      shadowTint: [0.0, 0.0, 0.0],
      highlightTint: [0.0, 0.0, 0.0],
      splitAmount: 0.0,
      vignette: 0.1,
    },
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
      // Kondisi laut: skala tinggi ombak, ketajaman puncak, kepadatan kabut.
      waveScale: 0.6,
      choppiness: 0.8,
      fogDensity: 0.00011,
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
      waveScale: 0.68,
      choppiness: 0.8,
      fogDensity: 0.00016,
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
      waveScale: 0.42,
      choppiness: 0.7,
      fogDensity: 0.0001,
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
      waveScale: 1.0,
      choppiness: 0.95,
      fogDensity: 0.00032,
    },
  },

  ocean: {
    gravity: 9.81,
    // Arah rambat ombak (azimuth, derajat). 160 = datang dari depan-kiri kapal.
    waveDirection: 160,
    // Seed acak untuk spektrum gelombang (ganti untuk pola laut berbeda).
    seed: 7,
    // Resolusi tekstur hasil bake per kaskade.
    textureSize: 256,

    // Kaskade Gerstner. Tiap kaskade = sekumpulan gelombang yang periodik dalam
    // satu ubin (tileSize, meter), di-bake ke tekstur tiap frame.
    // `displace: true` = ikut menggeser vertex (geometri + apung kapal);
    // false = hanya normal & buih (detail permukaan).
    // Ukuran ubin sengaja tidak kelipatan satu sama lain agar pengulangan tidak terlihat.
    cascades: [
      { name: 'swell', tileSize: 613, minWavelength: 34, maxWavelength: 220, waves: 16, steepness: 0.065, spread: 28, displace: true },
      { name: 'wind', tileSize: 97.3, minWavelength: 5.2, maxWavelength: 28, waves: 16, steepness: 0.085, spread: 55, displace: true },
      {
        name: 'chop',
        tileSize: 17.1,
        minWavelength: 0.8,
        maxWavelength: 4.6,
        waves: 16,
        steepness: 0.075,
        spread: 90,
        displace: false,
        // fadeStart/fadeEnd (m): detail penuh di bawah fadeStart, hilang di fadeEnd.
        detail: { fadeStart: 60, fadeEnd: 420, angle: 0.63, scale: 0.71 },
      },
      {
        name: 'ripple',
        tileSize: 3.13,
        minWavelength: 0.14,
        maxWavelength: 0.8,
        waves: 12,
        steepness: 0.075,
        spread: 120,
        displace: false,
        textureSize: 128,
        detail: { fadeStart: 8, fadeEnd: 70, angle: 1.17, scale: 0.67 },
      },
    ],

    mesh: {
      // Mesh polar yang mengikuti kamera: rapat di dekat, jarang ke horizon.
      segments: 320,
      innerRadius: 0.5,
      outerRadius: 32000,
      // >1 = cincin radial lebih jarang dari jarak antar segmen (hemat vertex,
      // aman karena permukaan jauh dilihat dari sudut sangat landai).
      radialStretch: 2.0,
      // Displacement dipudarkan pelan-pelan menjelang batas luar.
      displacementFadeStart: 6000,
      displacementFadeEnd: 16000,
    },

    shading: {
      // Kekasaran (GGX alpha) dekat kamera dan di kejauhan.
      roughnessNear: 0.08,
      roughnessFar: 0.3,
      roughnessDistance: 1800,
      // Sigma kemiringan untuk Fresnel (lihat oceanMaterial): dekat vs jauh.
      fresnelSigmaNear: 0.04,
      fresnelSigmaFar: 0.2,
      sunSpecular: 3.0,
      reflectionStrength: 1.0,
      // Tinggi kamera di atas air untuk kabut: kabut ditipiskan bila kamera tinggi.
      fogHeightFalloff: 0.0015,
    },

    foam: {
      // Buih muncul saat permukaan "terkompresi" (Jacobian < 1).
      threshold: 0.24,
      softness: 0.22,
      coverage: 1.0,
      // Skala tekstur buih (meter per ubin noise).
      textureScale: 9,
    },
  },

  ship: {
    // Model glTF/GLB opsional. Kalau file tidak ada, dipakai kapal perusak prosedural.
    model: {
      url: '/models/ship.glb',
      // Setelah rotasi ini, haluan model harus menghadap -Z.
      rotationY: 0,
      scale: 1,
      // Kalau diisi (meter), model diskalakan otomatis supaya panjangnya segini.
      fitLength: null,
      // Geser model naik/turun (m) supaya garis air desain (y = 0) pas.
      waterlineOffset: 0,
    },

    // Dimensi kapal prosedural: perusak kelas Arleigh Burke (Flight IIA).
    length: 155,
    beam: 20.1,
    draft: 6.3,

    // Kecepatan maju (m/s). 7 m/s ≈ 13.6 knot.
    speed: 7,
    // Arah haluan (azimuth, derajat). 0 = -Z.
    heading: 0,

    motion: {
      // Periode alami (detik) & redaman tiap gerak. Kapal besar = lambat dan berat.
      heavePeriod: 8,
      heaveDamping: 0.45,
      pitchPeriod: 7,
      pitchDamping: 0.5,
      rollPeriod: 11,
      rollDamping: 0.16,
      // Pengali sudut kemiringan dari permukaan air.
      pitchScale: 1,
      rollScale: 1.3,
      // Koreksi kemudi kecil (derajat) supaya haluan tidak kaku lurus.
      yawWander: 0.6,
    },

    shadows: true,
    shadowMapSize: 2048,
  },

  // Cahaya untuk objek (kapal). Warna matahari & langit diambil dari modul langit.
  lighting: {
    sunIntensity: 9,
    skyIntensity: 3.2,
    // 0 = warna langit apa adanya, 1 = abu-abu netral.
    skyDesaturate: 0.35,
    // Warna dasar dari bawah (air laut gelap) + porsi pantulan langit horizon.
    groundColor: [0.012, 0.02, 0.024],
    seaReflection: 0.35,
  },

  // Jejak buih kapal.
  wake: {
    // Jarak (m) buih wake turbulen di belakang buritan memudar. Aerasi bertahan
    // 1,6× lebih lama, slick (air halus) 2,5× lebih lama.
    turbulentLength: 380,
    // Lebar awal wake relatif setengah lebar kapal, dan pelebaran per meter.
    turbulentWidth: 1.0,
    spread: 0.05,
    // Buih di lengan gelombang Kelvin (V di kiri-kanan kapal).
    kelvinFoamLength: 230,
    // Gelombang Kelvin (hanya normal): amplitudo (m) & jarak peluruhan (m).
    kelvinWaveAmplitude: 0.45,
    kelvinWaveDecay: 650,
    // Buih di sisi lambung & haluan.
    hullFoam: 1.0,
    // Air beraerasi di wake (lebih terang/kehijauan).
    aeration: 0.7,
  },

  // Preset warna air. Nilai warna dalam ruang linear.
  waterPresets: {
    nordicSlate: {
      label: 'Nordic slate',
      deepColor: [0.006, 0.02, 0.026],
      scatterColor: [0.03, 0.1, 0.1],
      sssColor: [0.06, 0.2, 0.17],
      sssStrength: 0.9,
      foamAlbedo: 0.78,
      roughnessScale: 1.15,
    },
    tropical: {
      label: 'Tropical',
      deepColor: [0.0, 0.045, 0.07],
      scatterColor: [0.02, 0.2, 0.22],
      sssColor: [0.06, 0.55, 0.48],
      sssStrength: 1.5,
      foamAlbedo: 0.92,
      roughnessScale: 0.9,
    },
    deepOcean: {
      label: 'Deep ocean',
      deepColor: [0.0, 0.008, 0.03],
      scatterColor: [0.004, 0.035, 0.09],
      sssColor: [0.02, 0.13, 0.25],
      sssStrength: 0.8,
      foamAlbedo: 0.85,
      roughnessScale: 1.0,
    },
  },

  // Preset yang aktif saat aplikasi dibuka. Bisa juga lewat URL: ?light=goldenHour&water=tropical
  initial: {
    light: 'brightDay',
    water: 'nordicSlate',
    grade: 'cinematic',
    shot: 'chase', // 'chase' | 'orbit'
    grain: 0.3,
  },

  hud: {
    showFps: true,
  },

  ui: {
    // Panel kontrol bawah tampil saat start (tombol H untuk sembunyi/tampil).
    panelVisible: true,
  },
};
