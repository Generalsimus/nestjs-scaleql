import { loadPage } from './pages.ts';
import { site } from './site.ts';

/** What search engines and link previews show for a page. */
export interface PageInfo {
  title: string;
  description: string;
  /** The one address to show. Empty without a domain, or without a page. */
  url: string;
}

export async function pageInfo(path: string): Promise<PageInfo> {
  const url = site.url && site.url + path;
  if (path === '/') {
    return { title: site.title, description: site.description, url };
  }

  const page = await loadPage(path);
  if (!page) {
    return {
      title: `Page not found | ${site.name}`,
      description: site.description,
      url: '',
    };
  }
  const { title, description } = page.frontmatter;
  return { title: `${title} | ${site.name}`, description, url };
}
