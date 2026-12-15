import * as THREE from 'three/webgpu';

const TONE_MAPPINGS = {
  aces: THREE.ACESFilmicToneMapping,
  agx: THREE.AgXToneMapping,
  neutral: THREE.NeutralToneMapping,
};

/**
 * Cek apakah browser benar-benar bisa memberi adapter WebGPU.
 * `navigator.gpu` saja tidak cukup: beberapa browser punya objeknya tapi
 * requestAdapter() mengembalikan null (driver di-blocklist, dsb).
 */
async function probeWebGPU() {
  if (typeof navigator === 'undefined' || !navigator.gpu) {
    return { ok: false, reason: 'navigator.gpu tidak ada' };
  }
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return { ok: false, reason: 'requestAdapter() mengembalikan null' };
    return { ok: true, reason: '', adapterInfo: adapter.info ?? null };
  } catch (err) {
    return { ok: false, reason: `requestAdapter() gagal: ${err?.message ?? err}` };
  }
}

/**
 * Membuat WebGPURenderer. Kalau WebGPU tidak tersedia (atau dipaksa lewat
 * ?webgl di URL), renderer memakai backend WebGL2 dengan kode TSL yang sama.
 */
export async function createRenderer(container, options) {
  const { forceWebGL = false, rendererConfig } = options;

  const probe = forceWebGL ? { ok: false, reason: 'dipaksa lewat ?webgl' } : await probeWebGPU();

  const renderer = new THREE.WebGPURenderer({
    antialias: false,
    forceWebGL: !probe.ok,
    powerPreference: 'high-performance',
  });

  await renderer.init();

  const isWebGPU = renderer.backend.isWebGPUBackend === true;
  const backend = {
    id: isWebGPU ? 'webgpu' : 'webgl2',
    label: isWebGPU ? 'WebGPU' : 'WebGL2',
    fallbackReason: isWebGPU ? '' : probe.reason || 'WebGPU tidak tersedia',
    adapterInfo: probe.adapterInfo ?? null,
  };

  renderer.toneMapping = TONE_MAPPINGS[rendererConfig.toneMapping] ?? THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  container.appendChild(renderer.domElement);

  const viewport = {
    width: 1,
    height: 1,
    pixelRatio: 1,
    renderScale: rendererConfig.renderScale,
  };

  const listeners = new Set();

  function applySize() {
    viewport.width = Math.max(1, container.clientWidth);
    viewport.height = Math.max(1, container.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, rendererConfig.maxPixelRatio);
    viewport.pixelRatio = dpr * viewport.renderScale;
    renderer.setPixelRatio(viewport.pixelRatio);
    renderer.setSize(viewport.width, viewport.height, false);
    for (const fn of listeners) fn(viewport);
  }

  window.addEventListener('resize', applySize);
  applySize();

  return {
    renderer,
    backend,
    viewport,
    onResize(fn) {
      listeners.add(fn);
      fn(viewport);
    },
    /** Ubah skala resolusi render (dipakai render scale dinamis di Fase 5). */
    setRenderScale(scale) {
      viewport.renderScale = scale;
      applySize();
    },
  };
}
