import * as THREE from 'three/webgpu';
import {
  Fn,
  uniform,
  float,
  vec3,
  vec4,
  max,
  mix,
  clamp,
  dot,
  exp,
  sqrt,
  pow,
  smoothstep,
  texture,
  normalize,
  positionWorld,
  cameraPosition,
  modelViewProjection,
} from 'three/tsl';
import { atmosphereCPU, computeAtmosphereCoefficients, createAtmosphereNode, extinctionCPU } from './atmosphere.js';

const EARTH_RADIUS = 6.36e6;
const DEG = Math.PI / 180;

// Parameter preset yang di-interpolasi halus saat ganti preset.
const SCALAR_KEYS = [
  'sunElevation',
  'sunIntensity',
  'turbidity',
  'rayleigh',
  'mieCoefficient',
  'mieDirectionalG',
  'overcast',
  'cloudCoverage',
  'cloudDensity',
  'cloudDarkness',
  'windSpeed',
  'exposure',
];
const ANGLE_KEYS = ['sunAzimuth', 'windDirection'];

function shortestAngleLerp(a, b, t) {
  let d = ((b - a + 540) % 360) - 180;
  return a + d * t;
}

/** Arah matahari dari elevasi/azimuth (derajat). Azimuth 0 = -Z, 90 = +X. */
export function sunDirectionFromAngles(elevationDeg, azimuthDeg, out = new THREE.Vector3()) {
  const e = elevationDeg * DEG;
  const a = azimuthDeg * DEG;
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
}

/**
 * Langit: atmosfer fisik + awan prosedural + piringan matahari.
 *
 * Selain menggambar kubah langit, modul ini mengekspor fungsi TSL
 * `radiance(dir)` dan `fogColor(dir)` yang dipakai laut untuk pantulan dan
 * kabut, sehingga horizon laut selalu menyatu dengan langit.
 */
export class Sky {
  constructor(skyConfig, noiseTexture) {
    this.config = skyConfig;
    this.noiseTexture = noiseTexture;

    this.state = null;
    this.target = null;

    // Nilai turunan di CPU (dipakai modul lain, misal lampu kapal di Fase 3).
    this.sunDirection = new THREE.Vector3(0, 1, 0);
    this.sunColor = new THREE.Color();
    this.skyZenith = new THREE.Color();
    this.skyHorizon = new THREE.Color();
    this.exposure = 0.5;

    this._coeff = { sunE: 0, betaR: new THREE.Vector3(), betaM: new THREE.Vector3(), mieG: 0.8 };
    this._cloudOffset = new THREE.Vector2(0.13, 0.71);
    this._cloudOffset2 = new THREE.Vector2(0.52, 0.27);

    const c = skyConfig.clouds;
    this.uniforms = {
      sunDir: uniform(new THREE.Vector3(0, 1, 0)),
      betaR: uniform(new THREE.Vector3()),
      betaM: uniform(new THREE.Vector3()),
      sunE: uniform(0),
      mieG: uniform(0.8),
      compression: uniform(skyConfig.horizonCompression),
      overcast: uniform(0),
      overcastColor: uniform(new THREE.Color(0.6, 0.6, 0.6)),
      sunColor: uniform(new THREE.Color()),
      sunDiscColor: uniform(new THREE.Color()),
      sunCosRadius: uniform(Math.cos(skyConfig.sunAngularRadius)),
      skyZenith: uniform(new THREE.Color()),
      skyHorizon: uniform(new THREE.Color()),
      cloudCoverage: uniform(0.4),
      cloudDensity: uniform(0.8),
      cloudDarkness: uniform(0),
      cloudSoftness: uniform(c.softness),
      cloudAltitude: uniform(c.altitude),
      cloudScale: uniform(1 / c.tileSize),
      cloudFade: uniform(1 / c.fadeDistance),
      cloudOffset: uniform(this._cloudOffset),
      cloudOffset2: uniform(this._cloudOffset2),
    };

    this.atmosphere = createAtmosphereNode(this.uniforms);
    this._cloudsFull = this._createCloudsNode({ detail: true, lightSample: true });
    this._cloudsCheap = this._createCloudsNode({ detail: false, lightSample: false });

    /** Radiansi langit lengkap (atmosfer + awan + matahari) ke arah `dir`. */
    this.radiance = this._createSkyNode({ clouds: this._cloudsFull, sunDisc: true });
    /** Versi lebih murah untuk pantulan: awan tanpa detail, tanpa piringan matahari. */
    this.reflectionRadiance = this._createSkyNode({ clouds: this._cloudsCheap, sunDisc: false });
    /** Warna kabut: atmosfer di dekat horizon pada azimuth yang sama, tanpa awan. */
    this.fogColor = Fn(([dir]) => {
      const flat = normalize(vec3(dir.x, max(dir.y, 0.0).mul(0.35).add(0.02), dir.z));
      return this.atmosphere(flat);
    });

    this.mesh = this._createDome();
  }

