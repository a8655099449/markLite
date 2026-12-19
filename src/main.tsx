import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

const isStandaloneImageViewer =
  typeof window !== 'undefined' &&
  ((window as unknown as { __MARKLITE_WINDOW_MODE__?: string })
    .__MARKLITE_WINDOW_MODE__ === 'image-viewer' ||
    new URLSearchParams(window.location.search).get('mode') === 'image-viewer');

const RootView = isStandaloneImageViewer
  ? lazy(() => import('./components/StandaloneImageViewer'))
  : lazy(() => import('./App.tsx'));

createRoot(document.getElementById('root')!).render(
  <Suspense
    fallback={
      <div className="h-screen w-screen flex items-center justify-center bg-canvas text-xs text-ink-muted">
        加载中…
      </div>
    }
  >
    <RootView />
  </Suspense>
);
