import { useEffect } from 'react';

let activeListeners = 0;

function syncTabVisibilityClass() {
  if (typeof document === 'undefined') return;
  const hidden = document.visibilityState === 'hidden';
  document.documentElement.classList.toggle('hq-seasonal-paused', hidden);
}

/**
 * Keeps a single shared `visibilitychange` listener while any seasonal animation
 * is mounted, pausing all CSS animations immediately when the browser tab is hidden.
 */
export function useSeasonalTabVisibilityPause(): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    activeListeners += 1;
    syncTabVisibilityClass();

    const handleChange = () => syncTabVisibilityClass();
    document.addEventListener('visibilitychange', handleChange);

    return () => {
      document.removeEventListener('visibilitychange', handleChange);
      activeListeners = Math.max(0, activeListeners - 1);
      if (activeListeners === 0) {
        document.documentElement.classList.remove('hq-seasonal-paused');
      }
    };
  }, []);
}
