import { defineConfig } from 'vite';

// lightningcss (minify CSS saat build) adalah modul native. Di Windows dengan
// Smart App Control / kebijakan Application Control, file .node bisa diblokir.
// Kalau begitu CSS cukup tidak di-minify (ukurannya hanya beberapa KB).
async function canLoadLightningCss() {
  try {
    await import('lightningcss');
    return true;
  } catch {
    return false;
  }
}

export default defineConfig(async ({ command }) => {
  const lightningCss = command === 'build' ? await canLoadLightningCss() : true;
  if (!lightningCss) {
    console.warn('[ocean-voyage] lightningcss tidak bisa dimuat (diblokir?) — CSS tidak di-minify.');
  }

  return {
    server: {
      host: true,
      port: 5173,
    },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 2000,
      cssMinify: lightningCss ? 'lightningcss' : false,
    },
  };
});
