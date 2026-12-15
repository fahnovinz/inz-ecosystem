import * as THREE from 'three/webgpu';
import { Fn, Loop, float, vec2, vec4, uvec2, sin, cos, max, instanceIndex, textureStore, uv } from 'three/tsl';

// Bake kaskade Gerstner ke tekstur setiap frame.
//
//   tekstur A : (dx, dy, dz, kompresi)   kompresi ≈ 1 - Jacobian, dipakai untuk buih
//   tekstur B : (∂y/∂x, ∂y/∂z, ∂x/∂x, ∂z/∂z)   turunan untuk normal per-piksel
//
// WebGPU : compute shader menulis ke StorageTexture, lalu mipmap dibuat ulang.
// WebGL2 : backend WebGL di three.js tidak mendukung textureStore, jadi rumus
//          yang sama dijalankan sebagai pass fragment ke RenderTarget.

// Buih "tertinggal" di belakang puncak: kompresi juga dihitung pada waktu lampau.
const FOAM_LAG_1 = 0.45;
const FOAM_LAG_2 = 1.1;

/**
 * Evaluasi satu kaskade di posisi `p` (meter, dalam ubin). Harus dipanggil di
 * dalam Fn. Mengembalikan { a, b } (vec4) sesuai format tekstur di atas.
 */
function evalCascade(cascade, p) {
  const dx = float(0).toVar();
  const dy = float(0).toVar();
  const dz = float(0).toVar();
  const sx = float(0).toVar();
  const sz = float(0).toVar();
  const jxx = float(0).toVar();
  const jzz = float(0).toVar();
  const c0 = float(0).toVar();
  const c1 = float(0).toVar();
  const c2 = float(0).toVar();

  Loop(cascade.count, ({ i }) => {
    const wa = cascade.uWaveA.element(i); // kx, kz, A, Q*A
    const wb = cascade.uWaveB.element(i); // fase, omega, dirX, dirZ
    const theta = wa.x.mul(p.x).add(wa.y.mul(p.y)).add(wb.x).toVar();
    const s = sin(theta).toVar();
    const c = cos(theta).toVar();

    dy.addAssign(wa.z.mul(s));
    const qc = wa.w.mul(c);
    dx.addAssign(qc.mul(wb.z));
    dz.addAssign(qc.mul(wb.w));

    const ac = wa.z.mul(c);
    sx.addAssign(ac.mul(wa.x));
    sz.addAssign(ac.mul(wa.y));

    const qs = wa.w.mul(s);
    jxx.subAssign(qs.mul(wb.z).mul(wa.x));
    jzz.subAssign(qs.mul(wb.w).mul(wa.y));

    // Σ Q·A·k·sin θ  (karena dirX·kx + dirZ·kz = k)
    const qk = wa.w.mul(wb.z.mul(wa.x).add(wb.w.mul(wa.y)));
    c0.addAssign(qk.mul(s));
    c1.addAssign(qk.mul(sin(theta.add(wb.y.mul(FOAM_LAG_1)))));
    c2.addAssign(qk.mul(sin(theta.add(wb.y.mul(FOAM_LAG_2)))));
  });

  const compression = max(c0, max(c1.mul(0.8), c2.mul(0.55)));
  return {
    a: vec4(dx, dy, dz, compression),
    b: vec4(sx, sz, jxx, jzz),
  };
}

function configureTexture(tex, name) {
  tex.name = name;
  tex.type = THREE.HalfFloatType;
  tex.format = THREE.RGBAFormat;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

export class WaveBaker {
  constructor(renderer, spectrum, { useCompute }) {
    this.renderer = renderer;
    this.spectrum = spectrum;
    this.useCompute = useCompute;
    this._computeNodes = [];
    this._passes = [];

    for (const cascade of spectrum.cascades) {
      if (useCompute) this._setupCompute(cascade);
      else this._setupFragment(cascade);
    }
  }

  _setupCompute(cascade) {
    const N = cascade.size;
    const texel = cascade.tileSize / N;
    const texA = configureTexture(new THREE.StorageTexture(N, N), `waves-${cascade.name}-A`);
    const texB = configureTexture(new THREE.StorageTexture(N, N), `waves-${cascade.name}-B`);

    const node = Fn(() => {
      const ix = instanceIndex.mod(N);
      const iy = instanceIndex.div(N);
      const p = vec2(float(ix).add(0.5), float(iy).add(0.5)).mul(texel);
      const { a, b } = evalCascade(cascade, p);
      textureStore(texA, uvec2(ix, iy), a);
      textureStore(texB, uvec2(ix, iy), b);
    })().compute(N * N, [64]);
    node.name = `bake-${cascade.name}`;

    cascade.texA = texA;
    cascade.texB = texB;
    this._computeNodes.push(node);
  }

  _setupFragment(cascade) {
    const N = cascade.size;
    const options = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      anisotropy: 4,
    };

    const makePass = (part, name) => {
      const target = new THREE.RenderTarget(N, N, options);
      configureTexture(target.texture, name);
      const material = new THREE.NodeMaterial();
      material.name = name;
      material.depthTest = false;
      material.depthWrite = false;
      material.fragmentNode = Fn(() => {
        const p = uv().mul(cascade.tileSize);
        return evalCascade(cascade, p)[part];
      })();
      const quad = new THREE.QuadMesh(material);
      this._passes.push({ target, quad });
      return target.texture;
    };

    cascade.texA = makePass('a', `waves-${cascade.name}-A`);
    cascade.texB = makePass('b', `waves-${cascade.name}-B`);
  }

  bake() {
    const renderer = this.renderer;
    if (this.useCompute) {
      renderer.compute(this._computeNodes);
      for (const cascade of this.spectrum.cascades) {
        renderer.backend.generateMipmaps(cascade.texA);
        renderer.backend.generateMipmaps(cascade.texB);
      }
      return;
    }

    const previous = renderer.getRenderTarget();
    for (const { target, quad } of this._passes) {
      renderer.setRenderTarget(target);
      quad.render(renderer);
    }
    renderer.setRenderTarget(previous);
  }
}
