import mdx from '@mdx-js/rollup';
import rehypeShiki from '@shikijs/rehype';
import { transformerMetaHighlight } from '@shikijs/transformers';
import extractToc from '@stefanprobst/rehype-extract-toc';
import exportToc from '@stefanprobst/rehype-extract-toc/mdx';
import react from '@vitejs/plugin-react';
import rehypeSlug from 'rehype-slug';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMdxFrontmatter from 'remark-mdx-frontmatter';
import { defineConfig } from 'vite';
import { codeColors } from './plugins/code-colors.ts';
import {
  codeFromFile,
  reloadOnExampleChange,
} from './plugins/code-from-file.ts';
import { markdownPages } from './plugins/markdown-pages.ts';
import { searchIndex } from './plugins/search-index.ts';
import { tableLabels } from './plugins/table-labels.ts';

const siteUrl = (process.env.SITE_URL ?? '').replace(/\/+$/, '');
// Throws when this is not a full address, so a typo never reaches the pages.
const folder = siteUrl && new URL(siteUrl).pathname;

export default defineConfig({
  base: folder.replace(/\/?$/, '/'),
  define: {
    'import.meta.env.SITE_URL': JSON.stringify(siteUrl),
  },
  plugins: [
    {
      enforce: 'pre',
      ...mdx({
        providerImportSource: '@mdx-js/react',
        remarkPlugins: [
          remarkGfm,
          remarkFrontmatter,
          remarkMdxFrontmatter,
          codeFromFile,
        ],
        rehypePlugins: [
          rehypeSlug,
          tableLabels,
          extractToc,
          exportToc,
          [
            rehypeShiki,
            {
              themes: {
                light: 'github-light-high-contrast',
                dark: 'github-dark-high-contrast',
              },
              defaultColor: false,
              colorReplacements: codeColors,
              langs: ['ts', 'js', 'sh', 'graphql', 'json'],
              defaultLanguage: 'text',
              // Ends up as the `title` of the code block.
              parseMetaString: (meta: string) => ({
                title: /title="([^"]+)"/.exec(meta)?.[1],
              }),
              transformers: [transformerMetaHighlight()],
            },
          ],
        ],
      }),
    },
    react(),
    reloadOnExampleChange(),
    searchIndex(),
    markdownPages(),
  ],
  server: { port: 5173 },
});
