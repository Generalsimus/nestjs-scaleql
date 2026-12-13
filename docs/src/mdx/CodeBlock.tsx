import { type ComponentProps, useRef } from 'react';
import { Icon } from '../icons.tsx';
import { useCopy } from '../useCopy.ts';
import styles from './CodeBlock.module.css';

export function CodeBlock({ title, ...props }: ComponentProps<'pre'>) {
  const pre = useRef<HTMLPreElement>(null);
  const { copied, copy } = useCopy(() => pre.current?.textContent ?? '');

  return (
    <figure className={styles.block}>
      {title && <figcaption>{title}</figcaption>}
      <pre ref={pre} {...props} />
      <button
        type="button"
        aria-label={copied ? 'Copied' : 'Copy code'}
        onClick={copy}
      >
        <Icon name={copied ? 'check' : 'copy'} />
      </button>
    </figure>
  );
}
