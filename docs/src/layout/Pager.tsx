import { Link } from 'react-router';
import { allLinks } from '../navigation.ts';
import styles from './Pager.module.css';

export function Pager({ path }: { path: string }) {
  const index = allLinks.findIndex((link) => link.path === path);
  const previous = allLinks[index - 1];
  const next = allLinks[index + 1];

  return (
    <nav aria-label="Previous and next page" className={styles.pager}>
      {previous && (
        <Link to={previous.path}>
          <span>Previous</span>←&nbsp;{previous.text}
        </Link>
      )}
      {next && (
        <Link to={next.path} className={styles.next}>
          <span>Next</span>
          {next.text}&nbsp;→
        </Link>
      )}
    </nav>
  );
}
