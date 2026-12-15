import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { deckWidthFactor, waterlineWidthFactor, freeboard, draftAt, smoothstep, WATERLINE_END, WATERLINE_BEAM } from './hullShape.js';
import { createShipMaterials } from './shipMaterials.js';

// Kapal perusak prosedural bergaya kelas Arleigh Burke (Flight IIA), dibangun
// dari primitif. Bukan replika presisi: proporsi & ciri utama saja (lambung
// flare dengan haluan miring, superstruktur bersudut dengan 4 panel radar
// oktagonal, tiang miring ke belakang, dua cerobong, meriam 5 inci, VLS,
// hangar, dek helikopter, CIWS).
//
// Koordinat lokal: haluan = -Z, kanan = +X, garis air desain di y = 0,
// titik tengah kapal di z = 0.

// ------------------------------------------------------------ pembangun geometri

/** Mengumpulkan segitiga dengan orientasi otomatis dari arah "luar" (hint). */
class GeoBuilder {
  constructor() {
    this.positions = [];
    this.uvs = [];
  }

  tri(a, b, c, hint) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) [b, c] = [c, b];
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    for (const p of [a, b, c]) {
      this.positions.push(p[0], p[1], p[2]);
      // Proyeksi UV planar menurut sumbu dominan normal (skala 1 unit = 1 m).
      if (ay >= ax && ay >= az) this.uvs.push(p[0], p[2]);
      else if (ax >= az) this.uvs.push(p[2], p[1]);
      else this.uvs.push(p[0], p[1]);
    }
  }

  quad(a, b, c, d, hint) {
    this.tri(a, b, c, hint);
    this.tri(a, c, d, hint);
  }

  /**
   * Prisma dari poligon bawah (y0) ke poligon atas (y1). Poligon = [[x, z], ...]
   * konveks. Sisi tegak bisa miring (poligon atas lebih kecil / tergeser).
   */
  prism(bottom, top, y0, y1, { capTop = true, capBottom = false } = {}) {
    const n = bottom.length;
    let cx = 0, cz = 0;
    for (const [x, z] of bottom) { cx += x / n; cz += z / n; }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const b0 = [bottom[i][0], y0, bottom[i][1]];
      const b1 = [bottom[j][0], y0, bottom[j][1]];
      const t1 = [top[j][0], y1, top[j][1]];
      const t0 = [top[i][0], y1, top[i][1]];
      const mx = (bottom[i][0] + bottom[j][0]) / 2 - cx;
      const mz = (bottom[i][1] + bottom[j][1]) / 2 - cz;
      this.quad(b0, b1, t1, t0, [mx, 0, mz]);
    }
    if (capTop) {
      let tx = 0, tz = 0;
      for (const [x, z] of top) { tx += x / n; tz += z / n; }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.tri([tx, y1, tz], [top[i][0], y1, top[i][1]], [top[j][0], y1, top[j][1]], [0, 1, 0]);
      }
    }
    if (capBottom) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.tri([cx, y0, cz], [bottom[i][0], y0, bottom[i][1]], [bottom[j][0], y0, bottom[j][1]], [0, -1, 0]);
      }
    }
  }

  /** Tambahkan geometri three.js lain (sudah ditransformasi). */
  addGeometry(geometry, matrix) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (matrix) g.applyMatrix4(matrix);
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      this.positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      if (uv) this.uvs.push(uv.getX(i), uv.getY(i));
      else this.uvs.push(0, 0);
    }
    if (!this._normals) this._normals = [];
    // Geometri bawaan punya normal halus sendiri; disimpan untuk rentang ini.
    const nrm = g.getAttribute('normal');
    const start = this.positions.length / 3 - pos.count;
    this._normals.push({ start, count: pos.count, data: nrm ? nrm.array.slice() : null });
    g.dispose();
  }

  build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.computeVertexNormals();
    if (this._normals) {
      const normal = geometry.getAttribute('normal');
      for (const { start, count, data } of this._normals) {
        if (data) normal.array.set(data, start * 3);
      }
      normal.needsUpdate = true;
    }
    return geometry;
  }
}

/** Persegi panjang dengan sudut dipotong (chamfer), urutan keliling. */
function chamferRect(x0, x1, z0, z1, cFront, cBack = cFront) {
  return [
    [x0 + cFront, z0],
    [x1 - cFront, z0],
    [x1, z0 + cFront],
    [x1, z1 - cBack],
    [x1 - cBack, z1],
    [x0 + cBack, z1],
    [x0, z1 - cBack],
    [x0, z0 + cFront],
  ];
}

