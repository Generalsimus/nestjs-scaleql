import { stops } from './request-path.stops.ts';
import styles from './RequestPath.module.css';

export function RequestPath() {
  return (
    <ol className={styles.path}>
      {stops.map(({ name, text }) => (
        <li key={name}>
          <strong>{name}</strong>
          <span>{text}</span>
        </li>
      ))}
    </ol>
  );
}