  _createCloudsNode({ detail, lightSample }) {
    const u = this.uniforms;
    const tex = this.noiseTexture;

    const shapeAt = (uv) => {
      const base = texture(tex, uv).r;
      if (!detail) return base;
      const fine = texture(tex, uv.mul(3.3).add(u.cloudOffset2)).g;
      return base.mul(0.74).add(fine.mul(0.26));
    };

    // Mengembalikan vec4(warnaAwan, alpha).
    return Fn(([dir, skyColor]) => {
      const dy = max(dir.y, 0.0);

      // Jarak ke kulit bola awan (bumi melengkung) — stabil secara numerik.
      const h = u.cloudAltitude;
      const k = h.mul(2 * EARTH_RADIUS).add(h.mul(h));
      const rdy = dy.mul(EARTH_RADIUS);
      const dist = k.div(sqrt(rdy.mul(rdy).add(k)).add(rdy));

      const uv = dir.xz.mul(dist).mul(u.cloudScale).add(u.cloudOffset).toVar();

      const region = texture(tex, uv.mul(0.21).add(0.37)).a;
      const coverage = clamp(u.cloudCoverage.add(region.sub(0.5).mul(0.55)), 0.0, 1.0);
      const threshold = coverage.oneMinus().toVar();

      const shape = shapeAt(uv);
      const density = smoothstep(threshold, threshold.add(u.cloudSoftness), shape).toVar();
      const thickness = clamp(shape.sub(threshold).mul(3.0), 0.0, 1.0);

      // Bayangan-diri: sampel kepadatan sedikit ke arah matahari.
      let sunTransmittance;
      if (lightSample) {
        const shapeToSun = shapeAt(uv.add(u.sunDir.xz.mul(0.045)));
        sunTransmittance = exp(max(shapeToSun.sub(threshold), 0.0).mul(-7.0));
      } else {
        sunTransmittance = exp(thickness.mul(-1.6));
      }

      // Hamburan maju Henyey-Greenstein (g = 0.6): tepi awan berkilau saat membelakangi matahari.
      const cosTheta = dot(dir, u.sunDir);
      const hg = float(0.64).div(pow(float(1.36).sub(cosTheta.mul(1.2)), 1.5));
      const phase = mix(1.0, hg, 0.45);
      const powder = mix(1.0, exp(thickness.mul(-2.5)).oneMinus(), 0.35);

      const sunLight = u.sunColor.mul(sunTransmittance).mul(phase).mul(powder);
      const ambient = mix(u.skyHorizon, u.skyZenith, 0.55).mul(mix(1.15, 0.5, thickness));
      const cloudColor = sunLight.mul(0.85).add(ambient).mul(mix(1.0, 0.3, u.cloudDarkness)).toVar();

      // Perspektif udara: awan jauh larut ke warna langit di belakangnya.
      const aerial = exp(dist.mul(u.cloudFade).negate());
      cloudColor.assign(mix(skyColor, cloudColor, aerial));

      const horizonFade = smoothstep(0.0, 0.06, dir.y);
      const alpha = density.mul(u.cloudDensity).mul(horizonFade).mul(aerial.sqrt());
      return vec4(cloudColor, alpha);
    });
  }

  _createSkyNode({ clouds, sunDisc }) {
    const u = this.uniforms;
    return Fn(([dir]) => {
      const sky = this.atmosphere(dir).toVar();
      const cloud = clouds(dir, sky);

      if (sunDisc) {
        const cosTheta = dot(dir, u.sunDir);
        const disc = smoothstep(u.sunCosRadius, u.sunCosRadius.add(0.000012), cosTheta);
        const glow = pow(max(cosTheta, 0.0), 1800.0).mul(0.06);
        const sun = u.sunDiscColor.mul(disc.add(glow)).mul(cloud.w.oneMinus());
        sky.addAssign(sun);
      }

      return mix(sky, cloud.xyz, cloud.w);
    });
  }

