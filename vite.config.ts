import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const STANDALONE_ENTRY_FILES = new Set([
  'src/main.tsx',
  'src/components/CommandPaletteModal.tsx',
  'src/components/ImageViewer.tsx',
  'src/components/StandaloneImageViewer.tsx',
  'src/components/StandaloneQuickLauncher.tsx',
  'src/constants/themes.ts',
  'src/utils/hoverScrollbar.ts',
  'src/utils/appUsageStore.ts',
  'src/utils/diskSearch.ts',
  'src/utils/imageProcessor.ts',
  'src/utils/imageStageMath.ts',
  'src/utils/pinyinMatch.ts',
  'src/utils/superLauncherEngine.ts',
]);

const SHARED_CORE_FILES = new Set([
  'src/components/ErrorBoundary.tsx',
  'src/components/FileTypeIcon.tsx',
  'src/components/ThemedIcons.tsx',
  'src/i18n/index.tsx',
  'src/utils/clipboardHistoryStore.ts',
  'src/utils/diaryCodec.ts',
  'src/utils/docBinaryStore.ts',
  'src/utils/docType.ts',
  'src/utils/docxCodec.ts',
  'src/utils/encodingDetect.ts',
  'src/utils/imageStore.ts',
  'src/utils/localFileBridge.ts',
  'src/utils/markdown.ts',
  'src/utils/markdownTableModel.ts',
  'src/utils/multiFormatUtils.ts',
  'src/utils/newFileTemplates.ts',
  'src/utils/safeStorage.ts',
  'src/utils/sheetCodec.ts',
  'src/utils/styleIconEngine.ts',
  'src/utils/styleIcons.ts',
  'src/utils/todoCodec.ts',
  'src/utils/windowsPreviewHandler.ts',
  'src/utils/xmlMini.ts',
]);

export default defineConfig(() => {
  const isDesktopBuild = process.env.DESKTOP_BUILD === 'true';
  const pdfJsRoot = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist');
  const rootPrefix = `${path.resolve(import.meta.dirname).replace(/\\/g, '/')}/`;

  return {
    base: isDesktopBuild ? './' : (process.env.VITE_BASE_PATH || '/'),
    build: isDesktopBuild
      ? {
          modulePreload: { polyfill: false },
          chunkSizeWarningLimit: 1600,
          rolldownOptions: {
            output: {
              // Tauri embeds each dist/ asset with an independent Brotli stream.
              // Keep standalone windows (quick-launcher / image-viewer) isolated for instant cold boot,
              // while consolidating shared runtime & main-editor modules to maximize Brotli dictionary reuse.
              codeSplitting: {
                groups: [
                  {
                    name: 'app-studio',
                    priority: 20,
                    includeDependenciesRecursively: false,
                    test: (id) => {
                      const norm = id.replace(/\\/g, '/');
                      if (!norm.startsWith(rootPrefix)) return false;
                      const rel = norm.slice(rootPrefix.length);
                      if (!rel.startsWith('src/') || rel.endsWith('.css')) return false;
                      return !STANDALONE_ENTRY_FILES.has(rel) && !SHARED_CORE_FILES.has(rel);
                    },
                  },
                  {
                    name: 'shared-core',
                    priority: 15,
                    includeDependenciesRecursively: false,
                    test: (id) => {
                      const norm = id.replace(/\\/g, '/');
                      if (norm.includes('/node_modules/lucide-react/') || norm.includes('/node_modules/fflate/')) {
                        return true;
                      }
                      if (!norm.startsWith(rootPrefix)) return false;
                      const rel = norm.slice(rootPrefix.length);
                      return SHARED_CORE_FILES.has(rel);
                    },
                  },
                ],
              },
            },
          },
        }
      : undefined,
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
