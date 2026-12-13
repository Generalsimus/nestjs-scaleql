import { useEffect, useRef } from 'react';
import { type MapLayout, tall, wide } from './batch-map.layouts.ts';
import styles from './BatchMap.module.css';
import { useBatchSimulation } from './useBatchSimulation.ts';

const LINE_COLORS = ['--line-red', '--line-blue', '--line-green'];

export function BatchMap() {
  const { trains, waiting, message, send } = useBatchSimulation();
  const root = useRef<HTMLDivElement>(null);

  // Both maps are in the page and CSS shows one, so the finished HTML is right
  // for every screen.
  const sendOnVisibleMap = (count: number) => {
    const svg = [...root.current!.querySelectorAll('svg')].find(
      (map) => map.getBoundingClientRect().width > 0,
    );
    const paths = [...(svg?.querySelectorAll('path') ?? [])];
    const out = paths.pop();
    if (out) send(paths, out, count);
  };

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        sendOnVisibleMap(12);
      },
      { threshold: 0.4 },
    );
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);

  const renderMap = (layout: MapLayout, className: string) => (
    <svg
      viewBox={layout.viewBox}
      className={className}
      role="img"
      aria-label="Requests from three servers meet in Redis and continue to your method as one batch."
    >
      {layout.lines.map((line, index) => (
        <path
          key={line}
          d={line}
          className={styles.line}
          style={{ stroke: `var(${LINE_COLORS[index]})` }}
        />
      ))}
      <path d={layout.out} className={styles.line} />
      {layout.exit && <line {...layout.exit} className={styles.line} />}

      {layout.servers.map(({ x, y }, index) => (
        <g key={index}>
          <circle cx={x} cy={y} r="12" className={styles.station} />
          <text x={x} y={y + layout.serverLabelY} textAnchor="middle">
            Server {index + 1}
          </text>
        </g>
      ))}
      <rect {...layout.redis} rx="22" className={styles.station} />
      <text {...layout.redisLabel}>Redis</text>
      <circle
        cx={layout.method.x}
        cy={layout.method.y}
        r="20"
        className={styles.station}
      />
      <text {...layout.methodLabel}>Your method</text>

      {trains.map(
        ({ id, book, position }) =>
          position && (
            <g
              key={id}
              className={styles.train}
              transform={`translate(${position.x} ${position.y})`}
            >
              <circle r="14" />
              <text y="6" textAnchor="middle">
                {book}
              </text>
            </g>
          ),
      )}
    </svg>
  );

  return (
    <div ref={root}>
      {renderMap(wide, styles.wide)}
      {renderMap(tall, styles.tall)}
      <div className={styles.panel}>
        <div className={styles.buttons}>
          <button
            type="button"
            className={styles.main}
            onClick={() => sendOnVisibleMap(12)}
          >
            Send 12 requests
          </button>
          <button type="button" onClick={() => sendOnVisibleMap(1)}>
            Send one
          </button>
        </div>
        <div className={styles.state}>
          <strong aria-live="polite">{message}</strong>
          <span>
            {waiting.size > 0
              ? `Waiting in Redis: ${[...waiting]
                  .map(([book, count]) => `book ${book} × ${count}`)
                  .join(', ')}`
              : 'Slowed down for you. A real batch waits 20 ms by default.'}
          </span>
        </div>
      </div>
    </div>
  );
}
