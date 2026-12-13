import styles from './ThemeButton.module.css';

export function ThemeButton() {
  const toggle = () => {
    const { dataset } = document.documentElement;
    dataset.theme = dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', dataset.theme);
  };

  // CSS picks the icon, because the server can't know the reader's theme.
  return (
    <button
      type="button"
      className={styles.button}
      aria-label="Switch between light and dark"
      onClick={toggle}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 3a9 9 0 0 1 0 18z" />
      </svg>
    </button>
  );
}
