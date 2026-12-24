import { useEffect } from 'react';

let activeListeners = 0;

function setSeasonalPaused(paused: boolean) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('hq-seasonal-paused', paused);
}

function syncTabVisibilityClass() {
  if (typeof document === 'undefined') return;
  setSeasonalPaused(document.visibilityState === 'hidden');
}

/**
 * Keeps a single shared visibility + Safari bfcache (`pagehide`/`pageshow`) listener
 * while any seasonal animation is mounted, pausing all CSS animations immediately
 * when the browser tab is hidden or backgrounded on macOS / iOS / iPadOS Safari.
 */
export function useSeasonalTabVisibilityPause(): void {
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    activeListeners += 1;
    syncTabVisibilityClass();

    const handleVisibility = () => syncTabVisibilityClass();
    const handlePageHide = () => setSeasonalPaused(true);
    const handlePageShow = () => syncTabVisibilityClass();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      activeListeners = Math.max(0, activeListeners - 1);
      if (activeListeners === 0) {
        setSeasonalPaused(false);
      }
    };
  }, []);
}
