import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/overpass';
import './styles/base.css';
import './styles/prose.css';
import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { loadPage } from './pages.ts';
import { basename, cleanPath } from './site.ts';

// One address for each page, also when the host opened /page/ or /page.html.
const path = cleanPath(location.pathname.slice(basename.length));
history.replaceState(
  history.state,
  '',
  basename + path + location.search + location.hash,
);

const app = (
  <StrictMode>
    <BrowserRouter basename={basename}>
      <App />
    </BrowserRouter>
  </StrictMode>
);

// The page has to be there before React takes over the finished HTML.
await loadPage(path);
const root = document.getElementById('root')!;
if (root.firstElementChild) hydrateRoot(root, app);
else createRoot(root).render(app);
