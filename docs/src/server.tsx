import { StrictMode } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { App } from './App.tsx';
import { Head } from './Head.tsx';
import { pageInfo } from './page-info.ts';
import { loadPage, pagePaths } from './pages.ts';
import { basename } from './site.ts';

export { navigation } from './navigation.ts';
export { site } from './site.ts';

export const paths = ['/', ...pagePaths];

/** Used by scripts/prerender.mjs to write one HTML file for each page. */
export async function render(path: string) {
  await loadPage(path);
  const info = await pageInfo(path);
  return {
    description: info.description,
    head: renderToStaticMarkup(<Head path={path} info={info} />),
    html: renderToString(
      <StrictMode>
        <StaticRouter basename={basename} location={basename + path}>
          <App />
        </StaticRouter>
      </StrictMode>,
    ),
  };
}
