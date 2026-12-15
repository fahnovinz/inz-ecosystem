import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { config } from './config.js';
import { createRenderer } from './core/renderer.js';
import { createNoiseTexture } from './core/noiseTexture.js';
import { Sky } from './sky/sky.js';
import { Hud } from './ui/hud.js';

function showBootError(message) {
  const el = document.getElementById('boot-error');
  el.textContent = message;
  el.hidden = false;
}

async function main() {
  const params = new URLSearchParams(location.search);
  const container = document.getElementById('app');

  const hud = new Hud(config.hud);
  const { renderer, backend, onResize } = await createRenderer(container, {
    forceWebGL: params.has('webgl'),
    rendererConfig: config.renderer,
  });
  hud.setBackend(backend);
  console.info(`[ocean] backend: ${backend.label}${backend.fallbackReason ? ` (fallback: ${backend.fallbackReason})` : ''}`);

  const scene = new THREE.Scene();

  const cam = config.camera;
  const camera = new THREE.PerspectiveCamera(cam.fov, 1, cam.near, cam.far);
  camera.position.fromArray(cam.position);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.fromArray(cam.target);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.update();

  onResize(({ width, height }) => {
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  });

  const noiseTexture = createNoiseTexture();
  const sky = new Sky(config.sky, noiseTexture);
  scene.add(sky.mesh);

  const lightName = params.get('light') ?? config.initial.light;
  sky.applyLightPreset(config.lightPresets[lightName] ?? config.lightPresets[config.initial.light], { instant: true });

  const timer = new THREE.Timer();
  timer.connect(document);

  // Hook kecil untuk debugging/screenshot dari konsol.
  window.__ocean = { renderer, scene, camera, controls, sky, config, backend };

  renderer.setAnimationLoop((timestamp) => {
    timer.update(timestamp);
    const dt = Math.min(timer.getDelta(), 0.1);

    controls.update();
    sky.update(dt, camera);
    renderer.toneMappingExposure = sky.exposure;

    renderer.render(scene, camera);
    hud.tick(dt);
  });
}

main().catch((err) => {
  console.error(err);
  showBootError(`Gagal memulai renderer.\n${err?.message ?? err}`);
});
