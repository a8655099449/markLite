import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const pdfJsRoot = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist');

  return {
    base: process.env.DESKTOP_BUILD === 'true' ? './' : (process.env.VITE_BASE_PATH || '/'),
    plugins: [
      react(),
      tailwindcss(),
      // Serve pdf.js assets in Vite dev mode without bundling them into production dist/
      {
        name: 'marklite-pdfjs-dev-server',
        configureServer(server) {
          server.middlewares.use('/pdfjs/', (req, res, next) => {
            const relUrl = (req.url || '').split('?')[0].replace(/^\/+/, '');
            if (relUrl.includes('..')) return next();
            const fullPath = path.join(pdfJsRoot, relUrl);
            if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
              return next();
            }
            if (fullPath.endsWith('.wasm')) {
              res.setHeader('Content-Type', 'application/wasm');
            } else if (fullPath.endsWith('.js') || fullPath.endsWith('.mjs')) {
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            } else if (fullPath.endsWith('.bcmap')) {
              res.setHeader('Content-Type', 'application/octet-stream');
            }
            fs.createReadStream(fullPath).pipe(res);
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          // For Web / AI Studio builds (not <2MB DESKTOP_BUILD), bundle local pdfjs runtime
          // into dist/pdfjs so PDF preview works offline & in sandboxed iframes without CDN 404s.
          if (process.env.DESKTOP_BUILD !== 'true' && fs.existsSync(distDir) && fs.existsSync(pdfJsRoot)) {
            const distPdfJs = path.resolve(distDir, 'pdfjs');
            fs.mkdirSync(path.join(distPdfJs, 'build'), {recursive: true});
            for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
              const srcFile = path.join(pdfJsRoot, 'build', file);
              if (fs.existsSync(srcFile)) {
                fs.copyFileSync(srcFile, path.join(distPdfJs, 'build', file));
              }
            }
            for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
              const srcSub = path.join(pdfJsRoot, dir);
              if (fs.existsSync(srcSub)) {
                fs.cpSync(srcSub, path.join(distPdfJs, dir), {recursive: true, force: true});
              }
            }
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'fflate'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
