// HUD kecil di pojok kiri atas: backend aktif + FPS (tombol F untuk on/off).

export class Hud {
  constructor({ showFps = true } = {}) {
    this.backendEl = document.getElementById('hud-backend');
    this.fpsEl = document.getElementById('hud-fps');
    this.showFps = showFps;

    this._frames = 0;
    this._elapsed = 0;
    this.fps = 0;

    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.target instanceof HTMLInputElement) return;
      if (e.key === 'f' || e.key === 'F') this.toggleFps();
    });
  }

  setBackend(backend) {
    this.backendEl.textContent = backend.label;
    this.backendEl.dataset.backend = backend.id;
    this.backendEl.title = backend.fallbackReason ? `Fallback: ${backend.fallbackReason}` : '';
  }

  toggleFps(force) {
    this.showFps = force ?? !this.showFps;
    if (!this.showFps) this.fpsEl.textContent = '';
  }

  /** Dipanggil tiap frame dengan dt (detik). FPS dirata-rata per 0.5 detik. */
  tick(dt) {
    this._frames++;
    this._elapsed += dt;
    if (this._elapsed < 0.5) return;
    this.fps = this._frames / this._elapsed;
    this._frames = 0;
    this._elapsed = 0;
    if (this.showFps) this.fpsEl.textContent = `${this.fps.toFixed(0)} fps`;
  }
}
