import type { ReactNode } from 'react';
import styles from './Route.module.css';

interface RouteProps {
  children: ReactNode;
  /** The line and the train stop here. */
  lastStation: ReactNode;
}

/**
 * The line of the map goes on down the page, and the features are its stations.
 * The train is the one call that is left. It moves along while you scroll.
 */
export function Route({ children, lastStation }: RouteProps) {
  return (
    <div>
      <svg
        viewBox="0 0 1080 120"
        preserveAspectRatio="none"
        className={styles.turn}
        aria-hidden="true"
      >
        <path d="M1000 -160V30L962 66H58L20 102V120" />
      </svg>
      <div className={styles.route}>
        <div className={styles.stations}>
          <div className={styles.line} aria-hidden="true" />
          <div className={styles.track} aria-hidden="true">
            <i className={styles.train} />
          </div>
          {children}
        </div>
        {lastStation}
      </div>
    </div>
  );
}