/** Poligon atas untuk dinding miring: dirapatkan ke pusat & digeser ke belakang. */
function insetPolygon(poly, inset, shiftZ = 0) {
  let cx = 0, cz = 0;
  for (const [x, z] of poly) { cx += x / poly.length; cz += z / poly.length; }
  return poly.map(([x, z]) => [x - Math.sign(x - cx) * inset, z - Math.sign(z - cz) * inset + shiftZ]);
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
function transform(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
  return _m.clone().compose(new THREE.Vector3(x, y, z), _q, new THREE.Vector3(sx, sy, sz));
}

// --------------------------------------------------------------------- lambung

function buildHull(dim, geo) {
  const { length: L, beam: B, draft: D } = dim;
  const halfB = B / 2;
  const stations = 120;
  // Tiap level: [fungsi tinggi y(s), fungsi setengah lebar(s, sEff), ujung haluan s_end]
  const levels = [
    { y: (s) => freeboard(s), hw: (s) => deckWidthFactor(s) * halfB, end: 1.0 },
    { y: (s) => freeboard(s) - 1.2, hw: (s) => THREE.MathUtils.lerp(deckWidthFactor(s), waterlineWidthFactor(s) * WATERLINE_BEAM, 0.2) * halfB, end: 0.996 },
    { y: (s) => freeboard(s) * 0.45, hw: (s) => THREE.MathUtils.lerp(deckWidthFactor(s), waterlineWidthFactor(s) * WATERLINE_BEAM, 0.65) * halfB, end: 0.988 },
    { y: () => 0, hw: (s) => waterlineWidthFactor(s) * WATERLINE_BEAM * halfB, end: WATERLINE_END },
    { y: (s) => -0.4 * draftAt(s, D), hw: (s) => waterlineWidthFactor(s) * WATERLINE_BEAM * halfB * THREE.MathUtils.lerp(0.97, 0.78, smoothstep(0.7, 1, s)), end: 0.965 },
    { y: (s) => -0.8 * draftAt(s, D), hw: (s) => waterlineWidthFactor(s) * WATERLINE_BEAM * halfB * THREE.MathUtils.lerp(0.8, 0.45, smoothstep(0.65, 1, s)), end: 0.952 },
    { y: (s) => -draftAt(s, D), hw: (s) => Math.min(0.7, waterlineWidthFactor(s) * halfB * 0.12), end: 0.94 },
  ];
  const zOf = (s) => L / 2 - s * L;

  // grid[side][i][j] = [x, y, z]
  const grid = [[], []];
  for (let i = 0; i <= stations; i++) {
    const s = i / stations;
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1;
      const col = [];
      for (const lv of levels) {
        const sl = Math.min(s, lv.end);
        const sEff = sl / lv.end;
        const hw = sl >= lv.end ? 0 : lv.hw(sEff);
        col.push([sign * hw, lv.y(sl), zOf(sl)]);
      }
      grid[side].push(col);
    }
  }

  // Sisi lambung: indexed supaya normal halus di bilga.
  const hullPos = [];
  const hullIdx = [];
  const vid = (side, i, j) => (side * (stations + 1) + i) * levels.length + j;
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i <= stations; i++) for (const p of grid[side][i]) hullPos.push(...p);
  }
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i < stations; i++) {
      for (let j = 0; j < levels.length - 1; j++) {
        const a = vid(side, i, j), b = vid(side, i + 1, j), c = vid(side, i + 1, j + 1), d = vid(side, i, j + 1);
        if (side === 1) hullIdx.push(a, d, b, b, d, c);
        else hullIdx.push(a, b, d, b, c, d);
      }
    }
  }
  const sides = new THREE.BufferGeometry();
  sides.setAttribute('position', new THREE.Float32BufferAttribute(hullPos, 3));
  sides.setIndex(hullIdx);
  sides.computeVertexNormals();
  const sidesFlat = sides.toNonIndexed();
  sidesFlat.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(sidesFlat.getAttribute('position').count * 2), 2));
  geo.hull.addGeometry(sidesFlat);

  // Lunas datar, buritan (transom).
  const last = levels.length - 1;
  for (let i = 0; i < stations; i++) {
    geo.hull.quad(grid[0][i][last], grid[1][i][last], grid[1][i + 1][last], grid[0][i + 1][last], [0, -1, 0]);
  }
  const transom = [...grid[0][0].slice().reverse(), ...grid[1][0]];
  let tcx = 0, tcy = 0;
  for (const p of transom) { tcx += p[0] / transom.length; tcy += p[1] / transom.length; }
  for (let k = 0; k < transom.length - 1; k++) {
    geo.hull.tri([tcx, tcy, L / 2], transom[k], transom[k + 1], [0, 0, 1]);
  }
  geo.hull.tri([tcx, tcy, L / 2], transom[transom.length - 1], transom[0], [0, 0, 1]);

  // Geladak.
  for (let i = 0; i < stations; i++) {
    geo.deck.quad(grid[0][i][0], grid[1][i][0], grid[1][i + 1][0], grid[0][i + 1][0], [0, 1, 0]);
  }

  return (z) => freeboard(THREE.MathUtils.clamp((L / 2 - z) / L, 0, 1));
}

