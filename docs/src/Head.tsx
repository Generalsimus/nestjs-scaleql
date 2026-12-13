import { allLinks } from './navigation.ts';
import type { PageInfo } from './page-info.ts';
import { site } from './site.ts';

interface HeadProps {
  path: string;
  info: PageInfo;
}

/** The tags for search engines and link previews. Only the build uses them. */
export function Head({ path, info: { title, description, url } }: HeadProps) {
  return (
    <>
      <title>{title}</title>
      <meta name="description" content={description} />
      {path === '/404' && <meta name="robots" content="noindex" />}
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content={site.name} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      {url && <AddressTags path={path} url={url} />}
    </>
  );
}

/** These only work with full addresses, so they need a domain. */
function AddressTags({ path, url }: { path: string; url: string }) {
  const data = JSON.stringify(structuredData(path, url));

  return (
    <>
      <link rel="canonical" href={url} />
      <meta property="og:url" content={url} />
      <meta property="og:image" content={`${site.url}/social.png`} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta
        property="og:image:alt"
        content="Three lines from three servers meet in Redis and continue to your method as one line."
      />
      <meta name="twitter:card" content="summary_large_image" />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: data.replaceAll('<', '\\u003c') }}
      />
    </>
  );
}

/** The site name and the path that Google shows above a result. */
function structuredData(path: string, url: string) {
  const home = `${site.url}/`;
  if (path === '/') {
    return {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: site.name,
      alternateName: site.packageName,
      url: home,
    };
  }
  const steps = [
    { name: site.name, item: home },
    { name: allLinks.find((link) => link.path === path)?.text, item: url },
  ];
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: steps.map((step, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      ...step,
    })),
  };
}
