# Model kapal

Taruh model kapal di folder ini dengan nama **`ship.glb`** (atau ubah
`config.ship.model.url` di `src/config.js`). Kalau file tidak ada, aplikasi memakai
kapal perusak prosedural bawaan, jadi folder ini boleh kosong.

## Syarat model

- Format glTF 2.0 biner (`.glb`). File `.gltf` + tekstur terpisah juga bisa, asal URL-nya
  menunjuk ke file `.gltf`.
- Satuan meter. Kalau tidak, pakai `scale` atau `fitLength` di config.
- Haluan menghadap **-Z** setelah rotasi `rotationY` di config.
- Garis air desain di **y = 0**. Kalau model terlalu tinggi atau terlalu dalam, geser dengan
  `waterlineOffset` (meter, positif = naik).

Panjang, lebar, dan sarat kapal dibaca otomatis dari bounding box model. Ketiganya
dipakai untuk titik apung dan lebar jejak buih.

## Contoh pengaturan (`src/config.js`)

```js
ship: {
  model: {
    url: '/models/ship.glb',
    rotationY: 90,     // model menghadap +X → putar supaya haluan ke -Z
    scale: 1,
    fitLength: 155,    // paksa panjang 155 m
    waterlineOffset: -0.4,
  },
  ...
}
```

## Lisensi

Hanya pakai model yang lisensinya jelas mengizinkan pemakaianmu (misalnya CC0 atau
CC-BY dengan atribusi). Catat sumber, penulis, dan lisensinya di file ini setiap kali
menambahkan model. Repositori ini sengaja tidak menyertakan model pihak ketiga.
