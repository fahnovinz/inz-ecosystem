import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const _desiredPos = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();
const _delta = new THREE.Vector3();
const _right = new THREE.Vector3();

/** Faktor lerp yang tidak bergantung frame rate untuk redaman eksponensial. */
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

/**
 * Dua mode kamera:
 *  - chase : di belakang & sedikit di atas kapal. Posisi dan titik bidik dibawa
 *            bersama gerak maju kapal (tanpa lag), lalu diredam menuju pose ideal,
 *            jadi heave/yaw kapal terasa halus dan tidak menyentak.
 *  - orbit : OrbitControls mengelilingi kapal, ikut bergeser bersama kapal.
 * Pindah mode dilakukan mulus: chase mulai dari pose kamera terakhir.
 * Kamera selalu dijaga di atas permukaan air.
 */
export class CameraRig {
  constructor(camera, domElement, { cameraConfig, ship, ocean, mode = 'chase' }) {
    this.camera = camera;
    this.config = cameraConfig;
    this.ship = ship;
    this.ocean = ocean;
    this.mode = mode;
    this.targetFov = cameraConfig.fov;
    this.time = 0;

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = cameraConfig.orbit.minDistance;
    this.controls.maxDistance = cameraConfig.orbit.maxDistance;

    this._pos = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._lastShip = ship.position.clone();

    // Pose awal orbit (relatif kapal), lalu langsung "snap" ke mode yang dipilih.
    const o = cameraConfig.orbit;
    camera.position.fromArray(o.position).add(ship.position);
    this.controls.target.copy(ship.position).setY(o.targetHeight);
    if (mode === 'chase') this._snapChase();
    this._applyMode();
  }

  setMode(mode) {
    if (mode === this.mode || (mode !== 'chase' && mode !== 'orbit')) return;
    this.mode = mode;
    if (mode === 'chase') {
      // Mulai dari pose sekarang lalu diredam ke pose chase.
      this._pos.copy(this.camera.position);
      this._look.copy(this.controls.target);
    } else {
      // Orbit mengelilingi kapal dari posisi kamera saat ini.
      this.controls.target.copy(this.ship.position).setY(this.config.orbit.targetHeight);
      this.camera.up.set(0, 1, 0);
    }
    this._applyMode();
  }

  toggleMode() {
    this.setMode(this.mode === 'chase' ? 'orbit' : 'chase');
  }

  setFov(fov) {
    const [lo, hi] = this.config.fovRange;
    this.targetFov = THREE.MathUtils.clamp(fov, lo, hi);
  }

  _applyMode() {
    this.controls.enabled = this.mode === 'orbit';
    if (this.mode === 'orbit') this.controls.update();
  }

  _chasePose(outPos, outLook) {
    const c = this.config.chase;
    const ship = this.ship;
    const heave = ship.heave.x * c.heaveFollow;
    _right.set(-ship.forward.z, 0, ship.forward.x);
    outPos
      .copy(ship.position)
      .addScaledVector(ship.forward, -c.distance)
      .addScaledVector(_right, c.lateral)
      .setY(c.height + heave);
    outLook
      .copy(ship.position)
      .addScaledVector(ship.forward, c.lookAhead)
      .setY(c.lookHeight + heave);
  }

  _snapChase() {
    this._chasePose(this._pos, this._look);
    this.camera.position.copy(this._pos);
    this.camera.lookAt(this._look);
  }

  /**
   * Redam posisi dalam koordinat silinder relatif kapal (azimuth, radius, tinggi).
   * Kamera berayun melengkung mengelilingi kapal, tidak memotong lewat lambung,
   * dan otomatis terbawa gerak maju kapal.
   */
  _dampAroundShip(desired, a) {
    const s = this.ship.position;
    const rx = this._pos.x - s.x;
    const rz = this._pos.z - s.z;
    const dx = desired.x - s.x;
    const dz = desired.z - s.z;
    let az = Math.atan2(rx, rz);
    const azGoal = Math.atan2(dx, dz);
    let dAz = azGoal - az;
    dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
    az += dAz * a;
    const r = Math.hypot(rx, rz);
    const radius = r + (Math.hypot(dx, dz) - r) * a;
    this._pos.set(s.x + Math.sin(az) * radius, this._pos.y + (desired.y - this._pos.y) * a, s.z + Math.cos(az) * radius);
  }

  _keepAboveWater(p) {
    const min = this.ocean.heightAt(p.x, p.z) + this.config.chase.minClearance;
    if (p.y < min) p.y = min;
  }

  update(dt) {
    this.time += dt;
    const camera = this.camera;

    // Gerak kapal sejak frame lalu (bidang xz): kamera ikut tanpa lag.
    _delta.subVectors(this.ship.position, this._lastShip).setY(0);
    this._lastShip.copy(this.ship.position);

    if (this.mode === 'orbit') {
      camera.position.add(_delta);
      this.controls.target.add(_delta);
      this.controls.update();
      this._keepAboveWater(camera.position);
    } else {
      const c = this.config.chase;
      this._look.add(_delta);
      this._chasePose(_desiredPos, _desiredLook);
      this._dampAroundShip(_desiredPos, damp(c.positionDamping, dt));
      this._look.lerp(_desiredLook, damp(c.targetDamping, dt));

      // Goyangan pelan (dua sinus tak sebanding supaya tidak terasa berulang).
      const w = Math.PI * 2 * c.swayFrequency;
      const t = this.time;
      camera.position.copy(this._pos);
      camera.position.x += Math.sin(t * w) * c.swayAmplitude;
      camera.position.y += Math.sin(t * w * 1.37 + 1.1) * c.swayAmplitude * 0.6;
      this._keepAboveWater(camera.position);

      camera.up.set(0, 1, 0);
      camera.lookAt(this._look);
      // Horizon sedikit miring mengikuti roll kapal.
      camera.rotateZ(this.ship.roll.x * c.rollFollow);
    }

    // FOV diredam supaya slider terasa seperti zoom lensa.
    const fov = camera.fov + (this.targetFov - camera.fov) * damp(this.config.fovDamping, dt);
    if (Math.abs(fov - camera.fov) > 1e-4) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  /** Floating origin: geser semua titik kamera bersama dunia. */
  rebase(dx, dz) {
    for (const v of [this.camera.position, this.controls.target, this._pos, this._look, this._lastShip]) {
      v.x -= dx;
      v.z -= dz;
    }
  }
}
