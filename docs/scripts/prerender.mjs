// Writes the finished HTML of every page, so the site opens fast, works with
// search engines and can be hosted anywhere. Also writes robots.txt and
// sitemap.xml for search engines, and llms.txt for AI tools.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { navigation, paths, render, site } from '../dist-server/server.js';

const template = await readFile('dist/index.html', 'utf8');

async function writePage(path, file) {
  const { description, head, html } = await render(path);
  const page = template
    .replace('<title>ScaleQL</title>', () => head)
    .replace('<!--app-->', () => html);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, page);
  return description;
}

const descriptions = new Map();
for (const path of paths) {
  const file = path === '/' ? 'dist/index.html' : `dist${path}.html`;
  descriptions.set(path, await writePage(path, file));
}
await writePage('/404', 'dist/404.html');

const sections = navigation.map(({ title, links }) => {
  const lines = links.map(
    ({ text, path }) =>
      `- [${text}](${site.url}${path}.md): ${descriptions.get(path)}`,
  );
  return `## ${title}\n\n${lines.join('\n')}`;
});
await writeFile(
  'dist/llms.txt',
  `# ${site.name}\n\n> ${site.description}\n\n${sections.join('\n\n')}\n`,
);

const robots = ['User-agent: *', 'Allow: /'];
if (site.url) {
  robots.push('', `Sitemap: ${site.url}/sitemap.xml`);
  const urls = paths.map(
    (path) => `  <url><loc>${site.url}${path}</loc></url>`,
  );
  await writeFile(
    'dist/sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`,
  );
}
await writeFile('dist/robots.txt', `${robots.join('\n')}\n`);

await rm('dist-server', { recursive: true });
console.log(`Wrote ${paths.length} pages`);
if (!site.url) {
  console.log('SITE_URL is not set: no canonical links, sitemap or image tags');
}
