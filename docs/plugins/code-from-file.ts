import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { visit } from 'unist-util-visit';
import type { Plugin } from 'vite';

const examples = resolve(import.meta.dirname, '../examples');

/**
 * Remark plugin: fills an empty code block with a checked sample.
 * Leaves out what is between `// #hide` and `// #show`, which only the type check
 * needs. "file=users.ts" takes the whole file, "file=users.ts#module" one region.
 */
export function codeFromFile() {
  return (tree: Parameters<typeof visit>[0]) => {
    visit(tree, 'code', (node: { meta?: string | null; value: string }) => {
      const source = /file=(\S+)/.exec(node.meta ?? '')?.[1];
      if (source) node.value = readExample(source);
    });
  };
}

export function readExample(source: string): string {
  const [file, region] = source.split('#');
  const code = readFileSync(resolve(examples, file), 'utf8').trim();
  return region ? cutRegion(code, region, source) : code;
}

function cutRegion(code: string, region: string, source: string): string {
  const lines = code.split('\n');
  const find = (marker: string) =>
    lines.findIndex((line) => line.trim() === `// ${marker} ${region}`);
  const [start, end] = [find('#region'), find('#endregion')];
  if (start < 0 || end < 0) throw new Error(`No region for ${source}`);

  let isHidden = false;
  const found = lines
    .slice(start + 1, end)
    .filter((line) => {
      if (line.trim() === '// #hide') isHidden = true;
      const isShown = !isHidden;
      if (line.trim() === '// #show') isHidden = false;
      return isShown;
    })
    .filter((line) => !/^\s*\/\/ #(end)?region /.test(line));
  const indents = found
    .filter((line) => line.trim())
    .map((line) => line.length - line.trimStart().length);
  const indent = Math.min(...indents);
  return found.map((line) => line.slice(indent)).join('\n');
}

/** Pages don't import the samples, so Vite has to be told about a change. */
export function reloadOnExampleChange(): Plugin {
  return {
    name: 'reload-on-example-change',
    configureServer(server) {
      server.watcher.on('change', (file) => {
        if (!file.startsWith(examples)) return;
        server.moduleGraph.invalidateAll();
        server.ws.send({ type: 'full-reload' });
      });
    },
  };
}
