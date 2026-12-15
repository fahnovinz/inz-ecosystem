import * as THREE from 'three/webgpu';

// Tekstur noise prosedural yang bisa di-tile (tanpa aset eksternal).
// Dibuat sekali di CPU saat start, lalu dipakai bersama oleh awan dan laut.
//
//   R : fbm Perlin + Worley (bentuk awan "menggumpal")
//   G : fbm Perlin frekuensi tinggi (detail / erosi tepi)
//   B : Worley terbalik (pola sel, dipakai untuk buih)
//   A : Perlin frekuensi rendah (variasi tutupan awan per wilayah)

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

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Perlin gradient noise yang periodik dengan perioda `period` sel. */
function perlin(x, y, period, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;

  const grad = (ix, iy, dx, dy) => {
    const px = ((ix % period) + period) % period;
    const py = ((iy % period) + period) % period;
    const a = hash2(px, py, seed) * Math.PI * 2;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };

  const n00 = grad(x0, y0, fx, fy);
  const n10 = grad(x0 + 1, y0, fx - 1, fy);
  const n01 = grad(x0, y0 + 1, fx, fy - 1);
  const n11 = grad(x0 + 1, y0 + 1, fx - 1, fy - 1);
  const u = fade(fx);
  const v = fade(fy);
  return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
}

/** Jarak ke titik fitur terdekat (Worley F1), periodik. */
function worley(x, y, period, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  let best = 9;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = x0 + ox;
      const cy = y0 + oy;
      const px = ((cx % period) + period) % period;
      const py = ((cy % period) + period) % period;
      const fx = cx + hash2(px, py, seed);
      const fy = cy + hash2(px, py, seed + 17);
      const d = (fx - x) ** 2 + (fy - y) ** 2;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

function fbm(fn, u, v, basePeriod, octaves, seed, gain = 0.5) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += fn(u * period, v * period, period, seed + i * 101) * amp;
    norm += amp;
    amp *= gain;
    period *= 2;
  }
  return sum / norm;
}

function normalizeChannel(values) {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const range = max - min || 1;
  for (let i = 0; i < values.length; i++) values[i] = (values[i] - min) / range;
  return values;
}

export function createNoiseTexture(size = 256, seed = 1337) {
  const rand = mulberry32(seed);
  const s0 = Math.floor(rand() * 1e6);

  const count = size * size;
  const chR = new Float32Array(count);
  const chG = new Float32Array(count);
  const chB = new Float32Array(count);
  const chA = new Float32Array(count);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const i = y * size + x;

      const p = fbm(perlin, u, v, 4, 6, s0, 0.52);
      const w = 1 - fbm(worley, u, v, 5, 3, s0 + 900, 0.45);
      // Perlin-Worley: Perlin menentukan bentuk, Worley memberi gumpalan bulat.
      chR[i] = p * 0.62 + (w - 0.5) * 0.55;

      chG[i] = fbm(perlin, u, v, 16, 4, s0 + 3000, 0.55);
      chB[i] = 1 - fbm(worley, u, v, 8, 2, s0 + 5000, 0.4);
      chA[i] = fbm(perlin, u, v, 2, 3, s0 + 7000, 0.5);
    }
  }

  normalizeChannel(chR);
  normalizeChannel(chG);
  normalizeChannel(chB);
  normalizeChannel(chA);

  const data = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    data[i * 4 + 0] = Math.round(chR[i] * 255);
    data[i * 4 + 1] = Math.round(chG[i] * 255);
    data[i * 4 + 2] = Math.round(chB[i] * 255);
    data[i * 4 + 3] = Math.round(chA[i] * 255);
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.name = 'ProceduralNoise';
  tex.needsUpdate = true;
  return tex;
}
