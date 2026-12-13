import { Link } from 'react-router';
import { navigation } from '../navigation.ts';
import { site } from '../site.ts';
import styles from './Footer.module.css';

export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.content}>
        <div>
          <strong>{site.name}</strong>
          <p>For NestJS 12. MIT license.</p>
          <a href={site.repository}>Code on GitHub</a>
          <a href={site.npm}>Package on npm</a>
        </div>
        {navigation.map(({ title, links }) => (
          <nav key={title} aria-label={title}>
            <strong>{title}</strong>
            <ul>
              {links.map(({ text, path }) => (
                <li key={path}>
                  <Link to={path}>{text}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </footer>
  );
}
