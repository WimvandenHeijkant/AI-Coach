import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api.js';
import CrawlersPage from './CrawlersPage.jsx';
import DashboardPage from './DashboardPage.jsx';
import { SignIn } from './Auth.jsx';
import { ActivitiesPage, DailyPage } from './DataPages.jsx';
import GuidePage from './GuidePage.jsx';
import MeasurementsPage from './MeasurementsPage.jsx';
import NotesPage from './NotesPage.jsx';
import RoutesPage from './Routes.jsx';
import SettingsPage from './SettingsPage.jsx';
import { SettingsMenu } from './SettingsMenu.jsx';
import { Notice } from './ui.jsx';
import './index.css';

// Routes shows only when this server has a route planner. Guide and settings are in the menu at the top right.
const PAGES = {
  dashboard: ['Dashboard', DashboardPage],
  activities: ['Activities', ActivitiesPage],
  notes: ['Notes', NotesPage],
  routes: ['Routes', RoutesPage, 'routing'],
  daily: ['Daily values', DailyPage],
  measurements: ['Measurements', MeasurementsPage],
  crawlers: ['Crawlers', CrawlersPage],
  guide: ['Goal and philosophy', GuidePage, 'menu'],
  settings: ['Settings', SettingsPage, 'menu'],
};
// Pages that moved into the settings, for old links.
const MOVED = { assistants: ['settings', 'assistants'], authentication: ['settings', 'authentication'] };
// '#dashboard/load' is the page dashboard, opened at load.
const fromHash = () => {
  const [first, ...rest] = window.location.hash.slice(1).split('/');
  const [page, ...path] = MOVED[first] ? [...MOVED[first], ...rest] : [first, ...rest];
  return PAGES[page] ? { page, path } : { page: 'dashboard', path: [] };
};
const prefersDark = () => (localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';

function App() {
  const [{ page, path }, setRoute] = useState(fromHash);
  const [dark, setDark] = useState(prefersDark);
  const [auth, setAuth] = useState(null);
  const [routing, setRouting] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    const load = () => api('auth/me').then(setAuth, (e) => setError(e.message));
    load();
    window.addEventListener('signed-out', load);
    return () => window.removeEventListener('signed-out', load);
  }, []);
  useEffect(() => {
    const update = () => setRoute(fromHash());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); }, [dark]);
  const signedIn = Boolean(auth && (!auth.enabled || auth.user));
  useEffect(() => {
    if (signedIn) api('data/routes').then((r) => setRouting(r.on), () => setRouting(false));
  }, [signedIn]);
  const switchTheme = () => {
    localStorage.setItem('theme', dark ? 'light' : 'dark');
    setDark(!dark);
  };
  const signOut = async () => {
    try { setAuth(await api('auth/logout', { method: 'POST' }).then(() => api('auth/me'))); } catch (e) { setError(e.message); }
  };
  const Page = PAGES[page][1];
  return (
    <>
      <header className="bg-surface dark:bg-black border-b border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-wrap items-center gap-x-8">
          <span className="py-3 font-bold text-lg flex items-center gap-2">
            <svg viewBox="0 0 24 24" className="w-6 h-6 text-brand" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12h5l3-8 4 16 3-8h5" /></svg>
            AI Coach
          </span>
          <nav className="flex gap-1 order-last sm:order-none w-full sm:w-auto overflow-x-auto">
            {signedIn && Object.entries(PAGES).filter(([, p]) => !p[2] || (p[2] === 'routing' && routing)).map(([id, [label]]) => (
              <a key={id} href={`#${id}`} aria-current={page === id ? 'page' : undefined}
                className={`px-3 py-3 text-sm font-medium whitespace-nowrap border-b-2 ${page === id ? 'border-brand text-text' : 'border-transparent text-text-muted hover:text-text'}`}>{label}</a>
            ))}
          </nav>
          <SettingsMenu name={auth?.user?.name} dark={dark} onTheme={switchTheme} signedIn={signedIn} onSignOut={auth?.user && signOut} />
        </div>
      </header>
      <main className="max-w-7xl mx-auto p-4 sm:p-6">
        {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
        {signedIn ? <Page auth={auth} path={path} /> : auth && <SignIn />}
      </main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
