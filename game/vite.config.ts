import { defineConfig } from 'vite';

// Relative base so the build works from any folder on Cloudflare Pages.
// ES2017 keeps the output usable on Android 6 WebViews (minSdk 23).
export default defineConfig({
  base: './',
  // The live preview runs on a sandbox subdomain; allow only that domain.
  preview: { allowedHosts: ['.e2b.app'] },
  build: {
    target: 'es2017',
    outDir: 'dist',
    sourcemap: false,
  },
});
