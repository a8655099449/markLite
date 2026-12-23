import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { installHoverScrollbarObserver } from './utils/hoverScrollbar';
import { applyThemeToDocument, getThemeById } from './constants/themes';
import type { ThemeId } from './types/editor';

installHoverScrollbarObserver();

const windowMode =
  typeof window !== 'undefined'
    ? (window as unknown as { __MARKLITE_WINDOW_MODE__?: string })
        .__MARKLITE_WINDOW_MODE__ ||
      new URLSearchParams(window.location.search).get('mode') ||
      'editor'
    : 'editor';

if (windowMode === 'quick-launcher' && typeof window !== 'undefined') {
  try {
    const raw =
      window.localStorage.getItem('marklite:theme') ||
      window.localStorage.getItem('marklite-settings-v2');
    let themeId: ThemeId = 'pure';
    if (raw) {
      if (raw.startsWith('{')) {
        const parsed = JSON.parse(raw) as { theme?: ThemeId };
        if (parsed.theme) themeId = parsed.theme;
      } else {
        themeId = raw as ThemeId;
      }
    }
    applyThemeToDocument(getThemeById(themeId));
  } catch {
    // ignore
  }
}

const quickLauncherModulePromise =
  windowMode === 'quick-launcher'
    ? import('./components/StandaloneQuickLauncher')
    : null;

const RootView =
  windowMode === 'image-viewer'
    ? lazy(() => import('./components/StandaloneImageViewer'))
    : windowMode === 'quick-launcher'
      ? lazy(() => quickLauncherModulePromise!)
      : lazy(() => import('./App.tsx'));

createRoot(document.getElementById('root')!).render(
  <Suspense
    fallback={
      windowMode === 'quick-launcher' ? (
        <div className="h-screen w-screen bg-surface" />
      ) : (
        <div className="h-screen w-screen flex items-center justify-center bg-canvas text-xs text-ink-muted">
          加载中…
        </div>
      )
    }
  >
    <RootView />
  </Suspense>
);
