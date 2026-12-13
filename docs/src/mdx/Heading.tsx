import type { ComponentProps } from 'react';
import styles from './Heading.module.css';

type HeadingProps = ComponentProps<'h2'>;

export function SectionHeading({ id, children }: HeadingProps) {
  return (
    <h2 id={id} className={styles.heading}>
      {children}
      <AnchorLink id={id} />
    </h2>
  );
}

export function SubHeading({ id, children }: HeadingProps) {
  return (
    <h3 id={id} className={styles.heading}>
      {children}
      <AnchorLink id={id} />
    </h3>
  );
}

/** Gives the reader an address of this section to share. */
function AnchorLink({ id }: { id?: string }) {
  return (
    <a href={`#${id}`} aria-label="Link to this section">
      #
    </a>
  );
}
