import * as THREE from 'three/webgpu';
import { uniform, uniformArray } from 'three/tsl';

// Spektrum gelombang Gerstner berlapis (kaskade).
//
// Tiap kaskade berisi N gelombang yang vektor gelombangnya dikuantisasi ke
// kisi 2π/L, sehingga jumlahnya periodik sempurna dalam ubin berukuran L.
// Itu yang membuat hasilnya bisa di-bake ke tekstur berulang (tileable).
//
// Rumus yang sama dipakai di GPU (bake) dan CPU (apung kapal), jadi kapal
// selalu duduk tepat di permukaan yang terlihat.

const TAU = Math.PI * 2;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand) {
  const u = Math.max(rand(), 1e-6);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}

/** Vektor arah (x, z) dari azimuth derajat. 0 = -Z, 90 = +X. */
function azimuthToXZ(deg) {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a), -Math.cos(a)];
}

function buildCascade(cc, oceanConfig, rand) {
  const L = cc.tileSize;
  const count = cc.waves;
  const baseAz = oceanConfig.waveDirection;
  const used = new Set();
  const waves = [];

  for (let i = 0; i < count; i++) {
    // Panjang gelombang log-uniform, terstratifikasi supaya merata.
    const t = (i + 0.15 + rand() * 0.7) / count;
    const lambda = cc.minWavelength * Math.pow(cc.maxWavelength / cc.minWavelength, t);
    const spread = THREE.MathUtils.clamp(gaussian(rand) * 0.55, -1.4, 1.4) * cc.spread;
    const [ux, uz] = azimuthToXZ(baseAz + spread);
    const kIdeal = TAU / lambda;

    // Kuantisasi ke kisi (n, m) agar periodik dalam ubin L.
    let n = Math.round((ux * kIdeal * L) / TAU);
    let m = Math.round((uz * kIdeal * L) / TAU);
    if (n === 0 && m === 0) n = Math.sign(ux) || 1;
    if (used.has(`${n},${m}`)) {
      let best = null;
      let bestErr = Infinity;
      for (let dn = -1; dn <= 1; dn++) {
        for (let dm = -1; dm <= 1; dm++) {
          const nn = n + dn;
          const mm = m + dm;
          if ((nn === 0 && mm === 0) || used.has(`${nn},${mm}`)) continue;
          const err = Math.hypot(nn - (ux * kIdeal * L) / TAU, mm - (uz * kIdeal * L) / TAU);
          if (err < bestErr) {
            bestErr = err;
            best = [nn, mm];
          }
        }
      }
      if (!best) continue;
      [n, m] = best;
    }
    used.add(`${n},${m}`);

    const kx = (TAU * n) / L;
    const kz = (TAU * m) / L;
    const k = Math.hypot(kx, kz);
    const steep = cc.steepness * (0.7 + 0.6 * rand());

    waves.push({
      kx,
      kz,
      k,
      dirX: kx / k,
      dirZ: kz / k,
      wavelength: TAU / k,
      // Amplitudo dasar (sebelum dikali waveScale): kemiringan / bilangan gelombang.
      amp: steep / k,
      // Faktor Gerstner Q: jumlah Q*A*k per kaskade = choppiness * waveScale.
      qFactor: 1 / (k * count),
      omega: Math.sqrt(oceanConfig.gravity * k),
      phase0: rand() * TAU,
      phase: 0,
    });
  }

  const size = cc.textureSize ?? oceanConfig.textureSize;
  const packedA = waves.map(() => new THREE.Vector4());
  const packedB = waves.map(() => new THREE.Vector4());

  return {
    name: cc.name,
    tileSize: L,
    size,
    displace: cc.displace,
    waves,
    count: waves.length,
    packedA,
    packedB,
    // (kx, kz, amplitudo, amplitudo horizontal Q*A)
    uWaveA: uniformArray(packedA, 'vec4'),
    // (fase saat ini, omega, arahX, arahZ)
    uWaveB: uniformArray(packedB, 'vec4'),
    // Offset UV untuk floating origin: fract(origin / L), dihitung di CPU (double).
    uvOffset: uniform(new THREE.Vector2()),
    texelSize: L / size,
    // Opsi khusus kaskade detail (hanya normal): pudar jarak + sampel kedua diputar.
    detail: cc.detail ?? null,
  };
}

export class WaveSpectrum {
  constructor(oceanConfig) {
    this.config = oceanConfig;
    const rand = mulberry32(oceanConfig.seed * 9781 + 13);
    this.cascades = oceanConfig.cascades.map((cc) => buildCascade(cc, oceanConfig, rand));

    // Waktu simulasi (detik, presisi double di CPU).
    this.time = 0;
    this.waveScale = 0.5;
    this.choppiness = 0.75;

    // Floating origin: posisi dunia = posisi lokal + origin.
    this.origin = new THREE.Vector2();

    this._refresh();
  }

  update(dt, { waveScale, choppiness }) {
    this.time += dt;
    this.waveScale = waveScale;
    this.choppiness = choppiness;
    this._refresh();
  }

  _refresh() {
    const ws = this.waveScale;
    const chop = this.choppiness * ws;
    for (const c of this.cascades) {
      for (let i = 0; i < c.count; i++) {
        const w = c.waves[i];
        // Fase dibungkus ke [0, 2π) di CPU supaya presisi float di GPU tetap terjaga.
        w.phase = (((w.phase0 - w.omega * this.time) % TAU) + TAU) % TAU;
        w.ampNow = w.amp * ws;
        w.qaNow = w.qFactor * chop;
        c.packedA[i].set(w.kx, w.kz, w.ampNow, w.qaNow);
        c.packedB[i].set(w.phase, w.omega, w.dirX, w.dirZ);
      }
      const ox = this.origin.x / c.tileSize;
      const oz = this.origin.y / c.tileSize;
      c.uvOffset.value.set(ox - Math.floor(ox), oz - Math.floor(oz));
    }
  }

  /**
   * Pergeseran Gerstner (dx, dy, dz) untuk titik diam (x0, z0) di koordinat lokal.
   * Hanya kaskade yang `displace: true` (sama dengan yang menggeser mesh).
   */
  displacementAt(x0, z0, out = new THREE.Vector3()) {
    const X = x0 + this.origin.x;
    const Z = z0 + this.origin.y;
    let dx = 0;
    let dy = 0;
    let dz = 0;
    for (const c of this.cascades) {
      if (!c.displace) continue;
      for (let i = 0; i < c.count; i++) {
        const w = c.waves[i];
        const theta = w.kx * X + w.kz * Z + w.phase;
        const s = Math.sin(theta);
        const co = Math.cos(theta);
        dy += w.ampNow * s;
        dx += w.qaNow * w.dirX * co;
        dz += w.qaNow * w.dirZ * co;
      }
    }
    return out.set(dx, dy, dz);
  }

  /**
   * Tinggi permukaan di posisi lokal (x, z). Karena Gerstner menggeser titik
   * secara horizontal, dicari dulu titik diam yang setelah digeser jatuh di (x, z).
   */
  heightAt(x, z, iterations = 4) {
    let x0 = x;
    let z0 = z;
    for (let i = 0; i < iterations; i++) {
      this.displacementAt(x0, z0, _d);
      x0 = x - _d.x;
      z0 = z - _d.z;
    }
    return this.displacementAt(x0, z0, _d).y;
  }
}

const _d = new THREE.Vector3();
