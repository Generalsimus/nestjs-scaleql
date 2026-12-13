import { site } from '../site.ts';
import styles from './EditPageLink.module.css';

export function EditPageLink({ path }: { path: string }) {
  return (
    <a
      className={styles.link}
      href={`${site.repository}/edit/main/docs/content${path}.mdx`}
    >
      Edit this page on GitHub
    </a>
  );
}
