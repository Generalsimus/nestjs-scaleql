import { useEffect, useRef } from 'react';

/** Marks every station that the train has reached with `data-passed`. */
export function useTrain() {
  const route = useRef<HTMLDivElement>(null);
  const train = useRef<HTMLElement>(null);

  useEffect(() => {
    const update = () => {
      if (!route.current || !train.current) return;
      const middle = (element: Element) => {
        const { top, height } = element.getBoundingClientRect();
        return top + height / 2;
      };
      const trainAt = middle(train.current);
      for (const sign of route.current.querySelectorAll('[data-sign]')) {
        // One pixel more, because positions are rounded.
        sign.toggleAttribute('data-passed', middle(sign) <= trainAt + 1);
      }
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return { route, train };
}
