import * as THREE from 'three/webgpu';

/**
 * Lampu untuk objek (kapal): DirectionalLight dari matahari + HemisphereLight
 * dari langit. Warna & arah diambil dari modul Sky tiap frame, jadi preset
 * cahaya otomatis berlaku juga untuk kapal. Bayangan mengikuti target (kapal).
 */
export class SunLight {
  constructor(lightingConfig, { shadows = true, shadowMapSize = 2048 } = {}) {
    this.config = lightingConfig;

    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.name = 'Sun';
    this.sun.castShadow = shadows;
    if (shadows) {
      const cam = this.sun.shadow.camera;
      cam.left = -95;
      cam.right = 95;
      cam.top = 95;
      cam.bottom = -95;
      cam.near = 1;
      cam.far = 600;
      this.sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.06;
    }

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
    this.hemi.name = 'Sky';
    this._ground = new THREE.Color().fromArray(lightingConfig.groundColor);
    this._sky = new THREE.Color();
    this._tmp = new THREE.Color();

    this.group = new THREE.Group();
    this.group.add(this.sun, this.sun.target, this.hemi);
  }

  update(sky, focus) {
    const c = this.config;

    // Arah: dari titik fokus ke matahari. Intensitas & warna dari transmitansi atmosfer.
    this.sun.position.copy(focus).addScaledVector(sky.sunDirection, 300);
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();
    this.sun.color.copy(sky.sunColor);
    this.sun.intensity = c.sunIntensity;

    // Cahaya langit: campuran zenith & horizon, sedikit didesaturasi (awan menyebar
    // cahaya jadi lebih netral). Dari bawah: air gelap + pantulan langit dekat horizon
    // (sudut rendah → Fresnel tinggi), yang menerangi sisi lambung yang terkena bayangan.
    this._sky.copy(sky.skyZenith).lerp(sky.skyHorizon, 0.45);
    const lum = this._sky.r * 0.2126 + this._sky.g * 0.7152 + this._sky.b * 0.0722;
    this._sky.lerp(this._tmp.setRGB(lum, lum, lum), c.skyDesaturate);
    this.hemi.color.copy(this._sky);
    this.hemi.groundColor.copy(this._ground).add(this._tmp.copy(sky.skyHorizon).multiplyScalar(c.seaReflection));
    this.hemi.intensity = c.skyIntensity;
  }
}
