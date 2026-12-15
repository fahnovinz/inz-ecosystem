import * as THREE from 'three/webgpu';
import { Fn, float, vec3, acos, cos, pow, exp, max, mix, clamp, dot } from 'three/tsl';

// Model langit analitik Preetham ("A Practical Analytic Model for Daylight").
// Konstanta dan bentuk persamaan mengikuti implementasi Sky/SkyMesh di
// three.js (MIT). Di sini koefisien dihitung di CPU sekali per frame, lalu
// fungsi TSL yang sama dipakai oleh kubah langit, pantulan laut, dan kabut.

const PI = Math.PI;
const TOTAL_RAYLEIGH = new THREE.Vector3(5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5);
const MIE_CONST = new THREE.Vector3(1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14);
const CUTOFF_ANGLE = 1.6110731556870734;
const STEEPNESS = 1.5;
const EE = 1000;
const RAYLEIGH_ZENITH_LENGTH = 8.4e3;
const MIE_ZENITH_LENGTH = 1.25e3;
// Faktor eksposur bawaan model, supaya angka langit ada di kisaran ~0..1.
export const SKY_SCALE = 0.04;
const NIGHT_BIAS = new THREE.Vector3(0, 0.0003, 0.00075);

/** Koefisien atmosfer untuk satu keadaan (matahari + parameter preset + kompresi horizon). */
export function computeAtmosphereCoefficients(sunDir, params, out) {
  const zenithCos = THREE.MathUtils.clamp(sunDir.y, -1, 1);
  out.sunE = EE * Math.max(0, 1 - Math.exp(-(CUTOFF_ANGLE - Math.acos(zenithCos)) / STEEPNESS));
  out.betaR.copy(TOTAL_RAYLEIGH).multiplyScalar(params.rayleigh);
  const c = 0.2 * params.turbidity * 10e-18;
  out.betaM.copy(MIE_CONST).multiplyScalar(0.434 * c * params.mieCoefficient);
  out.mieG = params.mieDirectionalG;
  out.compression = params.compression;
  return out;
}

/** Transmitansi atmosfer (Fex) ke arah `dir` — warna cahaya matahari yang sampai. */
export function extinctionCPU(dir, coeff, out = new THREE.Vector3()) {
  const dy = Math.max(dir.y, 0);
  const zenithAngle = Math.acos(dy);
  const inv = 1 / (Math.cos(zenithAngle) + 0.15 * Math.pow(93.885 - (zenithAngle * 180) / PI, -1.253));
  const sR = RAYLEIGH_ZENITH_LENGTH * inv;
  const sM = MIE_ZENITH_LENGTH * inv;
  out.set(
    Math.exp(-(coeff.betaR.x * sR + coeff.betaM.x * sM)),
    Math.exp(-(coeff.betaR.y * sR + coeff.betaM.y * sM)),
    Math.exp(-(coeff.betaR.z * sR + coeff.betaM.z * sM)),
  );
  return out;
}

/** Versi CPU dari radiansi langit cerah (tanpa awan/matahari). */
export function atmosphereCPU(dir, sunDir, coeff, out = new THREE.Vector3()) {
  const fex = extinctionCPU(dir, coeff, _fex);
  const cosTheta = dir.dot(sunDir);
  const rPhase = (3 / (16 * PI)) * (1 + (cosTheta * 0.5 + 0.5) ** 2);
  const g = coeff.mieG;
  const g2 = g * g;
  const mPhase = ((1 / (4 * PI)) * (1 - g2)) / Math.pow(1 - 2 * g * cosTheta + g2, 1.5);
  const sunMix = THREE.MathUtils.clamp(Math.pow(1 - sunDir.y, 5), 0, 1);

  const channel = (bR, bM, f) => {
    const ratio = (bR * rPhase + bM * mPhase) / (bR + bM);
    let lin = Math.pow(coeff.sunE * ratio * (1 - f), 1.5);
    lin *= THREE.MathUtils.lerp(1, Math.pow(coeff.sunE * ratio * f, 0.5), sunMix);
    return (lin + 0.1 * f) * SKY_SCALE;
  };

  out.set(
    channel(coeff.betaR.x, coeff.betaM.x, fex.x) + NIGHT_BIAS.x,
    channel(coeff.betaR.y, coeff.betaM.y, fex.y) + NIGHT_BIAS.y,
    channel(coeff.betaR.z, coeff.betaM.z, fex.z) + NIGHT_BIAS.z,
  );
  return compressCPU(out, coeff.compression);
}

/**
 * Model Preetham membuat horizon ~10x lebih terang dari zenith, sehingga
 * horizon jadi putih total. Kompresi luminans ala Reinhard (warna tetap)
 * menurunkan rasio itu ke kisaran yang lebih mirip foto langit asli.
 */
function compressCPU(v, lw) {
  if (!(lw > 0)) return v;
  const lum = 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z;
  return v.multiplyScalar(1 / (1 + lum / lw));
}
const _fex = new THREE.Vector3();

/**
 * Membuat fungsi TSL atmosfer yang membaca uniform bersama.
 * @returns {(dir: Node) => Node} radiansi langit cerah (vec3) ke arah `dir`.
 */
export function createAtmosphereNode(u) {
  return Fn(([dir]) => {
    const dy = max(dir.y, 0.0);
    const zenithAngle = acos(dy);
    const inv = float(1).div(cos(zenithAngle).add(float(0.15).mul(pow(float(93.885).sub(zenithAngle.mul(180 / PI)), -1.253))));
    const sR = inv.mul(RAYLEIGH_ZENITH_LENGTH);
    const sM = inv.mul(MIE_ZENITH_LENGTH);
    const fex = exp(u.betaR.mul(sR).add(u.betaM.mul(sM)).negate());

    const cosTheta = dot(dir, u.sunDir);
    const rPhase = float(3 / (16 * PI)).mul(cosTheta.mul(0.5).add(0.5).pow2().add(1));
    const g2 = u.mieG.mul(u.mieG);
    const mPhase = float(1 / (4 * PI))
      .mul(g2.oneMinus())
      .div(pow(float(1).sub(u.mieG.mul(2).mul(cosTheta)).add(g2), 1.5));

    const ratio = u.betaR.mul(rPhase).add(u.betaM.mul(mPhase)).div(u.betaR.add(u.betaM));
    const lin = pow(u.sunE.mul(ratio).mul(fex.oneMinus()), vec3(1.5)).toVar();
    lin.mulAssign(mix(vec3(1), pow(u.sunE.mul(ratio).mul(fex), vec3(0.5)), clamp(pow(u.sunDir.y.oneMinus(), 5), 0, 1)));

    const raw = lin.add(fex.mul(0.1)).mul(SKY_SCALE).add(vec3(NIGHT_BIAS.x, NIGHT_BIAS.y, NIGHT_BIAS.z));
    const lum = dot(raw, vec3(0.2126, 0.7152, 0.0722));
    const clear = raw.div(lum.div(u.compression).add(1.0));

    // Mendung: langit ditarik ke abu-abu rata yang sedikit lebih terang di zenith.
    const overcastSky = u.overcastColor.mul(mix(0.82, 1.08, dy.sqrt()));
    return mix(clear, overcastSky, u.overcast);
  });
}
