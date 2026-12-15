import * as THREE from 'three/webgpu';

const DEG = Math.PI / 180;

/** Pegas teredam orde-2: x'' = ω²(target − x) − 2ζω x'. */
class Spring {
  constructor(period, damping) {
    this.omega = (2 * Math.PI) / period;
    this.zeta = damping;
    this.x = 0;
    this.v = 0;
  }

  reset(x) {
    this.x = x;
    this.v = 0;
  }

  step(target, dt) {
    const w = this.omega;
    const a = w * w * (target - this.x) - 2 * this.zeta * w * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

/**
 * Kapal: maju dengan kecepatan tetap, lalu heave/pitch/roll mengikuti
 * permukaan air. Tinggi air diambil di 8 titik lambung (rumus Gerstner CPU
 * yang sama dengan GPU), di-fit ke sebuah bidang, lalu dijalankan lewat pegas
 * teredam supaya kapal 9000 ton terasa berat dan tidak ikut riak kecil.
 */
export class Ship {
  constructor({ shipConfig, model, ocean }) {
    this.config = shipConfig;
    this.ocean = ocean;
    this.model = model;

    this.length = model.length;
    this.beam = model.beam;
    // Bentuk garis air untuk wake (model GLB: perkiraan umum kapal berhaluan miring).
    this.waterlineEnd = model.waterlineEnd ?? 0.98;
    this.waterlineBeam = model.waterlineBeam ?? 0.95;
    this.speed = shipConfig.speed;
    this.heading = shipConfig.heading;

    // Posisi tengah kapal di bidang air (y diatur oleh heave).
    this.position = new THREE.Vector3(0, 0, 0);
    this.forward = new THREE.Vector3();
    this.right = new THREE.Vector3();

    this.root = new THREE.Group();
    this.root.name = 'Ship';
    this.root.rotation.order = 'YXZ';
    this.root.add(model.object);

    const m = shipConfig.motion;
    this.heave = new Spring(m.heavePeriod, m.heaveDamping);
    this.pitch = new Spring(m.pitchPeriod, m.pitchDamping);
    this.roll = new Spring(m.rollPeriod, m.rollDamping);
    this.time = 0;
    // Jarak tempuh total (m), dipakai wake untuk koordinat yang menempel di air.
    this.odometer = 0;

    // Titik sampel simetris (maju, kanan) dalam meter: 4 stasiun × 2 sisi.
    const L = this.length;
    const B = this.beam;
    this.samples = [];
    for (const f of [-0.36, -0.12, 0.12, 0.36]) {
      for (const x of [-0.32, 0.32]) this.samples.push({ f: f * L, x: x * B, h: 0 });
    }
    this._sumF2 = this.samples.reduce((a, p) => a + p.f * p.f, 0);
    this._sumX2 = this.samples.reduce((a, p) => a + p.x * p.x, 0);

    this._updateAxes();
    // Mulai langsung di permukaan, tanpa "jatuh" di frame pertama.
    const fit = this._fitWater();
    this.heave.reset(fit.height);
    this.pitch.reset(fit.pitch);
    this.roll.reset(fit.roll);
    this._applyTransform(0);
  }

  _updateAxes() {
    const h = this.heading * DEG;
    this.forward.set(Math.sin(h), 0, -Math.cos(h));
    this.right.set(Math.cos(h), 0, Math.sin(h));
  }

  /** Fit bidang kuadrat-terkecil ke tinggi air di titik-titik sampel. */
  _fitWater() {
    let sumH = 0;
    let sumFH = 0;
    let sumXH = 0;
    for (const p of this.samples) {
      const wx = this.position.x + this.forward.x * p.f + this.right.x * p.x;
      const wz = this.position.z + this.forward.z * p.f + this.right.z * p.x;
      p.h = this.ocean.heightAt(wx, wz);
      sumH += p.h;
      sumFH += p.f * p.h;
      sumXH += p.x * p.h;
    }
    const m = this.config.motion;
    return {
      height: sumH / this.samples.length,
      pitch: Math.atan(sumFH / this._sumF2) * m.pitchScale,
      roll: Math.atan(sumXH / this._sumX2) * m.rollScale,
    };
  }

  update(dt) {
    this.time += dt;
    this._updateAxes();
    this.position.addScaledVector(this.forward, this.speed * dt);
    this.odometer += this.speed * dt;

    const fit = this._fitWater();
    // Sub-langkah supaya pegas stabil walau frame rate turun.
    const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.heave.step(fit.height, h);
      this.pitch.step(fit.pitch, h);
      this.roll.step(fit.roll, h);
    }
    this._applyTransform(this.time);
  }

  _applyTransform(t) {
    const wander = this.config.motion.yawWander * DEG;
    const yaw = -this.heading * DEG + wander * (Math.sin(t * 0.071) * 0.7 + Math.sin(t * 0.163 + 1.3) * 0.3);
    this.root.position.set(this.position.x, this.heave.x, this.position.z);
    this.root.rotation.set(this.pitch.x, yaw, this.roll.x);
    this.root.updateMatrixWorld(true);
  }

  /** Geser kapal karena floating origin. */
  rebase(dx, dz) {
    this.position.x -= dx;
    this.position.z -= dz;
    this._applyTransform(this.time);
  }
}
