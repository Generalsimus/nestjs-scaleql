export const site = {
  name: 'ScaleQL',
  packageName: 'nestjs-scaleql',
  title: 'ScaleQL: batching and Redis caching for NestJS GraphQL',
  description:
    'Batching, caching and relations for NestJS GraphQL, shared across all your servers with Redis. One resolver call answers many requests.',
  repository: 'https://github.com/Generalsimus/nestjs-scaleql',
  npm: 'https://www.npmjs.com/package/nestjs-scaleql',
  /** Like `https://example.com`. Empty as long as `SITE_URL` is not set. */
  url: import.meta.env.SITE_URL,
};

/** The subfolder the site is in, or nothing. */
export const basename = import.meta.env.BASE_URL.replace(/\/$/, '');

/** Hosts also open a page with a slash or `.html` at the end of its path. */
export function cleanPath(path: string): string {
  return path.replace(/(\/index)?\.html$/, '').replace(/\/+$/, '') || '/';
}
