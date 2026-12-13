import { NavLink } from 'react-router';
import { navigation } from '../navigation.ts';
import styles from './SidebarLinks.module.css';

export function SidebarLinks({ label }: { label: string }) {
  return (
    <nav aria-label={label} className={styles.nav}>
      {navigation.map(({ title, links }) => (
        <section key={title}>
          <h2>{title}</h2>
          <ul>
            {links.map(({ text, path }) => (
              <li key={path}>
                <NavLink to={path}>{text}</NavLink>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}
