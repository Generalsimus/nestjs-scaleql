import { Suspense, useEffect } from 'react';
import { useLocation } from 'react-router';
import { HomePage } from './home/HomePage.tsx';
import { DocsPage } from './layout/DocsPage.tsx';
import { Header } from './layout/Header.tsx';
import { pageInfo } from './page-info.ts';
import { cleanPath } from './site.ts';
import { useFocusNewPage } from './useFocusNewPage.ts';
import { usePreload } from './usePreload.ts';

export function App() {
  const location = useLocation();
  const path = cleanPath(location.pathname);
  usePreload();
  useFocusNewPage(path);

  useEffect(() => {
    let current = true;
    void pageInfo(path).then(({ title, url }) => {
      if (!current) return;
      document.title = title;
      // Browsers use this address when a reader shares the page.
      if (url)
        document.querySelector('[rel=canonical]')?.setAttribute('href', url);
    });
    return () => {
      current = false;
    };
  }, [path]);

  return (
    <>
      <a className="skip" href="#content">
        Skip to content
      </a>
      {/* The key closes the phone menu on every new page. */}
      <Header key={path} path={path} />
      <Suspense>
        {path === '/' ? <HomePage /> : <DocsPage path={path} />}
      </Suspense>
    </>
  );
}
