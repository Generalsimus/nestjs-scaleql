import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { stops } from '../src/demos/request-path.stops.ts';
import { readExample } from './code-from-file.ts';

const content = resolve(import.meta.dirname, '../content');

/** Serves every page as plain Markdown too, at its own address plus ".md". */
export function markdownPages(): Plugin {
  return {
    name: 'markdown-pages',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0].replace(/^\/|\.md$/g, '');
        const isPage = globSync('**/*.mdx', { cwd: content }).includes(
          `${path}.mdx`,
        );
        if (!request.url?.includes('.md') || !isPage) return next();
        response.setHeader('content-type', 'text/markdown; charset=utf-8');
        response.end(toMarkdown(`${path}.mdx`));
      });
    },
    generateBundle() {
      for (const file of globSync('**/*.mdx', { cwd: content })) {
        this.emitFile({
          type: 'asset',
          fileName: file.replace(/x$/, ''),
          source: toMarkdown(file),
        });
      }
    },
  };
}

/** Inserts the samples and replaces the components that only work on the site. */
function toMarkdown(file: string): string {
  const path = stops.map(
    ({ name, text }, i) => `${i + 1}. **${name}:** ${text}`,
  );
  return readFileSync(resolve(content, file), 'utf8')
    .replace(/^---[\s\S]*?---\n+/, '')
    .replace(
      /^```(\w+) file=(\S+).*\n```/gm,
      (_, language: string, source: string) =>
        `\`\`\`${language}\n${readExample(source)}\n\`\`\``,
    )
    .replace(/^<RequestPath \/>/m, path.join('\n'))
    .replace(/^<Callout[^>]*title="([^"]+)"[^>]*>/gm, '**$1**')
    .replace(/^<\/?[A-Z][^>]*>\n+/gm, '');
}
