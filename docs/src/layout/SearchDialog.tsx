import type MiniSearch from 'minisearch';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { SearchSection } from '../../plugins/search-index.ts';
import styles from './SearchDialog.module.css';

type Result = Pick<SearchSection, 'id' | 'page' | 'heading' | 'text'>;

let engine: Promise<MiniSearch<SearchSection>> | undefined;

/** Loads the search only when somebody uses it. */
function loadEngine() {
  engine ??= Promise.all([
    import('minisearch'),
    import('virtual:search-index'),
  ]).then(([{ default: Engine }, { default: sections }]) => {
    const search = new Engine<SearchSection>({
      fields: ['heading', 'page', 'text'],
      storeFields: ['page', 'heading', 'text'],
      searchOptions: {
        boost: { heading: 4, page: 2 },
        prefix: true,
        fuzzy: 0.15,
        combineWith: 'AND',
      },
    });
    search.addAll(sections);
    return search;
  });
  return engine;
}

export function SearchDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    dialog.current?.showModal();
    void loadEngine();
  }, []);

  useEffect(() => {
    let current = true;
    void loadEngine().then((search) => {
      if (!current) return;
      setResults(search.search(query).slice(0, 8) as unknown as Result[]);
      setSelected(0);
    });
    return () => {
      current = false;
    };
  }, [query]);

  const open = (result: Result | undefined) => {
    if (!result) return;
    onClose();
    void navigate(result.id);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && results.length > 0) {
      event.preventDefault();
      setSelected((selected + step + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      open(results[selected]);
    }
  };

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-label="Search the documentation"
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && onClose()}
      onKeyDown={onKeyDown}
    >
      <div className={styles.content}>
        <input
          autoFocus
          type="search"
          placeholder="Search the documentation"
          aria-label="Search the documentation"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ul>
          {results.map((result, index) => (
            <li key={result.id}>
              <button
                type="button"
                aria-current={index === selected || undefined}
                onMouseMove={() => setSelected(index)}
                onClick={() => open(result)}
              >
                <strong>{result.heading}</strong>
                {result.page !== result.heading && <em>{result.page}</em>}
                <span>{result.text}</span>
              </button>
            </li>
          ))}
        </ul>
        {query && results.length === 0 && (
          <p>Nothing found for “{query}”. Try a shorter word.</p>
        )}
      </div>
    </dialog>
  );
}
