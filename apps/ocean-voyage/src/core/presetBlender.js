// Interpolasi halus antar preset. Dipakai untuk preset cahaya (langit + kondisi
// laut) dan preset warna air. Angka di-lerp, array (warna) di-lerp per elemen,
// dan kunci sudut di-lerp lewat jalur terpendek.

function shortestAngleLerp(a, b, t) {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return a + d * t;
}

export class PresetBlender {
  /**
   * @param {object} options
   * @param {number} options.speed  laju transisi (1/detik)
   * @param {string[]} [options.angleKeys] kunci yang berupa sudut (derajat)
   */
  constructor({ speed = 1.5, angleKeys = [] } = {}) {
    this.speed = speed;
    this.angleKeys = new Set(angleKeys);
    this.state = null;
    this.target = null;
    this.name = '';
  }

  set(name, preset, { instant = false } = {}) {
    this.name = name;
    const snapshot = {};
    for (const [key, value] of Object.entries(preset)) {
      if (typeof value === 'number') snapshot[key] = value;
      else if (Array.isArray(value)) snapshot[key] = value.slice();
    }
    this.target = snapshot;
    if (instant || !this.state) {
      this.state = structuredClone(snapshot);
    }
  }

  update(dt) {
    if (!this.state) return;
    const t = 1 - Math.exp(-dt * this.speed);
    for (const [key, goal] of Object.entries(this.target)) {
      const cur = this.state[key];
      if (Array.isArray(goal)) {
        for (let i = 0; i < goal.length; i++) cur[i] += (goal[i] - cur[i]) * t;
      } else if (this.angleKeys.has(key)) {
        this.state[key] = shortestAngleLerp(cur, goal, t);
      } else {
        this.state[key] = cur + (goal - cur) * t;
      }
    }
  }
}
