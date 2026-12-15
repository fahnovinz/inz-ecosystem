import * as THREE from 'three/webgpu';
import { createDestroyerModel } from './destroyerModel.js';

// Memuat model kapal dari public/models (glTF/GLB). Kalau file tidak ada atau
// gagal dimuat, kapal perusak prosedural dipakai sebagai gantinya.

async function modelExists(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    const type = res.headers.get('content-type') ?? '';
    // Server dev/SPA kadang mengembalikan index.html untuk file yang tidak ada.
    return res.ok && !type.includes('text/html');
  } catch {
    return false;
  }
}

function prepareGltf(scene, modelConfig) {
  const inner = scene;
  inner.rotation.y = THREE.MathUtils.degToRad(modelConfig.rotationY ?? 0);
  inner.scale.setScalar(modelConfig.scale ?? 1);

  const root = new THREE.Group();
  root.name = 'ShipModel';
  root.add(inner);
  root.updateMatrixWorld(true);

  let box = new THREE.Box3().setFromObject(inner);
  let size = box.getSize(new THREE.Vector3());
  if (modelConfig.fitLength) {
    inner.scale.multiplyScalar(modelConfig.fitLength / size.z);
    root.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(inner);
    size = box.getSize(new THREE.Vector3());
  }

  // Pusatkan secara horizontal; tinggi y = 0 model dianggap garis air.
  const center = box.getCenter(new THREE.Vector3());
  inner.position.x -= center.x;
  inner.position.z -= center.z;
  inner.position.y += modelConfig.waterlineOffset ?? 0;

  inner.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  return {
    object: root,
    length: size.z,
    beam: size.x,
    draft: Math.max(0.5, -(box.min.y + (modelConfig.waterlineOffset ?? 0))),
    procedural: false,
  };
}

export async function loadShipModel(shipConfig, noiseTexture) {
  const modelConfig = shipConfig.model ?? {};
  if (modelConfig.url && (await modelExists(modelConfig.url))) {
    try {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const gltf = await new GLTFLoader().loadAsync(modelConfig.url);
      const model = prepareGltf(gltf.scene, modelConfig);
      console.info(`[ship] model dimuat: ${modelConfig.url} (${model.length.toFixed(1)} m)`);
      return model;
    } catch (err) {
      console.warn('[ship] gagal memuat model, memakai kapal prosedural.', err);
    }
  }
  console.info(`[ship] ${modelConfig.url ?? 'model'} tidak ada → memakai kapal perusak prosedural (404 untuk file itu normal).`);
  return createDestroyerModel(shipConfig, noiseTexture);
}
