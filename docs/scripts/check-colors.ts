// Fails when two colors that are used together are too close to read.
// The limits are from WCAG 2.2: 4.5 for text (we use 5 for our own colors),
// and 3 for lines and signs that a reader has to see.
import { readFile } from 'node:fs/promises';
import { codeColors } from '../plugins/code-colors.ts';

type Colors = Record<string, string>;

const css = await readFile('src/styles/base.css', 'utf8');
const light = colorsIn(':root {');
const dark = { ...light, ...colorsIn("[data-theme='dark'] {") };

const text: [string, string[]][] = [
  [
    'ink',
    ['paper', 'surface', 'raised', 'selected', 'code-inline', 'code-mark'],
  ],
  ['ink', ['tip', 'warning', 'danger']],
  ['text-2', ['paper', 'surface', 'raised', 'selected']],
  ['link', ['paper', 'surface', 'tip', 'warning', 'danger', 'code-inline']],
  ['tip-sign', ['tip']],
  ['warning-sign', ['warning']],
  ['danger-sign', ['danger']],
  ['on-yellow', ['line-yellow']],
];
const signs: [string, string[]][] = [
  ['line-red', ['paper', 'surface']],
  ['line-blue', ['paper', 'surface', 'selected']],
  ['line-green', ['paper', 'surface']],
  ['outline', ['paper', 'surface']],
  ['code-mark-line', ['code-mark']],
];

const problems = [
  ...problemsIn('light', light, codeColors['github-light-high-contrast']),
  ...problemsIn('dark', dark, codeColors['github-dark-high-contrast']),
];
if (problems.length > 0) {
  console.error(`Colors that are hard to read:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log('All colors are easy to read');

function problemsIn(theme: string, colors: Colors, code: Colors): string[] {
  const codePairs = Object.values(code).flatMap((color) =>
    ['surface', 'code-mark'].map((back) => [color, back, 4.5] as const),
  );
  const pairs = [
    ...text.flatMap(([name, backs]) =>
      backs.map((back) => [name, back, 5] as const),
    ),
    ...signs.flatMap(([name, backs]) =>
      backs.map((back) => [name, back, 3] as const),
    ),
    ...codePairs,
  ];
  return pairs.flatMap(([front, back, limit]) => {
    const ratio = contrast(colors[front] ?? front, colors[back]);
    if (ratio >= limit) return [];
    return `  ${theme}: ${front} on ${back} is ${ratio.toFixed(2)}, needs ${limit}`;
  });
}

function colorsIn(selector: string): Colors {
  const start = css.indexOf(selector);
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(
      ([, name, color]) => [name, color],
    ),
  );
}

function contrast(one: string, two: string): number {
  const [dim, bright] = [luminance(one), luminance(two)].sort((a, b) => a - b);
  return (bright + 0.05) / (dim + 0.05);
}

function luminance(color: string): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const value = parseInt(color.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
