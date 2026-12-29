import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { queryClient } from './data/client.ts';
import { useMeta, usePrefetchLibrary } from './data/hooks.ts';
import { Login } from './Login.tsx';
import { LibraryPage } from './pages/Library.tsx';
import { CalendarPage, GapsPage, Overview, SystemPage } from './pages/pages.tsx';
import { isLoginPath } from './returnPath.ts';
import { useLocation } from './router.ts';
import { Layout } from './ui/Layout.tsx';
import './styles.css';

const TITLES: Record<string, string> = { '/': 'Overview', '/library': 'Library', '/calendar': 'Calendar', '/gaps': 'Gaps', '/system': 'System' };
const PAGES: Record<string, () => React.JSX.Element> = { '/': Overview, '/library': LibraryPage, '/calendar': CalendarPage, '/gaps': GapsPage, '/system': SystemPage };

function Shell({ here }: { here: string }) {
  const meta = useMeta();
  const kiosk = new URLSearchParams(location.search).get('kiosk') === '1';
  const Page = PAGES[here.split('?')[0] ?? '/'];
  usePrefetchLibrary(here.startsWith('/library'));
  return (
    <Layout here={here} kiosk={kiosk} defaultTheme={meta.data?.theme} version={meta.data?.version} title={TITLES[here.split('?')[0] ?? '/'] ?? 'Not found'}>
      {Page ? <Page /> : <p className="text-[var(--muted)]">Page not found.</p>}
    </Layout>
  );
}

function App() {
  const here = useLocation();
  return isLoginPath(here) ? <Login /> : <Shell here={here} />;
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