// --------------------------------------------------------------- superstruktur

function buildTopside(geo, deckY) {
  const grey = geo.grey;
  const dark = geo.dark;
  const panel = geo.panel;

  // --- Meriam 5"/62 Mk 45 (kubah bersudut "stealth") ---
  {
    const zg = -52.5;
    const y0 = deckY(zg);
    geo.dark.addGeometry(new THREE.CylinderGeometry(2.3, 2.4, 0.45, 20), transform(0, y0 + 0.2, zg));
    const base = [[-1.7, zg + 2.1], [1.7, zg + 2.1], [1.85, zg + 0.1], [1.05, zg - 2.6], [-1.05, zg - 2.6], [-1.85, zg + 0.1]];
    grey.prism(base, insetPolygon(base, 0.45, 0.25), y0 + 0.4, y0 + 2.4);
    const barrel = new THREE.CylinderGeometry(0.1, 0.16, 7.6, 10);
    grey.addGeometry(barrel, transform(0, y0 + 1.45 + Math.sin(0.08) * 3.8, zg - 2.4 - 3.8, -Math.PI / 2 + 0.08));
  }

  // --- VLS depan (32 sel) & belakang (64 sel) ---
  const vls = (z0, z1, halfW, rows, cols) => {
    const zc = (z0 + z1) / 2;
    const box = new THREE.BoxGeometry(halfW * 2, 0.28, z1 - z0);
    // UV atas dipakai untuk grid sel; simpan jumlah sel di skala UV.
    const uv = box.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * cols, uv.getY(i) * rows);
    geo.vls.addGeometry(box, transform(0, deckY(zc) + 0.1, zc));
  };
  vls(-45, -36.5, 2.7, 8, 4);
  vls(36.5, 44, 3.9, 8, 8);

  // Bitt & capstan di haluan.
  for (const [x, z] of [[-2.2, -66], [2.2, -66], [-3.4, -60], [3.4, -60]]) {
    dark.addGeometry(new THREE.CylinderGeometry(0.35, 0.4, 0.7, 10), transform(x, deckY(z) + 0.35, z));
  }

  // --- Superstruktur depan (blok dengan 4 sudut terpotong untuk radar SPY) ---
  const fz0 = -30;
  const fz1 = -2;
  const fBase = deckY(fz1) - 0.25;
  const fHeight = 9.2;
  const fTop = fBase + fHeight;
  const fInset = 0.9;
  const chamfer = 4.3;
  const fFoot = chamferRect(-8, 8, fz0, fz1, chamfer);
  grey.prism(fFoot, insetPolygon(fFoot, fInset), fBase, fTop);

  // Panel radar SPY oktagonal di keempat sudut, miring mengikuti dinding.
  // Dinding diagonal bergeser inset di x dan z, jadi kemiringannya √2·inset/tinggi.
  const diagInset = fInset * Math.SQRT2;
  const rake = Math.atan2(diagInset, fHeight);
  const corners = [
    { x: -8 + chamfer / 2, z: fz0 + chamfer / 2 },
    { x: 8 - chamfer / 2, z: fz0 + chamfer / 2 },
    { x: -8 + chamfer / 2, z: fz1 - chamfer / 2 },
    { x: 8 - chamfer / 2, z: fz1 - chamfer / 2 },
  ];
  for (const c of corners) {
    const h = 5.2;
    const out = new THREE.Vector3(Math.sign(c.x), 0, Math.sign(c.z - (fz0 + fz1) / 2)).normalize();
    const pos = new THREE.Vector3(c.x, fBase + h, c.z).addScaledVector(out, -diagInset * (h / fHeight) + 0.16);
    const plate = new THREE.CylinderGeometry(1.95, 1.95, 0.22, 8);
    plate.rotateY(Math.PI / 8);
    plate.rotateX(Math.PI / 2);
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), out.clone().setY(Math.tan(rake)), new THREE.Vector3(0, 1, 0));
    m.setPosition(pos);
    panel.addGeometry(plate, m);
  }

  // Anjungan (bridge) dengan pita jendela + sayap anjungan.
  const bz0 = -27.6;
  const bz1 = -18;
  const bFoot = chamferRect(-6.3, 6.3, bz0, bz1, 3.0, 0.5);
  const bTop = fTop + 3.3;
  grey.prism(bFoot, insetPolygon(bFoot, 0.45), fTop, bTop);
  const winFoot = insetPolygon(bFoot, 0.12);
  dark.prism(insetPolygon(winFoot, -0.05), insetPolygon(winFoot, 0.25), fTop + 1.55, fTop + 2.45, { capTop: false });
  for (const sign of [-1, 1]) {
    const wing = new THREE.BoxGeometry(2.9, 0.5, 2.6);
    grey.addGeometry(wing, transform(sign * 7.6, fTop + 1.25, -23.5));
    grey.addGeometry(new THREE.BoxGeometry(2.9, 1.1, 0.12), transform(sign * 7.6, fTop + 1.8, -24.75));
  }

  // Rumah tiang di belakang anjungan (dua tingkat).
  const pFoot = chamferRect(-4.4, 4.4, -18, -7, 1.0);
  const pTop = fTop + 5.4;
  grey.prism(pFoot, insetPolygon(pFoot, 0.4), fTop, pTop);

  // SPG-62 (piringan penerang) di atap anjungan.
  const dish = (x, y, z, yaw) => {
    grey.addGeometry(new THREE.BoxGeometry(1.1, 1.2, 1.1), transform(x, y + 0.6, z));
    // Piringan: kerucut pendek, sumbu mengarah ke depan (yaw) sedikit mendongak.
    grey.addGeometry(new THREE.CylinderGeometry(1.15, 0.45, 0.5, 18), transform(x, y + 1.9, z, -Math.PI / 2 + 0.2, yaw));
  };
  dish(0, bTop, -23.5, 0);

  // --- Tiang utama, miring ke belakang ---
  {
    const mz = -12.5;
    const my = pTop;
    const mh = 15.5;
    const rakeShift = 2.7;
    const foot = [[-1.15, mz - 1.15], [1.15, mz - 1.15], [1.15, mz + 1.15], [-1.15, mz + 1.15]];
    const top = [[-0.45, mz - 0.45 + rakeShift], [0.45, mz - 0.45 + rakeShift], [0.45, mz + 0.45 + rakeShift], [-0.45, mz + 0.45 + rakeShift]];
    grey.prism(foot, top, my, my + mh);
    // Kaki penyangga depan (kesan tiang rangka).
    for (const sign of [-1, 1]) {
      const leg = new THREE.CylinderGeometry(0.16, 0.2, 9.6, 6);
      grey.addGeometry(leg, transform(sign * 1.6, my + 4.2, mz - 2.4, 0.42, 0, sign * 0.12));
    }
    const at = (h) => mz + (rakeShift * h) / mh;
    grey.addGeometry(new THREE.BoxGeometry(11.5, 0.3, 0.55), transform(0, my + 9.2, at(9.2)));
    grey.addGeometry(new THREE.BoxGeometry(7, 0.26, 0.45), transform(0, my + 12.6, at(12.6)));
    grey.addGeometry(new THREE.BoxGeometry(2.6, 0.3, 2.2), transform(0, my + 6.5, at(6.5) - 0.9));
    dark.addGeometry(new THREE.BoxGeometry(2.4, 0.9, 0.35), transform(0, my + 7.2, at(7.2) - 1.9));
    for (const sign of [-1, 1]) {
      geo.white.addGeometry(new THREE.SphereGeometry(0.55, 14, 10), transform(sign * 5.3, my + 9.9, at(9.9)));
      dark.addGeometry(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 5), transform(sign * 3.3, my + 14.1, at(14.1)));
    }
    dark.addGeometry(new THREE.CylinderGeometry(0.42, 0.42, 1.6, 12), transform(0, my + mh + 0.8, at(mh)));
    dark.addGeometry(new THREE.CylinderGeometry(0.06, 0.06, 4.5, 5), transform(0, my + mh + 3.6, at(mh)));
  }

  // --- Cerobong (stack) ---
  const stack = (z0, z1, height) => {
    const base = deckY((z0 + z1) / 2) - 0.25;
    const foot = chamferRect(-3.1, 3.1, z0, z1, 1.3);
    const top = insetPolygon(foot, 0.55, 1.15);
    grey.prism(foot, top, base, base + height);
    // Tutup knalpot gelap + dua pipa buang.
    const capTop = insetPolygon(top, 0.35);
    dark.prism(top.map(([x, z]) => [x, z]), capTop, base + height, base + height + 0.35);
    const zc = top.reduce((a, p) => a + p[1], 0) / top.length;
    for (const dz of [-1.2, 1.2]) {
      dark.addGeometry(new THREE.CylinderGeometry(0.55, 0.6, 1.4, 12), transform(0, base + height + 0.8, zc + dz));
    }
  };
  stack(1.5, 9.5, 12.2);
  stack(24, 31.5, 11.2);

  // Rumah geladak tengah (level 01) penghubung depan-belakang.
  const mFoot = chamferRect(-6.4, 6.4, -2.5, 36, 1.0);
  const mBase = deckY(17) - 0.3;
  grey.prism(mFoot, insetPolygon(mFoot, 0.25), mBase, mBase + 3.1);

  // Sekoci RHIB di kedua sisi.
  for (const [x, z] of [[7.5, 14], [-7.5, 19]]) {
    const boat = new THREE.CapsuleGeometry(1.0, 4.6, 6, 12);
    dark.addGeometry(boat, transform(x, mBase + 3.6, z, Math.PI / 2, 0, 0, 1, 1, 0.62));
    grey.addGeometry(new THREE.BoxGeometry(0.25, 2.6, 0.25), transform(x * 0.93, mBase + 4.3, z - 2.2));
    grey.addGeometry(new THREE.BoxGeometry(0.25, 2.6, 0.25), transform(x * 0.93, mBase + 4.3, z + 2.2));
  }

  // --- Hangar ganda (miring) + pintu, CIWS, SPG-62 belakang ---
  const hz0 = 44;
  const hz1 = 57;
  const hBase = deckY(hz1) - 0.3;
  const hFoot = chamferRect(-7.7, 7.7, hz0, hz1, 0.9);
  const hTop = hBase + 6.8;
  grey.prism(hFoot, insetPolygon(hFoot, 0.5), hBase, hTop);
  for (const sign of [-1, 1]) {
    panel.addGeometry(new THREE.BoxGeometry(5.9, 5.0, 0.3), transform(sign * 3.75, hBase + 2.6, hz1 - 0.12));
  }
  {
    const cz = 47.5;
    grey.addGeometry(new THREE.CylinderGeometry(1.0, 1.05, 1.3, 16), transform(0, hTop + 0.65, cz));
    geo.white.addGeometry(new THREE.CylinderGeometry(0.78, 0.78, 1.6, 18), transform(0, hTop + 2.1, cz));
    geo.white.addGeometry(new THREE.SphereGeometry(0.78, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), transform(0, hTop + 2.9, cz));
    dark.addGeometry(new THREE.CylinderGeometry(0.13, 0.13, 2.1, 8), transform(0, hTop + 1.7, cz - 1.7, Math.PI / 2 - 0.1));
  }
  dish(-4.6, hTop, 52.5, Math.PI);
  dish(4.6, hTop, 52.5, Math.PI);
}

// ---------------------------------------------------------------------- publik

/**
 * @returns {{ object: THREE.Group, length: number, beam: number, draft: number }}
 */
export function createDestroyerModel(shipConfig, noiseTexture) {
  const dim = { length: shipConfig.length, beam: shipConfig.beam, draft: shipConfig.draft };
  const geo = {
    hull: new GeoBuilder(),
    deck: new GeoBuilder(),
    grey: new GeoBuilder(),
    dark: new GeoBuilder(),
    panel: new GeoBuilder(),
    white: new GeoBuilder(),
    vls: new GeoBuilder(),
  };

  const deckY = buildHull(dim, geo);
  buildTopside(geo, deckY);

  const materials = createShipMaterials(noiseTexture, dim);
  const group = new THREE.Group();
  group.name = 'Destroyer';
  for (const [key, builder] of Object.entries(geo)) {
    if (builder.positions.length === 0) continue;
    const geometry = builder.build();
    const mesh = new THREE.Mesh(mergeGeometries([geometry]), materials[key]);
    mesh.name = `destroyer-${key}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return { object: group, ...dim, waterlineEnd: WATERLINE_END, waterlineBeam: WATERLINE_BEAM, procedural: true };
}
