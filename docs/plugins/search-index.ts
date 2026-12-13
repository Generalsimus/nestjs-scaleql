import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import GithubSlugger from 'github-slugger';
import type { Plugin } from 'vite';

const content = resolve(import.meta.dirname, '../content');
const VIRTUAL = 'virtual:search-index';

/** A part of a page, from one heading to the next. */
export interface SearchSection {
  /** Path with anchor, also the id. */
  id: string;
  page: string;
  heading: string;
  text: string;
}

/** Makes `import sections from 'virtual:search-index'` work. */
export function searchIndex(): Plugin {
  return {
    name: 'search-index',
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : undefined),
    load(id) {
      if (id !== `\0${VIRTUAL}`) return;
      const files = globSync('**/*.mdx', { cwd: content });
      files.forEach((file) => this.addWatchFile(resolve(content, file)));
      return `export default ${JSON.stringify(files.flatMap(toSections))}`;
    },
  };
}

function toSections(file: string): SearchSection[] {
  const path = `/${file.replace(/\.mdx$/, '')}`;
  const source = readFileSync(resolve(content, file), 'utf8')
    .replace(/^---[\s\S]*?---\n/, '')
    .replace(/```[\s\S]*?```/g, '');
  const slugger = new GithubSlugger();
  let page = '';

  return source
    .split(/^(?=#{1,3} )/m)
    .filter((part) => part.startsWith('#'))
    .map((part) => {
      const [first, ...rest] = part.split('\n');
      const heading = toText(first.replace(/^#+ /, ''));
      const slug = slugger.slug(heading);
      const isTitle = first.startsWith('# ');
      if (isTitle) page = heading;
      return {
        id: isTitle ? path : `${path}#${slug}`,
        page,
        heading,
        text: toText(rest.join(' ')),
      };
    });
}

/** Removes the parts of Markdown that readers don't see. */
function toText(markdown: string): string {
  return markdown
    .replace(/<Callout[^>]*title="([^"]+)"[^>]*>/g, '$1. ')
    .replace(/<\/?[A-Z][^>]*>/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\|(\s*-+\s*\|)+/g, ' ')
    .replace(/[`*|\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
