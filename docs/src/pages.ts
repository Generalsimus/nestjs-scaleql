import { type ComponentType, use } from 'react';

export interface TocEntry {
  value: string;
  id?: string;
  depth: number;
  children?: TocEntry[];
}

export interface Page {
  default: ComponentType;
  frontmatter: { title: string; description: string };
  tableOfContents: TocEntry[];
}

// Each page is a file of its own, loaded when somebody opens it.
const files = import.meta.glob<Page>('../content/**/*.mdx');
const promises = new Map<string, Promise<Page>>();

export const pagePaths = Object.keys(files).map(toPath);

/** Returns undefined when there is no such page. */
export function loadPage(path: string): Promise<Page> | undefined {
  const load = files[`../content${path}.mdx`];
  if (!load) return undefined;
  const known = promises.get(path);
  if (known) return known;

  const promise = load().then(
    (page) => {
      // Tells React that it can use the page at once, without a loading state.
      Object.assign(promise, { status: 'fulfilled', value: page });
      return page;
    },
    (error: unknown) => {
      // The next try loads it again.
      promises.delete(path);
      throw error;
    },
  );
  promises.set(path, promise);
  return promise;
}

/** Suspends while the page loads. */
export function usePage(path: string): Page | undefined {
  const promise = loadPage(path);
  // After an update of the site, the files of the old version are gone. The
  // address is already the new one, so this opens the page in the new version.
  promise?.catch(() => location.reload());
  return promise && use(promise);
}

function toPath(file: string): string {
  return file.replace('../content', '').replace('.mdx', '');
}
