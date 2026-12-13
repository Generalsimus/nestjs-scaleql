import { MDXProvider } from '@mdx-js/react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon } from '../icons.tsx';
import { CodeBlock } from '../mdx/CodeBlock.tsx';
import styles from './Station.module.css';

interface StationProps {
  id?: string;
  title: string;
  children: ReactNode;
  visual: ReactNode;
  link?: { text: string; path: string };
}

export function Station(props: StationProps) {
  const { id, title, children, visual, link } = props;

  return (
    <section id={id} className={styles.station}>
      <i className={styles.sign} data-sign aria-hidden="true" />
      <div className={styles.text}>
        <h2>{title}</h2>
        <p>{children}</p>
        {link && (
          <Link to={link.path}>
            {link.text} <Icon name="arrow" />
          </Link>
        )}
      </div>
      <div className={styles.visual}>
        <MDXProvider components={{ pre: CodeBlock }}>{visual}</MDXProvider>
      </div>
    </section>
  );
}
