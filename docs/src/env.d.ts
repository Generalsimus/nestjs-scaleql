interface ImportMetaEnv {
  /** Set in vite.config.ts. */
  readonly SITE_URL: string;
}

declare module 'virtual:search-index' {
  const sections: import('../plugins/search-index.ts').SearchSection[];
  export default sections;
}

declare module '*.mdx' {
  import type { ComponentType } from 'react';
  import type { TocEntry } from './pages.ts';

  export const frontmatter: { title: string; description: string };
  export const tableOfContents: TocEntry[];
  const Content: ComponentType;
  export default Content;
}
