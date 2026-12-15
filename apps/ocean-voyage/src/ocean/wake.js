import * as THREE from 'three/webgpu';
import {
  If,
  float,
  vec2,
  uniform,
  abs,
  clamp,
  dot,
  exp,
  max,
  min,
  mix,
  pow,
  select,
  sign,
  sin,
  cos,
  smoothstep,
  sqrt,
  texture,
} from 'three/tsl';

// Koordinat "sepanjang lintasan" dibungkus dengan periode ini supaya presisi float
// tetap aman. Semua skala noise di bawah harus membagi habis angka ini.
const TRACK_PERIOD = 1200;
const GRAVITY = 9.81;
// tan(19,47°): setengah sudut baji Kelvin untuk air dalam.
const KELVIN_TAN = 0.3536;

/**
 * Jejak kapal, dihitung analitik per piksel di material laut (tanpa render target):
 *
 *  - Wake turbulen   : pita buih lebar di belakang buritan yang melebar & memudar,
 *                      dengan noise yang "menempel" di air (tidak ikut bergeser).
 *  - Lengan Kelvin   : garis buih tipis dari haluan & buritan pada sudut ±19,47°.
 *  - Buih lambung    : buih di sepanjang garis air, paling tebal di haluan (bow wave).
 *  - Gelombang Kelvin: pola gelombang transversal + divergen (normal saja), memakai
 *                      solusi fase stasioner: untuk titik (x di belakang haluan,
 *                      y lateral) dengan r = y/x, tan θ = t memenuhi 2r·t² − t + r = 0.
 *                      Bilangan gelombang k = k0·(1 + t²), k0 = g/U².
 *  - Slick & aerasi  : riak kecil diredam di jalur wake, air sedikit lebih terang.
 *
 * Trade-off: model analitik mengasumsikan kapal berlayar lurus (cukup untuk adegan
 * ini). Untuk kapal yang berbelok perlu riwayat lintasan atau buffer wake di tekstur.
 */
export class Wake {
  constructor(wakeConfig, noiseTexture) {
    this.config = wakeConfig;
    this.noiseTexture = noiseTexture;
    this.ship = null;
    this._time = 0;

    this.uniforms = {
      enabled: uniform(0),
      shipPos: uniform(new THREE.Vector2()),
      shipFwd: uniform(new THREE.Vector2(0, -1)),
      length: uniform(150),
      beam: uniform(20),
      waterlineEnd: uniform(0.98),
      waterlineBeam: uniform(0.95),
      track: uniform(0),
      k0: uniform(0.2),
      speedFactor: uniform(0),
      kelvinAmp: uniform(wakeConfig.kelvinWaveAmplitude),
      drift: uniform(new THREE.Vector4()),
    };
  }

  setShip(ship) {
    this.ship = ship;
    this.uniforms.enabled.value = ship ? 1 : 0;
  }

  update(dt) {
    const ship = this.ship;
    if (!ship) return;
    const u = this.uniforms;
    u.shipPos.value.set(ship.position.x, ship.position.z);
    u.shipFwd.value.set(ship.forward.x, ship.forward.z);
    u.length.value = ship.length;
    u.beam.value = ship.beam;
    u.waterlineEnd.value = ship.waterlineEnd;
    u.waterlineBeam.value = ship.waterlineBeam;
    u.track.value = ship.odometer % TRACK_PERIOD;

    const speed = Math.max(ship.speed, 0.5);
    u.k0.value = GRAVITY / (speed * speed);
    // Kapal berhenti → tidak ada wake. Kapal cepat → wake lebih tegas.
    u.speedFactor.value = THREE.MathUtils.smoothstep(ship.speed, 0.3, 4.0) * Math.min(1.4, 0.6 + ship.speed / 12);
    u.kelvinAmp.value = this.config.kelvinWaveAmplitude;

    // Pergeseran pelan pola buih (offset UV dihitung di CPU, presisi double).
    this._time += dt;
    const t = this._time;
    const fract = (v) => v - Math.floor(v);
    u.drift.value.set(fract(t * 0.0071), fract(t * 0.0033), fract(t * 0.0127), fract(t * -0.0091));
  }

