import { defineConfig } from 'vite';

// Relative asset paths, so the build works under /wafer-games/ on GitHub Pages and on any other host.
export default defineConfig({ base: './' });