  _createDome() {
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    material.name = 'SkyDome';

    material.vertexNode = Fn(() => {
      const p = modelViewProjection.toVar();
      // Kubah selalu di bidang jauh, apa pun skalanya.
      p.z.assign(p.w.mul(0.99999));
      return p;
    })();

    const dir = normalize(positionWorld.sub(cameraPosition));
    material.colorNode = vec4(this.radiance(dir), 1.0);

    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), material);
    mesh.name = 'Sky';
    mesh.scale.setScalar(1000);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1000;
    return mesh;
  }

  /** Pindah ke preset cahaya. `instant` = tanpa transisi. */
  applyLightPreset(preset, { instant = false } = {}) {
    const snapshot = {};
    for (const key of [...SCALAR_KEYS, ...ANGLE_KEYS]) snapshot[key] = preset[key];
    snapshot.overcastColor = new THREE.Color().fromArray(preset.overcastColor);
    this.target = snapshot;

    if (instant || !this.state) {
      this.state = { ...snapshot, overcastColor: snapshot.overcastColor.clone() };
      this._refresh(0);
    }
  }

  /** Atur posisi matahari langsung (derajat). */
  setSun(elevationDeg, azimuthDeg) {
    if (!this.target) return;
    this.target.sunElevation = elevationDeg;
    this.target.sunAzimuth = azimuthDeg;
  }

  update(dt, camera) {
    if (!this.state) return;

    const t = 1 - Math.exp(-dt * this.config.transitionSpeed);
    for (const key of SCALAR_KEYS) this.state[key] += (this.target[key] - this.state[key]) * t;
    for (const key of ANGLE_KEYS) this.state[key] = shortestAngleLerp(this.state[key], this.target[key], t);
    this.state.overcastColor.lerp(this.target.overcastColor, t);

    this._refresh(dt);
    this.mesh.position.copy(camera.position);
  }

  _refresh(dt) {
    const s = this.state;
    const u = this.uniforms;
    const c = this.config.clouds;

    sunDirectionFromAngles(s.sunElevation, s.sunAzimuth, this.sunDirection);
    computeAtmosphereCoefficients(this.sunDirection, { ...s, compression: this.config.horizonCompression }, this._coeff);

    u.sunDir.value.copy(this.sunDirection);
    u.betaR.value.copy(this._coeff.betaR);
    u.betaM.value.copy(this._coeff.betaM);
    u.sunE.value = this._coeff.sunE;
    u.mieG.value = this._coeff.mieG;
    u.overcast.value = s.overcast;
    u.overcastColor.value.copy(s.overcastColor);
    u.cloudCoverage.value = s.cloudCoverage;
    u.cloudDensity.value = s.cloudDensity;
    u.cloudDarkness.value = s.cloudDarkness;

    // Warna matahari = transmitansi atmosfer ke arah matahari.
    const fex = extinctionCPU(this.sunDirection, this._coeff, _v0);
    const visibility = THREE.MathUtils.smoothstep(this.sunDirection.y, -0.04, 0.06);
    const sunScale = s.sunIntensity * visibility * (1 - s.overcast * 0.7);
    this.sunColor.setRGB(fex.x * sunScale, fex.y * sunScale, fex.z * sunScale);
    u.sunColor.value.copy(this.sunColor);

    const discScale = this.config.sunDiscIntensity * visibility * (1 - s.overcast) ** 2;
    u.sunDiscColor.value.setRGB(fex.x * discScale, fex.y * discScale, fex.z * discScale);

    // Warna langit zenith & horizon (untuk cahaya ambient awan, kapal, dll).
    this._skyCPU(_up, this.skyZenith);
    this.skyHorizon.setRGB(0, 0, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      _v1.set(Math.sin(a), 0.06, Math.cos(a)).normalize();
      this._skyCPU(_v1, _c0);
      this.skyHorizon.r += _c0.r / 8;
      this.skyHorizon.g += _c0.g / 8;
      this.skyHorizon.b += _c0.b / 8;
    }
    u.skyZenith.value.copy(this.skyZenith);
    u.skyHorizon.value.copy(this.skyHorizon);

    // Angin menggeser awan. Offset dibungkus ke [0,1) karena tekstur berulang.
    const windRad = s.windDirection * DEG;
    const drift = s.windSpeed * c.speedMultiplier * dt * u.cloudScale.value;
    this._cloudOffset.x = (this._cloudOffset.x + Math.sin(windRad) * drift) % 1;
    this._cloudOffset.y = (this._cloudOffset.y - Math.cos(windRad) * drift) % 1;
    const drift2 = drift * c.detailDrift * 3.3;
    this._cloudOffset2.x = (this._cloudOffset2.x + Math.sin(windRad + 0.4) * drift2) % 1;
    this._cloudOffset2.y = (this._cloudOffset2.y - Math.cos(windRad + 0.4) * drift2) % 1;

    this.exposure = s.exposure;
  }

  _skyCPU(dir, outColor) {
    const s = this.state;
    const clear = atmosphereCPU(dir, this.sunDirection, this._coeff, _v2);
    const grey = THREE.MathUtils.lerp(0.82, 1.08, Math.sqrt(Math.max(dir.y, 0)));
    outColor.setRGB(
      THREE.MathUtils.lerp(clear.x, s.overcastColor.r * grey, s.overcast),
      THREE.MathUtils.lerp(clear.y, s.overcastColor.g * grey, s.overcast),
      THREE.MathUtils.lerp(clear.z, s.overcastColor.b * grey, s.overcast),
    );
    return outColor;
  }
}

const _up = new THREE.Vector3(0, 1, 0);
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _c0 = new THREE.Color();
