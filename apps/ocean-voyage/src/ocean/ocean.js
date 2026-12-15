import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { WaveSpectrum } from './waves.js';
import { WaveBaker } from './waveBaker.js';
import { createPolarGeometry } from './oceanMesh.js';
import { createOceanMaterial } from './oceanMaterial.js';
import { Wake } from './wake.js';

/**
 * Laut: spektrum Gerstner (CPU) → bake ke tekstur (GPU) → mesh polar + material.
 * Modul lain cukup memakai `update()`, `setShip()` dan `heightAt()` / `displacementAt()`.
 */
export class Ocean {
  constructor(renderer, backend, { oceanConfig, wakeConfig, sky, noiseTexture, debugView = null }) {
    this.config = oceanConfig;
    this.sky = sky;

    this.spectrum = new WaveSpectrum(oceanConfig);
    this.baker = new WaveBaker(renderer, this.spectrum, { useCompute: backend.id === 'webgpu' });

    // Tinggi RMS dasar (waveScale = 1) dari kaskade yang menggeser mesh.
    let sumSq = 0;
    for (const c of this.spectrum.cascades) {
      if (!c.displace) continue;
      for (const w of c.waves) sumSq += (w.amp * w.amp) / 2;
    }
    this.baseRmsHeight = Math.sqrt(sumSq);

    this.uniforms = {
      center: uniform(new THREE.Vector2()),
      deepColor: uniform(new THREE.Color()),
      scatterColor: uniform(new THREE.Color()),
      sssColor: uniform(new THREE.Color()),
      sssStrength: uniform(1),
      foamAlbedo: uniform(0.85),
      roughnessScale: uniform(1),
      fogDensity: uniform(0.0001),
      heightRef: uniform(1),
      foamThreshold: uniform(oceanConfig.foam.threshold),
      foamSoftness: uniform(oceanConfig.foam.softness),
      foamCoverage: uniform(oceanConfig.foam.coverage),
      sunSpecular: uniform(oceanConfig.shading.sunSpecular),
      reflectionStrength: uniform(oceanConfig.shading.reflectionStrength),
    };

    this.wake = wakeConfig ? new Wake(wakeConfig, noiseTexture) : null;

    const meshInfo = createPolarGeometry(oceanConfig.mesh);
    this.meshInfo = meshInfo;
    this.material = createOceanMaterial({
      spectrum: this.spectrum,
      sky,
      noiseTexture,
      meshInfo,
      oceanConfig,
      uniforms: this.uniforms,
      wake: this.wake,
      debugView,
    });

    this.mesh = new THREE.Mesh(meshInfo.geometry, this.material);
    this.mesh.name = 'Ocean';
    this.mesh.frustumCulled = false;
  }

  /**
   * @param {number} dt
   * @param {THREE.Camera} camera
   * @param {object} light  state preset cahaya (waveScale, choppiness, fogDensity)
   * @param {object} water  state preset air (warna, sss, dll)
   */
  update(dt, camera, light, water) {
    this.spectrum.update(dt, light);

    const u = this.uniforms;
    u.center.value.set(camera.position.x, camera.position.z);
    u.fogDensity.value = light.fogDensity;
    u.heightRef.value = Math.max(0.15, this.baseRmsHeight * light.waveScale * 1.6);

    u.deepColor.value.fromArray(water.deepColor);
    u.scatterColor.value.fromArray(water.scatterColor);
    u.sssColor.value.fromArray(water.sssColor);
    u.sssStrength.value = water.sssStrength;
    u.foamAlbedo.value = water.foamAlbedo;
    u.roughnessScale.value = water.roughnessScale;

    this.wake?.update(dt);
    this.baker.bake();
  }

  /** Kapal yang meninggalkan jejak (wake) di permukaan. */
  setShip(ship) {
    this.wake?.setShip(ship);
  }

  /** Tinggi permukaan air di posisi lokal (x, z), meter. */
  heightAt(x, z) {
    return this.spectrum.heightAt(x, z);
  }

  /** Pergeseran Gerstner (dx, dy, dz) untuk titik diam (x0, z0). */
  displacementAt(x0, z0, out) {
    return this.spectrum.displacementAt(x0, z0, out);
  }
}
