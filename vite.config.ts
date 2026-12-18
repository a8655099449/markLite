import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const pdfJsRoot = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist');
  const pdfWasmFiles = [
    'jbig2.wasm',
    'jbig2_nowasm_fallback.js',
    'openjpeg.wasm',
    'openjpeg_nowasm_fallback.js',
    'qcms_bg.wasm',
  ];

  return {
    base: process.env.DESKTOP_BUILD === 'true' ? './' : '/',
    plugins: [
      react(),
      tailwindcss(),
      // Serve & bundle pdf.js WASM (JBIG2/JPX/QCMS), CMap (CJK), and standard fonts
      {
        name: 'marklite-pdfjs-assets',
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
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(import.meta.dirname, 'dist');
          if (!fs.existsSync(distDir) || !fs.existsSync(pdfJsRoot)) return;

          const wasmSrcDir = path.join(pdfJsRoot, 'wasm');
          const wasmDstDir = path.join(distDir, 'pdfjs', 'wasm');
          if (fs.existsSync(wasmSrcDir)) {
            fs.mkdirSync(wasmDstDir, { recursive: true });
            for (const file of pdfWasmFiles) {
              const src = path.join(wasmSrcDir, file);
              if (fs.existsSync(src)) {
                fs.copyFileSync(src, path.join(wasmDstDir, file));
              }
            }
          }

          for (const sub of ['cmaps', 'standard_fonts']) {
            const src = path.join(pdfJsRoot, sub);
            const dst = path.join(distDir, 'pdfjs', sub);
            if (fs.existsSync(src)) {
              fs.cpSync(src, dst, { recursive: true, force: true });
            }
          }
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
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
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
