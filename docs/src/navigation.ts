export interface NavLinkItem {
  text: string;
  path: string;
}

/** The sidebar, and the order of the "next page" links. */
export const navigation: { title: string; links: NavLinkItem[] }[] = [
  {
    title: 'Start here',
    links: [
      { text: 'Introduction', path: '/guide/introduction' },
      { text: 'Quick start', path: '/guide/quick-start' },
      { text: 'How it works', path: '/guide/how-it-works' },
    ],
  },
  {
    title: 'Guides',
    links: [
      { text: 'Batch queries', path: '/guide/queries' },
      { text: 'Batch mutations', path: '/guide/mutations' },
      { text: 'Relations', path: '/guide/relations' },
      { text: 'Request keys', path: '/guide/keys' },
      { text: 'Caching', path: '/guide/caching' },
      { text: 'Clearing the cache', path: '/guide/clearing-cache' },
      { text: 'Users and private data', path: '/guide/users' },
    ],
  },
  {
    title: 'Running it',
    links: [
      { text: 'Going to production', path: '/guide/production' },
      { text: 'Scaling', path: '/guide/scaling' },
      { text: 'When Redis is down', path: '/guide/outages' },
      { text: 'Run without Redis', path: '/guide/memory' },
      { text: 'Tracing', path: '/guide/tracing' },
      { text: 'Troubleshooting', path: '/guide/troubleshooting' },
    ],
  },
  {
    title: 'Reference',
    links: [
      { text: 'BatchModule', path: '/reference/module' },
      { text: '@BatchQuery()', path: '/reference/batch-query' },
      { text: '@BatchMutation()', path: '/reference/batch-mutation' },
      { text: '@Relation()', path: '/reference/relation' },
      { text: 'clearCache()', path: '/reference/clear-cache' },
      { text: 'Types', path: '/reference/types' },
    ],
  },
];

export const allLinks = navigation.flatMap(({ links }) => links);

/** The title of the sidebar group that has this page. */
export function groupOf(path: string): string | undefined {
  return navigation.find(({ links }) =>
    links.some((link) => link.path === path),
  )?.title;
}
