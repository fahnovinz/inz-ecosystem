import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  vec4,
  uniform,
  pass,
  renderOutput,
  luminance,
  clamp,
  length,
  max,
  mix,
  pow,
  smoothstep,
  hash,
  screenUV,
  screenSize,
  screenCoordinate,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { PresetBlender } from '../core/presetBlender.js';

/**
 * Post-processing berbasis RenderPipeline + TSL (jalan di WebGPU & WebGL2).
 *
 *   scene (HDR, linear) × exposure
 *     → bloom lembut (BloomNode bawaan three.js, setengah resolusi)
 *     → white balance, saturasi, kontras (ruang linear, sebelum tone mapping)
 *     → tone mapping ACES + konversi sRGB
 *     → lift/gamma/gain + split toning (ruang tampilan)
 *     → FXAA (opsional)
 *     → vignette tipis + grain film beranimasi
 *
 * Semua parameter grade berupa uniform, jadi preset bisa ditransisikan halus
 * tanpa kompilasi ulang shader.
 */
export class PostFX {
  constructor(renderer, scene, camera, { postConfig, gradePresets, initialGrade, grainAmount = 0 }) {
    this.renderer = renderer;
    this.config = postConfig;
    this.presets = gradePresets;
    this.enabled = postConfig.enabled;
    this.grainAmount = grainAmount;
    this._baseExposure = 1;

    this.grade = new PresetBlender({ speed: postConfig.transitionSpeed });
    this.grade.set(initialGrade, gradePresets[initialGrade], { instant: true });

    this.uniforms = {
      exposure: uniform(1),
      whiteBalance: uniform(new THREE.Vector3(1, 1, 1)),
      saturation: uniform(1),
      contrast: uniform(1),
      lift: uniform(new THREE.Vector3()),
      gamma: uniform(new THREE.Vector3(1, 1, 1)),
      gain: uniform(new THREE.Vector3(1, 1, 1)),
      shadowTint: uniform(new THREE.Vector3()),
      highlightTint: uniform(new THREE.Vector3()),
      splitAmount: uniform(0),
      vignette: uniform(0),
      grain: uniform(0),
      grainSize: uniform(1),
      grainSeed: uniform(0, 'uint'),
      bloomStrength: uniform(0),
      bloomRadius: uniform(0),
      bloomThreshold: uniform(1),
    };

    if (this.enabled) {
      this.pipeline = new THREE.RenderPipeline(renderer);
      // Tone mapping & ruang warna dikerjakan sendiri di dalam rantai node.
      this.pipeline.outputColorTransform = false;
      this.pipeline.outputNode = this._build(scene, camera);
    }
    this._applyGrade();
  }

