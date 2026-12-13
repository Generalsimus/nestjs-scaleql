import { useEffect, useRef } from 'react';

/**
 * Moves the focus to the content of a new page, as browsers do when the whole
 * page loads. So the keyboard and screen readers continue there.
 */
export function useFocusNewPage(path: string) {
  const previous = useRef(path);
  useEffect(() => {
    if (previous.current === path) return;
    previous.current = path;
    document.getElementById('content')?.focus({ preventScroll: true });
  }, [path]);
}
