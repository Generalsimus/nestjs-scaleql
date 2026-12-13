import { useState } from 'react';
import styles from './ItemCacheDemo.module.css';

const BOOKS = [1, 2, 3, 4];
const REQUESTS = [
  [1, 2],
  [2, 3],
  [1, 2, 3, 4],
];

export function ItemCacheDemo() {
  const [cached, setCached] = useState([1, 2]);
  const [message, setMessage] = useState(
    'Books 1 and 2 are in Redis. Choose a request.',
  );

  const ask = (ids: number[]) => {
    const missing = ids.filter((id) => !cached.includes(id));
    setCached([...cached, ...missing]);
    setMessage(
      missing.length > 0
        ? `Your method receives ids: [${missing.join(', ')}]`
        : 'Everything is in Redis. Your method does not run.',
    );
  };

  const empty = () => {
    setCached([]);
    setMessage('The cache is empty again.');
  };

  return (
    <div className={styles.demo}>
      <div className={styles.requests}>
        {REQUESTS.map((ids) => (
          <button key={ids.join()} type="button" onClick={() => ask(ids)}>
            ids: [{ids.join(', ')}]
          </button>
        ))}
        <button type="button" className={styles.empty} onClick={empty}>
          Empty cache
        </button>
      </div>
      <div className={styles.redis}>
        <span>In Redis</span>
        {BOOKS.map((id) => (
          <i key={id} className={cached.includes(id) ? styles.on : undefined}>
            {id}
          </i>
        ))}
      </div>
      <p aria-live="polite">{message}</p>
    </div>
  );
}
