import { defineConfig } from 'vite';

/**
 * Deployment build: three.js is left as a bare import and served from
 * /vendor via an import map (copied from npm during the Vercel build).
 */
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    outDir: 'prebuilt',
    rollupOptions: { external: ['three', /^three\/examples\//] },
  },
} as never);
