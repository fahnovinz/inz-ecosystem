import * as THREE from 'three/webgpu';
import {
  Fn,
  float,
  vec2,
  vec3,
  vec4,
  abs,
  clamp,
  dot,
  exp,
  length,
  log2,
  max,
  min,
  mix,
  normalize,
  pow,
  reflect,
  smoothstep,
  texture,
  varying,
  positionLocal,
  cameraPosition,
} from 'three/tsl';

/**
 * Material laut (TSL).
 *
 * Vertex : geser mesh polar dengan kaskade yang `displace`. Level mip dipilih
 *          dari jarak antar vertex supaya gelombang yang lebih pendek dari
 *          resolusi mesh tersaring (tidak berkedip saat kamera bergerak).
 * Fragment: normal per-piksel dari turunan semua kaskade (+ gelombang Kelvin), pantulan langit
 *          (fungsi TSL yang sama dengan kubah langit), Fresnel, specular GGX
 *          matahari, warna badan air + subsurface di puncak ombak, buih (ombak + wake), kabut.
 */
export function createOceanMaterial({ spectrum, sky, noiseTexture, meshInfo, oceanConfig, uniforms: u, wake = null, debugView = null }) {
  const material = new THREE.MeshBasicNodeMaterial();
  material.name = 'Ocean';
  material.fog = false;

  const meshCfg = oceanConfig.mesh;
  const shading = oceanConfig.shading;
  const cascades = spectrum.cascades;

  // ---------------------------------------------------------------- vertex
  const local = positionLocal.xz;
  const restXZ = local.add(u.center);
  const radius = length(local);
  // Jarak antar vertex terbesar (arah radial) di posisi ini.
  const spacing = max(radius.mul(meshInfo.radialStep), meshCfg.innerRadius);

  const displaced = Fn(() => {
    const disp = vec3(0).toVar();
    for (const c of cascades) {
      if (!c.displace) continue;
      const cuv = restXZ.mul(1 / c.tileSize).add(c.uvOffset);
      const lod = max(log2(spacing.mul(1.5 / c.texelSize)), 0.0);
      disp.addAssign(texture(c.texA, cuv).level(lod).xyz);
    }
    const fade = smoothstep(meshCfg.displacementFadeEnd, meshCfg.displacementFadeStart, radius);
    return disp.mul(fade);
  })();

  const worldPos = vec3(restXZ.x.add(displaced.x), displaced.y, restXZ.y.add(displaced.z));
  material.positionNode = worldPos;

  const vWorld = varying(worldPos, 'vOceanWorld');
  const vRest = varying(restXZ, 'vOceanRest');
  const vHeight = varying(displaced.y, 'vOceanHeight');

  // -------------------------------------------------------------- fragment
  material.colorNode = Fn(() => {
    const toCamera = cameraPosition.sub(vWorld);
    const dist = length(toCamera);
    const V = toCamera.div(dist);
    const viewDir = V.negate();

    // Jejak kapal (buih, aerasi, slick, gradien gelombang Kelvin).
    const wk = wake ? wake.evaluate(vWorld.xz, dist) : null;

    // Normal dari jumlah turunan semua kaskade.
    const slope = vec4(0).toVar();
    const compression = float(0).toVar();
    for (let ci = 0; ci < cascades.length; ci++) {
      const c = cascades[ci];
      const cuv = vRest.mul(1 / c.tileSize).add(c.uvOffset);
      const detail = c.detail;
      // Kaskade detail dipudarkan dengan jarak: rata-ratanya nol di mip tinggi,
      // dan pudar lebih awal mencegah pola ubin terlihat di jarak menengah.
      let w = detail ? smoothstep(detail.fadeEnd, detail.fadeStart, dist) : float(1);
      // Di jalur wake riak kecil teredam (slick): air tampak lebih halus.
      if (detail && wk) w = w.mul(wk.slick.mul(-0.75).add(1.0));
      let s = texture(c.texB, cuv);
      if (detail) {
        // Sampel kedua dengan koordinat diputar & diskalakan memecah pengulangan ubin.
        // Turunan dikembalikan ke ruang dunia: ∇h = s·Rᵀ·∇h'.
        const ca = Math.cos(detail.angle);
        const sa = Math.sin(detail.angle);
        const sc = detail.scale;
        const rp = vec2(vRest.x.mul(ca).sub(vRest.y.mul(sa)), vRest.x.mul(sa).add(vRest.y.mul(ca))).mul(sc / c.tileSize);
        const s2 = texture(c.texB, rp.add(c.uvOffset.yx));
        const gx = s2.x.mul(ca).add(s2.y.mul(sa)).mul(sc);
        const gz = s2.x.mul(-sa).add(s2.y.mul(ca)).mul(sc);
        const jAvg = s2.z.add(s2.w).mul(0.5 * sc);
        s = s.add(vec4(gx, gz, jAvg, jAvg)).mul(0.62);
      }
      slope.addAssign(s.mul(w));
      // Whitecap terutama dari ombak besar; kaskade chop hanya menambah sedikit.
      if (ci < 3) compression.addAssign(texture(c.texA, cuv).w.mul(w).mul(ci < 2 ? 1.0 : 0.45));
    }
    if (wk) slope.assign(slope.add(vec4(wk.gradient, 0.0, 0.0)));
    const N = normalize(
      vec3(slope.x.negate().div(max(slope.z.add(1.0), 0.25)), 1.0, slope.y.negate().div(max(slope.w.add(1.0), 0.25))),
    ).toVar();

    const L = sky.uniforms.sunDir;
    const sunColor = sky.uniforms.sunColor;
    const ambient = mix(sky.uniforms.skyHorizon, sky.uniforms.skyZenith, 0.5);

    const NdotV = clamp(dot(N, V), 0.001, 1.0);
    const NdotL = clamp(dot(N, L), 0.0, 1.0);

    // --- Pantulan langit + Fresnel (Schlick, F0 air = 0.02).
    const R = reflect(viewDir, N).toVar();
    R.y.assign(abs(R.y));
    const skyReflection = sky.reflectionRadiance(normalize(R));
    // Permukaan jauh punya kemiringan sub-piksel: banyak faset menghadap kamera,
    // jadi Fresnel rata-ratanya lebih rendah dari permukaan datar. Ini yang membuat
    // laut di horizon tampak lebih gelap dari langit (garis horizon terlihat).
    const slopeSigma = mix(shading.fresnelSigmaNear, shading.fresnelSigmaFar, clamp(dist.div(shading.roughnessDistance), 0, 1));
    const NdotVf = max(NdotV, slopeSigma);
    const fresnel = float(0.02).add(float(0.98).mul(pow(float(1.0).sub(NdotVf), 5.0))).mul(u.reflectionStrength);

    // --- Specular matahari (GGX).
    const rough = mix(shading.roughnessNear, shading.roughnessFar, clamp(dist.div(shading.roughnessDistance), 0, 1)).mul(u.roughnessScale);
    const a2 = rough.mul(rough);
    const H = normalize(L.add(V));
    const NdotH = clamp(dot(N, H), 0.0, 1.0);
    const VdotH = clamp(dot(V, H), 0.0, 1.0);
    const dTerm = NdotH.mul(NdotH).mul(a2.sub(1.0)).add(1.0);
    const D = a2.div(dTerm.mul(dTerm).mul(Math.PI));
    const k = rough.mul(0.5);
    const G = NdotL.div(NdotL.mul(k.oneMinus()).add(k)).mul(NdotV.div(NdotV.mul(k.oneMinus()).add(k)));
    const Fs = float(0.02).add(float(0.98).mul(pow(VdotH.oneMinus(), 5.0)));
    const specular = sunColor.mul(min(D.mul(G).mul(Fs).div(NdotV.mul(4.0)), 80.0)).mul(u.sunSpecular);

    // --- Badan air: hamburan dalam + subsurface di puncak ombak yang membelakangi matahari.
    const irradiance = ambient.add(sunColor.mul(NdotL.mul(0.55).add(0.25)));
    const crest = clamp(vHeight.div(u.heightRef).mul(0.5).add(0.5), 0.0, 1.0);
    const crest2 = crest.mul(crest);
    const body = u.deepColor.mul(irradiance).add(u.scatterColor.mul(irradiance).mul(crest2).mul(0.8)).toVar();

    const lightH = normalize(vec2(L.x, L.z).add(vec2(1e-4, 0.0)));
    const viewH = normalize(vec2(viewDir.x, viewDir.z).add(vec2(1e-4, 0.0)));
    const backLit = pow(clamp(dot(viewH, lightH), 0.0, 1.0), 2.0).mul(smoothstep(-0.02, 0.1, L.y)).mul(smoothstep(1.0, 0.35, L.y));
    // Puncak yang dilihat dari sudut landai lebih tipis → cahaya tembus lebih banyak.
    const thin = mix(0.45, 1.25, NdotV.oneMinus());
    const sss = u.sssColor.mul(sunColor.mul(backLit).mul(2.5).add(ambient.mul(0.35))).mul(crest2).mul(u.sssStrength).mul(thin);
    body.addAssign(sss);
    if (wk) {
      // Gelembung di bawah permukaan menghamburkan cahaya: air wake lebih terang & toska.
      const aerated = u.scatterColor.mul(1.6).add(vec3(0.02, 0.05, 0.05)).mul(irradiance);
      body.assign(mix(body, aerated, wk.aeration.mul(0.65)));
    }

    const water = body.mul(fresnel.oneMinus()).add(skyReflection.mul(fresnel)).add(specular).toVar();

    // --- Buih di puncak ombak (dari Jacobian) dipecah dengan tekstur sel Worley.
    const foamBase = smoothstep(u.foamThreshold, u.foamThreshold.add(u.foamSoftness), compression.mul(u.foamCoverage));
    const foamUV = vRest.div(oceanConfig.foam.textureScale);
    const cells = texture(noiseTexture, foamUV).b;
    const detail = texture(noiseTexture, foamUV.mul(3.1).add(0.37)).g;
    const pattern = clamp(cells.mul(0.8).add(detail.mul(0.5)).sub(0.2), 0.0, 1.0);
    // Pola sel hanya memecah tepi buih; inti whitecap tetap padat.
    let foamAll = clamp(foamBase.mul(pattern.mul(1.4).add(0.3)), 0.0, 1.0);
    if (wk) foamAll = max(foamAll, wk.foam);
    const foam = foamAll.mul(smoothstep(9000, 2500, dist));
    const foamLit = ambient.add(sunColor.mul(NdotL.mul(0.75).add(0.25))).mul(u.foamAlbedo);
    water.assign(mix(water, foamLit, foam));

    // --- Kabut: menyatu ke warna langit di horizon pada azimuth yang sama.
    const heightFactor = exp(max(cameraPosition.y, 0.0).mul(-shading.fogHeightFalloff));
    const fogAmount = float(1.0).sub(exp(dist.mul(u.fogDensity).mul(heightFactor).negate()));
    const fogColor = sky.fogColor(viewDir);

    // Mode debug (?debug=foam|normal|height) untuk kalibrasi.
    if (debugView === 'foam') return vec4(compression.mul(2.0), foamBase, foam, 1.0);
    if (debugView === 'normal') return vec4(N.mul(0.5).add(0.5), 1.0);
    if (debugView === 'height') return vec4(vec3(crest), 1.0);
    if (debugView === 'wake' && wk) return vec4(wk.foam, wk.aeration, wk.slick, 1.0);

    return vec4(mix(water, fogColor, fogAmount), 1.0);
  })();

  return material;
}
