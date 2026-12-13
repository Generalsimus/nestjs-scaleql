import { useEffect, useRef, useState } from 'react';
import type { TocEntry } from '../pages.ts';
import styles from './TableOfContents.module.css';

export function TableOfContents({ entries }: { entries: TocEntry[] }) {
  const headings = headingsOf(entries);
  const active = useActiveHeading(headings);
  if (headings.length < 2) return null;

  return (
    <nav aria-labelledby="toc-title" className={styles.toc}>
      <h2 id="toc-title">On this page</h2>
      <Headings headings={headings} active={active} />
    </nav>
  );
}

/** The same list for screens without room beside the text. */
export function FoldedTableOfContents({ entries }: { entries: TocEntry[] }) {
  const details = useRef<HTMLDetailsElement>(null);
  const headings = headingsOf(entries);
  if (headings.length < 2) return null;

  const close = () => {
    if (details.current) details.current.open = false;
  };

  return (
    <details ref={details} className={styles.folded}>
      <summary>On this page</summary>
      <nav aria-label="On this page" className={styles.toc}>
        <Headings headings={headings} onOpen={close} />
      </nav>
    </details>
  );
}

interface HeadingsProps {
  headings: TocEntry[];
  active?: string;
  onOpen?: () => void;
}

function Headings({ headings, active, onOpen }: HeadingsProps) {
  return (
    <ul>
      {headings.map(({ id, value, depth }) => (
        <li key={id} className={depth > 2 ? styles.deep : undefined}>
          <a
            href={`#${id}`}
            aria-current={id === active || undefined}
            onClick={onOpen}
          >
            {value}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Everything below the page title. */
function headingsOf(entries: TocEntry[]): TocEntry[] {
  return entries
    .flatMap(({ children }) => children ?? [])
    .flatMap((entry) => [entry, ...(entry.children ?? [])]);
}

/** The last heading that was scrolled past. */
function useActiveHeading(headings: TocEntry[]): string | undefined {
  const [active, setActive] = useState<string>();

  useEffect(() => {
    const update = () => {
      const passed = headings.filter(
        ({ id }) =>
          (document.getElementById(id ?? '')?.getBoundingClientRect().top ??
            Infinity) < 140,
      );
      setActive(passed.at(-1)?.id);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
    // The headings of a page never change; another page gets another component.
  }, []);

  return active;
}
