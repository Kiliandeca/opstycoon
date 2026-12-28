import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Hot updates keep the running Simulation instance, so after an engine change the world would
 * still hold state built by the old code (e.g. nodes missing new fields). Reload the page instead
 * whenever a file under src/sim changes. UI-only changes keep fast refresh.
 */
function reloadOnEngineChange(): Plugin {
  return {
    name: 'reload-on-engine-change',
    handleHotUpdate({ file, server }) {
      if (!file.includes('/src/sim/')) return;
      server.ws.send({ type: 'full-reload' });
      return [];
    },
  };
}

export default defineConfig({
  // Relative asset paths: GitHub Pages serves the game from /opstycoon/, not from the root (D209).
  base: './',
  plugins: [react(), reloadOnEngineChange()],
  server: {
    watch: {
      // A tool that empties a file then writes it (a script, `prettier --write`) would otherwise
      // let the dev server serve the empty file and blank the game: wait until the file's size
      // holds still before reporting the change.
      awaitWriteFinish: { stabilityThreshold: 50, pollInterval: 10 },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
