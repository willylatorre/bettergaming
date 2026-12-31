import { defineConfig, loadEnv } from 'vite';
import { routeBundles } from './scripts/route-bundles.mjs';
export default defineConfig(({mode})=>{
 const native=mode==='native';
 const env=loadEnv(mode,process.cwd(),'VITE_');
 const backend=env.VITE_NATIVE_API_ORIGIN||'https://bettergaming.dev';
 if(native&&(new URL(backend).origin!==backend||!backend.startsWith('https://')))throw Error('VITE_NATIVE_API_ORIGIN must be an HTTPS origin');
 const nativeEntry={name:'bettergaming-native-entry',transformIndexHtml:{order:'pre',handler(html){
  return html.replace('/web/main.jsx','/mobile/native-main.mjs').replace('initial-scale=1.0','initial-scale=1.0, viewport-fit=cover').replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: ${backend} https://imgs.search.brave.com https://www.jp.square-enix.com; connect-src 'self' ${backend}; object-src 'none'; base-uri 'self'">`);
 }}};
 return {
 server: { proxy: { '/api': 'http://localhost:3000', '/mcp': 'http://localhost:3000' } },
 esbuild: { jsx: 'automatic' },
 plugins: native?[nativeEntry]:[routeBundles()],
 build: {
  manifest: true,
  ...(native?{outDir:"mobile/www",emptyOutDir:true}:{}),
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
};
});
