import { defineConfig } from 'vite';

// Relative base so the build can be hosted from any sub-folder.
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 900 } });
