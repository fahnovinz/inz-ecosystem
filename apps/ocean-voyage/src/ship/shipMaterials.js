import * as THREE from 'three/webgpu';
import { Fn, abs, color, fract, length, max, mix, positionLocal, smoothstep, step, texture, uv, vec2 } from 'three/tsl';

// Material kapal perusak prosedural. Warna cat mengikuti "haze gray" AL AS,
// dengan sedikit variasi noise supaya tidak terlihat plastik.

function standard(name, { roughness = 0.6, metalness = 0 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness, metalness });
  m.name = name;
  return m;
}

export function createShipMaterials(noiseTexture, dim) {
  const haze = color(0x868d93);
  const hazeDark = color(0x737a80);
  const deckGrey = color(0x43484d);
  const bootTop = color(0x17191b);
  const antifoul = color(0x3a1e1a);
  const marking = color(0xd8dad6);

  // Mottling halus di cat (skala beberapa meter).
  const weathering = (p) => texture(noiseTexture, vec2(p.x.add(p.z.mul(0.7)), p.y.add(p.z.mul(0.3))).mul(0.07)).r;

  // --- Lambung: haze gray + boot topping hitam di garis air + antifouling di bawah,
  // dengan coretan vertikal tipis (rembesan karat/garam).
  const hull = standard('ship-hull', { roughness: 0.62 });
  hull.colorNode = Fn(() => {
    const p = positionLocal;
    const streak = texture(noiseTexture, vec2(p.z.mul(0.05), p.y.mul(0.012))).g;
    const paint = haze.mul(mix(0.86, 1.04, streak)).mul(mix(0.94, 1.04, weathering(p)));
    const below = mix(antifoul, bootTop, step(-1.4, p.y));
    return mix(below, paint, step(0.6, p.y));
  })();

  // --- Geladak: abu-abu gelap anti-selip + marka dek helikopter di buritan.
  const deck = standard('ship-deck', { roughness: 0.9 });
  const flightDeckStart = dim.length / 2 - 20;
  const spotZ = dim.length / 2 - 10.5;
  deck.colorNode = Fn(() => {
    const p = positionLocal;
    const base = deckGrey.mul(mix(0.85, 1.1, weathering(p)));
    const onFlightDeck = step(flightDeckStart, p.z);
    const centerLine = smoothstep(0.24, 0.14, abs(p.x));
    const circle = smoothstep(0.22, 0.12, abs(length(vec2(p.x, p.z.sub(spotZ))).sub(5.6)));
    const tBar = smoothstep(0.24, 0.14, abs(p.z.sub(spotZ + 7.2))).mul(step(abs(p.x), 4.0));
    const edge = smoothstep(0.2, 0.1, abs(p.z.sub(flightDeckStart + 0.6)));
    const lines = max(max(centerLine, circle), max(tBar, edge)).mul(onFlightDeck);
    return mix(base, marking, lines.mul(0.85));
  })();

  // --- Superstruktur & perlengkapan.
  const grey = standard('ship-grey', { roughness: 0.58 });
  grey.colorNode = Fn(() => haze.mul(mix(0.9, 1.05, weathering(positionLocal))))();

  const panel = standard('ship-panel', { roughness: 0.5 });
  panel.colorNode = hazeDark;

  const dark = standard('ship-dark', { roughness: 0.32, metalness: 0.2 });
  dark.colorNode = color(0x1a1e22);

  const white = standard('ship-white', { roughness: 0.45 });
  white.colorNode = color(0xd6dadd);

  // --- Sel VLS: grid tutup sel (UV sudah diskalakan per sel saat geometri dibuat).
  const vls = standard('ship-vls', { roughness: 0.7 });
  vls.colorNode = Fn(() => {
    const f = fract(uv());
    const line = max(
      max(smoothstep(0.1, 0.03, f.x), smoothstep(0.9, 0.97, f.x)),
      max(smoothstep(0.1, 0.03, f.y), smoothstep(0.9, 0.97, f.y)),
    );
    return mix(color(0x5b6166), color(0x2a2e32), line);
  })();

  return { hull, deck, grey, panel, dark, white, vls };
}

