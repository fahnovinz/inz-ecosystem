import { Pane } from 'tweakpane';
import * as EssentialsPlugin from '@tweakpane/plugin-essentials';

/**
 * Panel kontrol horizontal di bawah layar (Tweakpane).
 * Tiap bagian adalah Pane kecil sendiri supaya bisa disusun mendatar; di layar
 * sempit panel bisa digeser ke samping. H (atau tombol "Kontrol") menyembunyikan
 * dan menampilkan panel.
 *
 * @param {object} options
 * @param {object} options.state     nilai awal { grade, light, water, shot, fov, grain }
 * @param {object} options.presets   { grade, light, water } → objek preset dari config
 * @param {number[]} options.fovRange [min, max]
 * @param {boolean} options.visible
 * @param {object} options.onChange { grade(name), light(name), water(name), shot(mode), fov(v), grain(v) }
 */
export class ControlPanel {
  constructor({ state, presets, fovRange, visible = true, onChange }) {
    this.state = { ...state };
    this.onChange = onChange;
    this.panes = [];

    this.root = document.getElementById('panel');
    this.toggleButton = document.getElementById('panel-toggle');

    this._presetSection('Grade', 'grade', presets.grade);
    this._presetSection('Light', 'light', presets.light);
    this._presetSection('Water', 'water', presets.water);
    this._radioSection('Shot', 'shot', [
      ['Orbit', 'orbit'],
      ['Chase', 'chase'],
    ]);
    this._sliderSection('FOV', 'fov', { min: fovRange[0], max: fovRange[1], step: 1, format: (v) => `${v.toFixed(0)}°` });
    this._sliderSection('Grain', 'grain', { min: 0, max: 1, step: 0.01, format: (v) => v.toFixed(2) });

    this.toggleButton.addEventListener('click', () => this.toggle());
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') this.toggle();
    });

    // Tinggi panel dipakai CSS supaya tombol "Kontrol" duduk tepat di atas panel.
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--panel-height', `${this.root.offsetHeight}px`);
    }).observe(this.root);

    this.setVisible(visible);
  }

  _section(title, { wide = false, width = null } = {}) {
    const section = document.createElement('section');
    section.className = wide ? 'panel-section panel-section--wide' : 'panel-section';
    if (width) section.style.width = `${width}px`;
    const caption = document.createElement('div');
    caption.className = 'panel-caption';
    caption.textContent = title;
    const host = document.createElement('div');
    host.className = 'panel-pane';
    section.append(caption, host);
    this.root.appendChild(section);

    const pane = new Pane({ container: host });
    pane.registerPlugin(EssentialsPlugin);
    this.panes.push(pane);
    return pane;
  }

  _radioSection(title, key, options) {
    // Teks tombol radiogrid diposisikan absolut, jadi lebar dihitung dari panjang label.
    const width = options.reduce((w, [label]) => w + label.length * 6.4 + 18, 0);
    const pane = this._section(title, { width });
    pane
      .addBinding(this.state, key, {
        view: 'radiogrid',
        groupName: `panel-${key}`,
        size: [options.length, 1],
        cells: (x) => ({ title: options[x][0], value: options[x][1] }),
        label: undefined,
      })
      .on('change', (ev) => this.onChange[key]?.(ev.value));
  }

  _presetSection(title, key, presets) {
    const options = Object.entries(presets).map(([name, p]) => [p.label ?? name, name]);
    this._radioSection(title, key, options);
  }

  _sliderSection(title, key, { min, max, step, format }) {
    const pane = this._section(title, { wide: true });
    pane
      .addBinding(this.state, key, { min, max, step, format, label: undefined })
      .on('change', (ev) => this.onChange[key]?.(ev.value));
  }

  /** Ubah nilai dari luar (mis. tombol keyboard) tanpa memanggil onChange lagi. */
  set(key, value) {
    if (this.state[key] === value) return;
    this.state[key] = value;
    for (const pane of this.panes) pane.refresh();
  }

  setVisible(visible) {
    this.visible = visible;
    this.root.classList.toggle('is-hidden', !visible);
    this.root.setAttribute('aria-hidden', String(!visible));
    this.toggleButton.setAttribute('aria-expanded', String(visible));
    this.toggleButton.classList.toggle('is-raised', visible);
    document.body.classList.toggle('panel-open', visible);
  }

  toggle() {
    this.setVisible(!this.visible);
  }
}
