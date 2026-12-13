import type { ReactNode } from 'react';
import styles from './Route.module.css';
import { useTrain } from './useTrain.ts';

interface RouteProps {
  children: ReactNode;
  /** The line and the train stop here. */
  lastStation: ReactNode;
}

/**
 * The line of the map goes on down the page, and the features are its stations.
 * The train is the one call that is left. It moves along while you scroll, and
 * colors the line and the stations behind it.
 */
export function Route({ children, lastStation }: RouteProps) {
  const { route, train } = useTrain();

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
      <div className={styles.route} ref={route}>
        <div className={styles.stations}>
          <div className={styles.line} aria-hidden="true" />
          <div className={styles.track} aria-hidden="true">
            <i className={styles.trail} />
            <i className={styles.train} ref={train} />
          </div>
          {children}
        </div>
        {lastStation}
      </div>
    </div>
  );
}
