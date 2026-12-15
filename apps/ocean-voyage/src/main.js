import * as THREE from 'three/webgpu';
import { fog, float, exp, length, max, normalize, positionWorld, cameraPosition } from 'three/tsl';
import { config } from './config.js';
import { createRenderer } from './core/renderer.js';
import { createNoiseTexture } from './core/noiseTexture.js';
import { PresetBlender } from './core/presetBlender.js';
import { Sky } from './sky/sky.js';
import { Ocean } from './ocean/ocean.js';
import { SunLight } from './sky/sunLight.js';
import { loadShipModel } from './ship/shipLoader.js';
import { Ship } from './ship/ship.js';
import { CameraRig } from './camera/cameraRig.js';
import { PostFX } from './postfx/postfx.js';
import { Hud } from './ui/hud.js';
import { ControlPanel } from './ui/panel.js';

function showBootError(message) {
  const el = document.getElementById('boot-error');
  el.textContent = message;
  el.hidden = false;
}

function pickPreset(presets, name, fallback) {
  return presets[name] ? name : fallback;
}

/** Pelampung debug (?buoys): bola di tinggi air hasil CPU. Harus duduk pas di permukaan. */
function createDebugBuoys(scene, ocean) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicNodeMaterial({ color: 0xff3b1f });
  const geometry = new THREE.SphereGeometry(0.35, 16, 8);
  const spots = [];
  for (let i = 0; i < 9; i++) {
    const x = (i % 3) * 7 - 7;
    const z = -Math.floor(i / 3) * 9 - 2;
    const mesh = new THREE.Mesh(geometry, material);
    group.add(mesh);
    spots.push({ mesh, x, z });
  }
  scene.add(group);
  return () => {
    for (const s of spots) s.mesh.position.set(s.x, ocean.heightAt(s.x, s.z), s.z);
  };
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
  const fov = THREE.MathUtils.clamp(Number(params.get('fov')) || cam.fov, cam.fovRange[0], cam.fovRange[1]);
  const camera = new THREE.PerspectiveCamera(fov, 1, cam.near, cam.far);

  onResize(({ width, height }) => {
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  });

  // Preset: cahaya (langit + kondisi laut) dan warna air, keduanya ditransisikan halus.
  const light = new PresetBlender({ speed: config.sky.transitionSpeed, angleKeys: ['sunAzimuth', 'windDirection'] });
  const water = new PresetBlender({ speed: config.sky.transitionSpeed });
  const lightName = pickPreset(config.lightPresets, params.get('light'), config.initial.light);
  const waterName = pickPreset(config.waterPresets, params.get('water'), config.initial.water);
  light.set(lightName, config.lightPresets[lightName], { instant: true });
  water.set(waterName, config.waterPresets[waterName], { instant: true });

  const noiseTexture = createNoiseTexture();
  const sky = new Sky(config.sky, noiseTexture);
  scene.add(sky.mesh);

  const ocean = new Ocean(renderer, backend, { oceanConfig: config.ocean, wakeConfig: config.wake, sky, noiseTexture, debugView: params.get('debug') });
  scene.add(ocean.mesh);
  console.info(`[ocean] mesh: ${ocean.meshInfo.vertexCount} vertex, ${ocean.meshInfo.ringCount} cincin`);

  const updateBuoys = params.has('buoys') ? createDebugBuoys(scene, ocean) : null;
  // ?t=12.5 membekukan waktu simulasi (untuk screenshot/perbandingan backend).
  const frozenTime = params.has('t') ? Number(params.get('t')) || 0 : null;
  if (frozenTime !== null) {
    ocean.spectrum.time = frozenTime;
    ocean.spectrum.update(0, light.state);
  }

  // Kabut untuk objek biasa (kapal) — rumus & warna sama dengan kabut laut.
  {
    const viewVec = positionWorld.sub(cameraPosition);
    const heightFactor = exp(max(cameraPosition.y, 0.0).mul(-config.ocean.shading.fogHeightFalloff));
    const amount = float(1).sub(exp(length(viewVec).mul(ocean.uniforms.fogDensity).mul(heightFactor).negate()));
    scene.fogNode = fog(sky.fogColor(normalize(viewVec)), amount);
  }

  // Kapal + cahaya matahari untuk kapal.
  const shipModel = await loadShipModel(config.ship, noiseTexture);
  const ship = new Ship({ shipConfig: config.ship, model: shipModel, ocean });
  scene.add(ship.root);
  ocean.setShip(ship);

  if (config.ship.shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }
  const sunLight = new SunLight(config.lighting, config.ship);
  scene.add(sunLight.group);

  // Kamera: chase (default) atau orbit, ?shot=orbit untuk mulai dari orbit.
  const shot = params.get('shot') === 'orbit' || params.get('shot') === 'chase' ? params.get('shot') : config.initial.shot;
  const rig = new CameraRig(camera, renderer.domElement, { cameraConfig: cam, ship, ocean, mode: shot });
  rig.setFov(fov);

  // Post-processing (?nopost untuk mematikan, mis. saat membandingkan performa).
  const gradeName = pickPreset(config.gradePresets, params.get('grade'), config.initial.grade);
  const grainParam = params.has('grain') ? Number(params.get('grain')) : config.initial.grain;
  const postfx = new PostFX(renderer, scene, camera, {
    postConfig: { ...config.postfx, enabled: config.postfx.enabled && !params.has('nopost') },
    gradePresets: config.gradePresets,
    initialGrade: gradeName,
    grainAmount: Number.isFinite(grainParam) ? grainParam : config.initial.grain,
  });

  // Panel kontrol bawah (H untuk sembunyi/tampil, ?panel=0 untuk mulai tersembunyi).
  const panel = new ControlPanel({
    state: {
      grade: gradeName,
      light: lightName,
      water: waterName,
      shot: rig.mode,
      fov,
      grain: postfx.grainAmount,
    },
    presets: { grade: config.gradePresets, light: config.lightPresets, water: config.waterPresets },
    fovRange: cam.fovRange,
    visible: params.get('panel') !== '0' && config.ui.panelVisible,
    onChange: {
      grade: (name) => postfx.setGrade(name),
      light: (name) => light.set(name, config.lightPresets[name]),
      water: (name) => water.set(name, config.waterPresets[name]),
      shot: (mode) => rig.setMode(mode),
      fov: (v) => rig.setFov(v),
      grain: (v) => postfx.setGrain(v),
    },
  });

  // C: ganti shot orbit/chase dari keyboard.
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
    if (e.key === 'c' || e.key === 'C') {
      rig.toggleMode();
      panel.set('shot', rig.mode);
    }
  });

  // Floating origin: kalau kapal sudah jauh dari titik 0, seluruh dunia digeser balik.
  // Kuantum 900 m membuat tekstur noise (buih) tetap menyambung tanpa lompatan.
  const REBASE_LIMIT = 3600;
  const REBASE_QUANTUM = 900;
  function rebaseIfNeeded() {
    const p = ship.position;
    if (Math.abs(p.x) < REBASE_LIMIT && Math.abs(p.z) < REBASE_LIMIT) return;
    const dx = Math.round(p.x / REBASE_QUANTUM) * REBASE_QUANTUM;
    const dz = Math.round(p.z / REBASE_QUANTUM) * REBASE_QUANTUM;
    ship.rebase(dx, dz);
    rig.rebase(dx, dz);
    ocean.spectrum.origin.x += dx;
    ocean.spectrum.origin.y += dz;
  }

  const timer = new THREE.Timer();
  timer.connect(document);

  // Hook kecil untuk debugging dari konsol.
  window.__ocean = { renderer, scene, camera, rig, controls: rig.controls, postfx, panel, sky, ocean, ship, sunLight, light, water, config, backend };

  renderer.setAnimationLoop((timestamp) => {
    timer.update(timestamp);
    const dt = Math.min(timer.getDelta(), 0.1);

    light.update(dt);
    water.update(dt);

    // Waktu beku (?t): laut & kapal diam di pose waktu tersebut.
    const simDt = frozenTime !== null ? 0 : dt;
    ship.update(simDt);
    rebaseIfNeeded();

    rig.update(dt);

    sky.update(dt, camera, light.state);
    ocean.update(simDt, camera, light.state, water.state);
    sunLight.update(sky, ship.position);
    updateBuoys?.();
    postfx.update(dt, light.state.exposure);

    postfx.render(scene, camera);
    hud.tick(dt);
  });
}

main().catch((err) => {
  console.error(err);
  showBootError(`Gagal memulai renderer.\n${err?.message ?? err}`);
});
