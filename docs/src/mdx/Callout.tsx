import type { ReactNode } from 'react';
import { Icon } from '../icons.tsx';
import styles from './Callout.module.css';

interface CalloutProps {
  kind: 'tip' | 'warning' | 'danger';
  title: string;
  children: ReactNode;
}

export function Callout({ kind, title, children }: CalloutProps) {
  return (
    <div role="note" className={`${styles.callout} ${styles[kind]}`}>
      <strong>
        {/* A shape for each kind, for readers who can't tell colors apart. */}
        <Icon name={kind} />
        {title}
      </strong>
      {children}
    </div>
  );
}
