import { useEffect } from 'react';
import { loadPage } from './pages.ts';
import { basename, cleanPath } from './site.ts';

/** Loads a page as soon as the reader points at a link to it. */
export function usePreload() {
  useEffect(() => {
    const preload = ({ target }: Event) => {
      const link = target instanceof Element && target.closest('a');
      if (!link || link.origin !== location.origin) return;
      const path = cleanPath(link.pathname.slice(basename.length));
      // If it fails, the click tries again.
      loadPage(path)?.catch(() => undefined);
    };
    document.addEventListener('pointerover', preload);
    document.addEventListener('focusin', preload);
    return () => {
      document.removeEventListener('pointerover', preload);
      document.removeEventListener('focusin', preload);
    };
  }, []);
}
