import { Link } from 'react-router';
import { BatchMap } from '../demos/BatchMap.tsx';
import { ItemCacheDemo } from '../demos/ItemCacheDemo.tsx';
import { SharingDemo } from '../demos/SharingDemo.tsx';
import { Icon } from '../icons.tsx';
import { Footer } from '../layout/Footer.tsx';
import styles from './HomePage.module.css';
import { Route } from './Route.tsx';
import Clear from './samples/clear.mdx';
import Query from './samples/query.mdx';
import Relation from './samples/relation.mdx';
import { Station } from './Station.tsx';

export function HomePage() {
  return (
    <>
      <main id="content" tabIndex={-1} className={styles.home}>
        <header className={styles.hero}>
          <h1>Many GraphQL requests. One call to your resolver.</h1>
          <div>
            <p>
              ScaleQL collects requests in Redis for a few milliseconds and runs
              your NestJS resolver once for all of them, across all your
              servers.
            </p>
            <div className={styles.actions}>
              <Link to="/guide/quick-start" className={styles.button}>
                Quick start <Icon name="arrow" />
              </Link>
              <a href="#fit">Is it right for my app?</a>
            </div>
          </div>
        </header>

        <BatchMap />

        <Route
          lastStation={
            <Station id="fit" title="Is this your stop?" visual={<Fit />}>
              ScaleQL is for busy apps. Many apps don’t need it, and that is
              fine.
            </Station>
          }
        >
          <Station
            title="You write one method"
            link={{ text: 'Batch queries', path: '/guide/queries' }}
            visual={<Query />}
          >
            It receives a list of requests and returns one answer for each. The{' '}
            <code>key</code> connects them. Clients notice nothing: it is a
            normal GraphQL query.
          </Station>
          <Station
            title="Only missing items are loaded"
            link={{ text: 'Caching', path: '/guide/caching' }}
            visual={<ItemCacheDemo />}
          >
            Every book is kept in Redis on its own. Ask for two lists that
            overlap, and see what still reaches your method.
          </Station>
          <Station
            title="Relations without extra queries"
            link={{ text: 'Relations', path: '/guide/relations' }}
            visual={<Relation />}
          >
            Load fifty authors with their books. The fifty lists are filled
            together, not with fifty queries.
          </Station>
          <Station
            title="Private data stays private"
            link={{
              text: 'Users and private data',
              path: '/guide/users',
            }}
            visual={<SharingDemo />}
          >
            Batches and caches never mix two users, unless you allow it. You
            choose who shares, for each query.
          </Station>
          <Station
            title="Changes show at once"
            link={{ text: 'Clearing the cache', path: '/guide/clearing-cache' }}
            visual={<Clear />}
          >
            Remove one book from Redis when it changes, with the same key
            function that your query uses.
          </Station>
        </Route>
      </main>
      <Footer />
    </>
  );
}

function Fit() {
  return (
    <div className={styles.fit}>
      <h3>Get on when</h3>
      <ul>
        <li>
          <Icon name="check" /> many people read the same data
        </li>
        <li>
          <Icon name="check" /> your app runs on several servers
        </li>
        <li>
          <Icon name="check" /> nested queries cause many small database calls
        </li>
      </ul>
      <h3>Stay off when</h3>
      <ul className={styles.skip}>
        <li>
          <Icon name="cross" /> one server handles your traffic easily
        </li>
        <li>
          <Icon name="cross" /> a few extra milliseconds are too much
        </li>
        <li>
          <Icon name="cross" /> you have several servers but can’t run Redis
        </li>
      </ul>
      <Link to="/guide/quick-start" className={styles.button}>
        Build your first query <Icon name="arrow" />
      </Link>
    </div>
  );
}
