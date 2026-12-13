/** Positions on the map. It is drawn sideways, and downwards for phones. */
export const wide = {
  viewBox: '0 0 1080 300',
  lines: ['M60 50H340L426 136H560', 'M60 150H560', 'M60 250H340L426 164H560'],
  out: 'M560 150H1000',
  servers: [
    { x: 60, y: 50 },
    { x: 60, y: 150 },
    { x: 60, y: 250 },
  ],
  serverLabelY: -24,
  redis: { x: 536, y: 112, width: 48, height: 76 },
  redisLabel: { x: 560, y: 222, textAnchor: 'middle' },
  method: { x: 1000, y: 150 },
  methodLabel: { x: 1000, y: 112, textAnchor: 'middle' },
  // The line leaves the map here and runs down the page.
  exit: { x1: 1000, y1: 170, x2: 1000, y2: 300 },
} as const;

export const tall = {
  viewBox: '0 0 360 520',
  lines: ['M60 60V150L166 256V310', 'M180 60V310', 'M300 60V150L194 256V310'],
  out: 'M180 310V460',
  servers: [
    { x: 60, y: 60 },
    { x: 180, y: 60 },
    { x: 300, y: 60 },
  ],
  serverLabelY: -28,
  redis: { x: 142, y: 288, width: 76, height: 44 },
  redisLabel: { x: 234, y: 316, textAnchor: 'start' },
  method: { x: 180, y: 460 },
  methodLabel: { x: 180, y: 508, textAnchor: 'middle' },
  exit: undefined,
} as const;

export type MapLayout = typeof wide | typeof tall;
