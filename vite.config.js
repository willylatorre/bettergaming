import { defineConfig } from 'vite';
import { routeBundles } from './scripts/route-bundles.mjs';
export default defineConfig({
 server: { proxy: { '/api': 'http://localhost:3000', '/mcp': 'http://localhost:3000' } },
 esbuild: { jsx: 'automatic' },
 plugins: [routeBundles()],
 build: {
  manifest: true,
  rollupOptions: {output: {
   // Shared helpers should not make an unrelated route import the workspace.
   onlyExplicitManualChunks: true,
   manualChunks(id){
    if(id.includes('/node_modules/lucide-react/'))return 'icons';
    if(/\/web\/(workspace\.mjs|performance\.mjs)$/.test(id))return 'workspace-shared';
    if(id.endsWith('/web/game-logo.jsx'))return 'game-logo';
   }
  }}
 }
});
