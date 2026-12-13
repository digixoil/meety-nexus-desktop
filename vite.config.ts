import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The window of the program: built once into build/renderer, served by the main process under its
// own scheme. No development server: the program always runs its built files.
export default defineConfig({
  root: 'src/renderer',
  base: '/',
  plugins: [react()],
  publicDir: false,
  build: {
    outDir: '../../build/renderer',
    emptyOutDir: true,
    sourcemap: false,
    // Fonts stay files: the page policy allows no font inside a style sheet.
    assetsInlineLimit: 0,
  },
});
