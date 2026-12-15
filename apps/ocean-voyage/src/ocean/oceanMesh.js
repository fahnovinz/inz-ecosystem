import * as THREE from 'three/webgpu';

/**
 * Mesh laut polar yang dipusatkan di kamera.
 *
 * Jarak antar cincin tumbuh geometris (r *= q), jadi kerapatan vertex kira-kira
 * sebanding dengan 1/jarak — mirip kerapatan piksel di layar. Dengan 320 segmen
 * dan radius 32 km cukup ~90 ribu vertex, dan tidak perlu sambungan antar-LOD
 * (tidak ada retakan seperti pada clipmap).
 */
export function createPolarGeometry({ segments, innerRadius, outerRadius, radialStretch }) {
  const angularStep = (Math.PI * 2) / segments;
  const growth = 1 + angularStep * radialStretch;

  const radii = [];
  for (let r = innerRadius; r < outerRadius; r *= growth) radii.push(r);
  radii.push(outerRadius);

  const ringCount = radii.length;
  const vertexCount = 1 + ringCount * segments;
  const positions = new Float32Array(vertexCount * 3);

  // Vertex 0 = pusat.
  let v = 3;
  for (let j = 0; j < ringCount; j++) {
    const r = radii[j];
    for (let s = 0; s < segments; s++) {
      const a = s * angularStep;
      positions[v++] = Math.cos(a) * r;
      positions[v++] = 0;
      positions[v++] = Math.sin(a) * r;
    }
  }

  const indices = [];
  const ring = (j, s) => 1 + j * segments + (s % segments);

  // Kipas pusat. Urutan dibalik supaya menghadap +Y (CCW dilihat dari atas).
  for (let s = 0; s < segments; s++) indices.push(0, ring(0, s + 1), ring(0, s));

  for (let j = 0; j < ringCount - 1; j++) {
    for (let s = 0; s < segments; s++) {
      const a = ring(j, s);
      const b = ring(j, s + 1);
      const c = ring(j + 1, s);
      const d = ring(j + 1, s + 1);
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(vertexCount > 65535 ? new THREE.Uint32BufferAttribute(indices, 1) : new THREE.Uint16BufferAttribute(indices, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), outerRadius);

  return { geometry, angularStep, radialStep: angularStep * radialStretch, vertexCount, ringCount };
}
