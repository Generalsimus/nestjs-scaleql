import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../icons.tsx';
import { publicFile } from '../public-file.ts';
import { site } from '../site.ts';
import { GitHubLink } from './GitHubLink.tsx';
import styles from './Header.module.css';
import { SearchDialog } from './SearchDialog.tsx';
import { SidebarLinks } from './SidebarLinks.tsx';
import { ThemeButton } from './ThemeButton.tsx';

const sections = [
  { text: 'Guide', path: '/guide/introduction', start: '/guide/' },
  { text: 'Reference', path: '/reference/module', start: '/reference/' },
];

export function Header({ path }: { path: string }) {
  const [searching, setSearching] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const openSearch = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k') return;
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setSearching(true);
    };
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, []);

  return (
    <header className={styles.header}>
      <div className={styles.bar}>
        <Link to="/" className={styles.brand}>
          <img src={publicFile('logo.svg')} alt="" className="only-light" />
          <img src={publicFile('logo-dark.svg')} alt="" className="only-dark" />
          {site.name}
        </Link>
        <nav className={styles.nav} aria-label="Main">
          {sections.map((section) => (
            <Link
              key={section.path}
              to={section.path}
              aria-current={path.startsWith(section.start) || undefined}
            >
              {section.text}
            </Link>
          ))}
        </nav>
        <button
          type="button"
          className={styles.search}
          aria-label="Search"
          onClick={() => setSearching(true)}
        >
          <Icon name="search" />
          <span>Search</span>
          <kbd>Ctrl K</kbd>
        </button>
        <ThemeButton />
        <GitHubLink />
        <button
          type="button"
          className={styles.menuButton}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? 'Close' : 'Menu'}
        </button>
      </div>
      {menuOpen && (
        <div className={styles.menu}>
          <SidebarLinks label="All pages" />
        </div>
      )}
      {searching && <SearchDialog onClose={() => setSearching(false)} />}
    </header>
  );
}