  /**
   * Node TSL; harus dipanggil di dalam Fn() material laut.
   * @param worldXZ  posisi dunia (setelah displacement) di bidang xz
   * @param dist     jarak ke kamera (m), untuk anti-aliasing gelombang pendek
   * @returns {{foam, aeration, slick, gradient}} var TSL (gradient: ∂h/∂x, ∂h/∂z)
   */
  evaluate(worldXZ, dist) {
    const c = this.config;
    const u = this.uniforms;
    const noise = this.noiseTexture;

    const foam = float(0).toVar('wakeFoam');
    const aeration = float(0).toVar('wakeAeration');
    const slick = float(0).toVar('wakeSlick');
    const gradient = vec2(0).toVar('wakeGradient');

    const d = worldXZ.sub(u.shipPos);
    const fwd = u.shipFwd;
    const right = vec2(fwd.y.negate(), fwd.x);
    const along = dot(d, fwd);
    const lat = dot(d, right);
    const alat = abs(lat);
    const halfL = u.length.mul(0.5);
    // Linggi di garis air sedikit di belakang ujung haluan (haluan miring).
    const bowAlong = u.length.mul(u.waterlineEnd.sub(0.5));
    const sBow = bowAlong.sub(along); // jarak di belakang linggi garis air (m)
    const sStern = along.negate().sub(halfL); // jarak di belakang buritan (m)

    const reach = Math.max(c.turbulentLength, c.kelvinWaveDecay) * 3;
    const inRegion = u.enabled
      .greaterThan(0.5)
      .and(sBow.greaterThan(-10))
      .and(sStern.lessThan(reach))
      .and(alat.lessThan(sBow.mul(0.45).add(u.beam.mul(1.5))));

    If(inRegion, () => {
      const sf = u.speedFactor;

      // --- Lebar lambung di garis air (bentuk sama dengan hullShape.js).
      const s01 = clamp(along.div(u.length).add(0.5).div(u.waterlineEnd), 0.0, 1.0);
      const wlStern = sin(s01.mul(Math.PI)).mul(0.2).add(0.8);
      const tb = clamp(s01.sub(0.5).mul(2.0), 0.0, 1.0);
      const wlBow = pow(max(float(1).sub(pow(max(tb, 1e-4), 1.6)), 1e-4), 0.8);
      const halfWidth = select(s01.lessThan(0.5), wlStern, wlBow).mul(u.beam.mul(u.waterlineBeam).mul(0.5));

      // --- Noise yang menempel di air: koordinat sepanjang lintasan (tetap di dunia).
      const trackU = along.add(u.track);
      // Skala memanjang searah lintasan → buih pecah jadi guratan, bukan bintik.
      const nBlob = texture(noise, vec2(trackU.div(60), lat.div(13)).add(u.drift.xy)).r;
      const nCell = texture(noise, vec2(trackU.div(24), lat.div(7)).add(u.drift.zw)).b;
      const nFine = texture(noise, vec2(trackU.div(8), lat.div(3.2)).add(u.drift.yx)).g;
      const pattern = nBlob.mul(0.75).add(nCell.mul(0.4)).add(nFine.mul(0.15)).sub(0.04);

      // --- Buih lambung (bow wave di haluan, gelombang buritan di belakang).
      const gap = alat.sub(halfWidth);
      const alongHull = smoothstep(-0.5, 3.0, sBow).mul(smoothstep(8.0, -1.0, sStern));
      const bowZone = smoothstep(0.55, 0.97, s01);
      const sternZone = smoothstep(0.22, 0.0, s01);
      const bandWidth = mix(1.4, 4.8, bowZone).add(sternZone.mul(2.5));
      const hullBand = smoothstep(bandWidth, bandWidth.mul(0.15), gap).mul(alongHull);
      const hullStrength = bowZone.mul(0.75).add(sternZone.mul(0.55)).add(0.3).mul(c.hullFoam);
      const hullFoam = smoothstep(0.75, 1.05, hullBand.mul(hullStrength).mul(pattern.mul(1.1).add(0.35)));

      // --- Lengan Kelvin: buih tipis dari haluan, menempel lambung lalu lepas di ±19,47°.
      const bowArmCenter = max(sBow.mul(KELVIN_TAN), halfWidth.add(0.6));
      const bowArmWidth = sBow.mul(0.03).add(1.0);
      const bowArm = smoothstep(bowArmWidth, 0.0, abs(alat.sub(bowArmCenter)))
        .mul(exp(sBow.div(-c.kelvinFoamLength)))
        .mul(smoothstep(2.0, 14.0, sBow));
      // Lengan buritan: lebih lemah, berangkat dari sudut transom.
      const sternArmCenter = sStern.mul(KELVIN_TAN * 0.85).add(u.beam.mul(0.42));
      const sternArmWidth = sStern.mul(0.035).add(1.4);
      const sternArm = smoothstep(sternArmWidth, 0.0, abs(alat.sub(sternArmCenter)))
        .mul(exp(sStern.div(-c.kelvinFoamLength * 0.6)))
        .mul(smoothstep(0.0, 10.0, sStern))
        .mul(0.6);
      const arms = max(bowArm, sternArm);
      const armFoam = smoothstep(0.55, 0.95, arms.mul(pattern.mul(0.9).add(0.35)));

      // --- Wake turbulen di belakang buritan.
      const age = max(sStern, 0.0);
      const halfTurb = u.beam.mul(0.5 * c.turbulentWidth).add(age.mul(c.spread));
      // Tepi wake dibuat bergerigi oleh noise besar.
      const across = alat.div(halfTurb).mul(nBlob.sub(0.5).mul(0.45).add(1.0));
      const start = smoothstep(-5.0, 3.0, sStern);
      const core = smoothstep(1.0, 0.15, across);
      const life = exp(age.div(-c.turbulentLength));
      // Tepat di belakang buritan: air diaduk baling-baling → hampir putih penuh.
      const churn = smoothstep(60.0, 0.0, age).mul(smoothstep(0.85, 0.15, across));
      const density = core.mul(life).mul(start);
      // Makin tua, makin tinggi ambangnya → buih pecah jadi bercak & guratan.
      const threshold = float(1.25).sub(density.mul(0.75)).sub(churn.mul(0.65));
      const turbFoam = smoothstep(threshold, threshold.add(0.16), pattern).mul(start).mul(smoothstep(1.1, 0.8, across));

      foam.assign(clamp(max(max(hullFoam, armFoam), turbFoam).mul(sf), 0.0, 1.0));

      // --- Aerasi (gelembung di bawah permukaan) & slick (riak teredam).
      const wideCore = smoothstep(1.35, 0.2, across).mul(start);
      aeration.assign(
        clamp(
          wideCore.mul(exp(age.div(-c.turbulentLength * 1.6))).add(hullBand.mul(0.5)).mul(c.aeration).mul(sf),
          0.0,
          1.0,
        ),
      );
      slick.assign(
        clamp(smoothstep(1.7, 0.6, across).mul(start).mul(exp(age.div(-c.turbulentLength * 2.5))).add(hullBand.mul(0.6)).mul(sf), 0.0, 0.85),
      );

      // --- Gelombang Kelvin (gradien tinggi; tidak menggeser vertex).
      const x = max(sBow, 0.5);
      const ratio = alat.div(x);
      const r = min(ratio, KELVIN_TAN - 1e-3);
      const disc = sqrt(max(float(1).sub(r.mul(r).mul(8.0)), 0.0));
      const tT = r.mul(2.0).div(disc.add(1.0)); // transversal (θ kecil)
      const tD = disc.add(1.0).div(max(r.mul(4.0), 1e-3)); // divergen (θ besar)
      const scaleT = sqrt(tT.mul(tT).add(1.0)).mul(u.k0);
      const scaleD = sqrt(tD.mul(tD).add(1.0)).mul(u.k0);
      const phaseT = scaleT.mul(x.add(alat.mul(tT)));
      const phaseD = scaleD.mul(x.add(alat.mul(tD)));

      const wedge = smoothstep(KELVIN_TAN + 0.03, KELVIN_TAN - 0.02, ratio);
      const env = u.kelvinAmp.mul(exp(x.div(-c.kelvinWaveDecay))).mul(wedge).mul(smoothstep(0.0, 12.0, sBow)).mul(sf);
      // Gelombang yang lebih pendek dari ~2 piksel dipudarkan (anti-aliasing).
      const pixel = dist.mul(0.0016);
      const kT = scaleT.mul(sqrt(tT.mul(tT).add(1.0)));
      const kD = scaleD.mul(sqrt(tD.mul(tD).add(1.0)));
      const aT = env.mul(0.8).mul(smoothstep(1.2, 0.5, kT.mul(pixel)));
      // Gelombang divergen pendek (jauh dari garis cusp) beramplitudo kecil: A ∝ (k0/k)^1.5.
      const aD = env
        .mul(smoothstep(0.1, 0.3, r))
        .mul(pow(u.k0.div(kD), 1.5))
        .mul(1.6)
        .mul(smoothstep(1.2, 0.5, kD.mul(pixel)));

      // ∇h dalam koordinat (x ke belakang, y ke luar): A·cos φ·k⃗, k⃗ = scale·(1, t).
      const gT = vec2(1.0, tT).mul(scaleT.mul(aT).mul(cos(phaseT)));
      const gD = vec2(1.0, tD).mul(scaleD.mul(aD).mul(cos(phaseD)));
      const g = gT.add(gD);
      // Ke ruang dunia: x = −maju, y = sign(lat)·kanan.
      const side = sign(lat);
      gradient.assign(fwd.mul(g.x.negate()).add(right.mul(g.y.mul(side))));
    });

    return { foam, aeration, slick, gradient };
  }
}
