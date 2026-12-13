import { Icon } from '../icons.tsx';
import { publicFile } from '../public-file.ts';
import { useCopy } from '../useCopy.ts';
import styles from './CopyPageButton.module.css';

/** Gives the page as Markdown, for notes and AI tools. */
export function CopyPageButton({ path }: { path: string }) {
  const { copied, copy } = useCopy(async () => {
    const response = await fetch(publicFile(`${path.slice(1)}.md`));
    return response.text();
  });

  return (
    <button type="button" className={styles.button} onClick={copy}>
      <Icon name={copied ? 'check' : 'copy'} />
      <span aria-live="polite">{copied ? 'Copied' : 'Copy page'}</span>
    </button>
  );
}
