// Bentuk lambung kapal perusak (gaya kelas Arleigh Burke), dipakai bersama oleh
// geometri kapal dan efek wake (buih sisi lambung).
//
// Parameter s: 0 = buritan (transom), 1 = haluan. Semua fungsi menghasilkan
// faktor relatif; kalikan dengan setengah lebar kapal.

/** Ujung garis air (y = 0) di haluan, sebagai fraksi panjang: haluan miring ke depan. */
export const WATERLINE_END = 0.978;
/** Lebar garis air relatif terhadap lebar kapal. */
export const WATERLINE_BEAM = 0.95;

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Lebar geladak relatif (flare: lebih lebar dari garis air di haluan). */
export function deckWidthFactor(s) {
  if (s < 0.5) return 0.86 + 0.14 * Math.sin(Math.PI * s);
  return Math.pow(Math.max(0, 1 - Math.pow((s - 0.5) / 0.5, 2.0)), 0.5);
}

/** Lebar garis air relatif (haluan lebih ramping daripada geladak). */
export function waterlineWidthFactor(s) {
  if (s < 0.5) return 0.8 + 0.2 * Math.sin(Math.PI * s);
  return Math.pow(Math.max(0, 1 - Math.pow((s - 0.5) / 0.5, 1.6)), 0.8);
}

/** Tinggi geladak di atas garis air (m): sheer naik ke haluan. */
export function freeboard(s) {
  return 5.8 + 0.6 * s + 3.2 * Math.pow(smoothstep(0.5, 1, s), 1.6);
}

/** Sarat (m): transom terangkat di buritan, forefoot naik di haluan. */
export function draftAt(s, draft) {
  if (s < 0.22) return draft * (0.36 + 0.64 * smoothstep(0, 0.22, s));
  if (s > 0.88) return draft * (1 - 0.6 * smoothstep(0.88, 1, s));
  return draft;
}

export { smoothstep };