  _build(scene, camera) {
    const u = this.uniforms;
    const cfg = this.config;

    const scenePass = pass(scene, camera);
    const hdr = scenePass.getTextureNode('output').rgb.mul(u.exposure);

    this.bloomNode = bloom(vec4(hdr, 1.0), u.bloomStrength, u.bloomRadius, u.bloomThreshold);
    let color = hdr.add(this.bloomNode.rgb);

    // --- Grade sebelum tone mapping (linear).
    color = color.mul(u.whiteBalance);
    color = mix(vec3(luminance(color)), color, u.saturation);
    // Kontras di sekitar abu-abu tengah 0.18 (setara kontras di ruang log).
    color = pow(max(color, vec3(1e-6)).div(0.18), vec3(u.contrast)).mul(0.18);

    // --- Tone mapping + sRGB.
    let display = renderOutput(vec4(color, 1.0), this.renderer.toneMapping, THREE.SRGBColorSpace).rgb;

    // --- Grade setelah tone mapping (ruang tampilan 0..1).
    display = display.mul(u.gain).add(u.lift.mul(display.oneMinus()));
    display = pow(max(display, vec3(0.0)), vec3(1.0).div(u.gamma));
    const l = luminance(display);
    const shadowW = l.oneMinus().mul(l.oneMinus());
    const highW = l.mul(l);
    display = display.add(u.shadowTint.mul(shadowW).add(u.highlightTint.mul(highW)).mul(u.splitAmount));
    display = clamp(display, 0.0, 1.0);

    let finalColor = vec4(display, 1.0);
    if (cfg.fxaa) finalColor = fxaa(finalColor);

    // --- Vignette tipis (jarak dikoreksi rasio layar: 0 di tengah, 1 di sudut).
    const aspect = screenSize.x.div(screenSize.y);
    const centered = screenUV.sub(0.5).mul(vec2(aspect, 1.0));
    const d = length(centered).div(length(vec2(aspect, 1.0)).mul(0.5));
    const vig = float(1.0).sub(u.vignette.mul(smoothstep(cfg.vignette.start, cfg.vignette.end, d)));

    // --- Grain film: dua hash (distribusi segitiga), paling terlihat di midtone.
    const cell = screenCoordinate.xy.div(u.grainSize).floor();
    const seed = cell.x.toUint().add(cell.y.toUint().mul(4099)).add(u.grainSeed);
    const n = hash(seed).add(hash(seed.add(0x9e3779b9))).sub(1.0);
    const rgb = finalColor.rgb.mul(vig);
    const lum = luminance(rgb);
    const weight = lum.mul(lum.oneMinus()).mul(3.0).add(0.25);
    const grained = rgb.add(n.mul(u.grain).mul(weight));

    return vec4(clamp(grained, 0.0, 1.0), 1.0);
  }

  setGrade(name, { instant = false } = {}) {
    if (!this.presets[name]) return;
    this.grade.set(name, this.presets[name], { instant });
  }

  get gradeName() {
    return this.grade.name;
  }

  /** 0..1 dari slider panel. */
  setGrain(amount) {
    this.grainAmount = THREE.MathUtils.clamp(amount, 0, 1);
  }

  _applyGrade() {
    const g = this.grade.state;
    const u = this.uniforms;

    u.bloomStrength.value = g.bloomStrength;
    u.bloomRadius.value = g.bloomRadius;
    u.bloomThreshold.value = g.bloomThreshold;
    if (this.bloomNode) this.bloomNode.smoothWidth.value = g.bloomSoftness;

    // White balance sederhana: suhu menggeser merah↔biru, tint menggeser hijau↔magenta.
    // Dinormalisasi supaya luminans tidak berubah.
    const wb = u.whiteBalance.value.set(1 + 0.12 * g.temperature, 1 - 0.08 * g.tint, 1 - 0.12 * g.temperature);
    const wbLum = 0.2126 * wb.x + 0.7152 * wb.y + 0.0722 * wb.z;
    wb.divideScalar(wbLum);

    u.saturation.value = g.saturation;
    u.contrast.value = g.contrast;
    u.lift.value.fromArray(g.lift);
    u.gamma.value.fromArray(g.gamma);
    u.gain.value.fromArray(g.gain);
    u.shadowTint.value.fromArray(g.shadowTint);
    u.highlightTint.value.fromArray(g.highlightTint);
    u.splitAmount.value = g.splitAmount;
    u.vignette.value = g.vignette;
    u.exposure.value = this._baseExposure * Math.pow(2, g.exposureBias);
  }

  /**
   * @param {number} dt
   * @param {number} exposure exposure dari preset cahaya
   */
  update(dt, exposure) {
    this._baseExposure = exposure;
    this.grade.update(dt);
    this._applyGrade();

    const u = this.uniforms;
    u.grain.value = this.grainAmount * this.config.grain.intensity;
    u.grainSize.value = Math.max(1, this.config.grain.size * this.renderer.getPixelRatio());
    u.grainSeed.value = (Math.random() * 0xffffff) | 0;

    // Tanpa post-processing: tone mapping bawaan renderer dengan exposure yang sama.
    if (!this.enabled) this.renderer.toneMappingExposure = u.exposure.value;
    else this.renderer.toneMappingExposure = 1;
  }

  render(scene, camera) {
    if (this.enabled) this.pipeline.render();
    else this.renderer.render(scene, camera);
  }
}
