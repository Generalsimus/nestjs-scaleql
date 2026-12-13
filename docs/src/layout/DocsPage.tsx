import { MDXProvider } from '@mdx-js/react';
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { mdxComponents } from '../mdx/components.tsx';
import { groupOf } from '../navigation.ts';
import { usePage } from '../pages.ts';
import { CopyPageButton } from './CopyPageButton.tsx';
import styles from './DocsPage.module.css';
import { EditPageLink } from './EditPageLink.tsx';
import { Pager } from './Pager.tsx';
import { SidebarLinks } from './SidebarLinks.tsx';
import { FoldedTableOfContents, TableOfContents } from './TableOfContents.tsx';

export function DocsPage({ path }: { path: string }) {
  const page = usePage(path);
  useScrollToAnchor();

  return (
    <div className={styles.layout}>
      <div className={styles.sidebar}>
        <SidebarLinks label="Pages" />
      </div>
      <main id="content" tabIndex={-1} className={styles.main}>
        {page && (
          <>
            <FoldedTableOfContents key={path} entries={page.tableOfContents} />
            <div className={styles.top}>
              <p>{groupOf(path)}</p>
              <CopyPageButton key={path} path={path} />
            </div>
          </>
        )}
        <article className="prose">
          {page ? (
            <MDXProvider components={mdxComponents}>
              <page.default />
            </MDXProvider>
          ) : (
            <NotFound />
          )}
        </article>
        {page && (
          <>
            <EditPageLink path={path} />
            <Pager path={path} />
          </>
        )}
      </main>
      <div className={styles.toc}>
        {page && <TableOfContents key={path} entries={page.tableOfContents} />}
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <>
      <h1>This page does not exist</h1>
      <p>
        The address may be old or misspelled. Start with the{' '}
        <Link to="/guide/introduction">introduction</Link>, or press Ctrl K to
        search.
      </p>
    </>
  );
}

/** Browsers only do this themselves when the whole page loads. */
function useScrollToAnchor() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0);
    else
      document
        .getElementById(decodeURIComponent(hash.slice(1)))
        ?.scrollIntoView();
  }, [pathname, hash]);
}
