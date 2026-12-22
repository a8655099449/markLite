import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { installHoverScrollbarObserver } from './utils/hoverScrollbar';

installHoverScrollbarObserver();

const windowMode =
  typeof window !== 'undefined'
    ? (window as unknown as { __MARKLITE_WINDOW_MODE__?: string })
        .__MARKLITE_WINDOW_MODE__ ||
      new URLSearchParams(window.location.search).get('mode') ||
      'editor'
    : 'editor';

const RootView =
  windowMode === 'image-viewer'
    ? lazy(() => import('./components/StandaloneImageViewer'))
    : windowMode === 'quick-launcher'
      ? lazy(() => import('./components/StandaloneQuickLauncher'))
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
