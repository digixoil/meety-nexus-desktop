import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The window of the program: built once into build/renderer, served by the main process under its
// own scheme. No development server: the program always runs its built files.
export default defineConfig({
  root: 'src/renderer',
  base: '/',
  plugins: [react()],
  // Files the shared views ask for by address, as on a Nexus server: the logos in /branding/,
  // the same as in Meety Nexus Web.
  publicDir: 'public',
  build: {
    outDir: '../../build/renderer',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: { input: ['src/renderer/index.html', 'src/renderer/picker.html'] },
    // Fonts stay files: the page policy allows no font inside a style sheet.
    assetsInlineLimit: 0,
  },
});
