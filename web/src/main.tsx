import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Home } from './Home.tsx';
import { Login } from './Login.tsx';
import { isLoginPath } from './returnPath.ts';
import { useLocation } from './router.ts';
import './styles.css';

function App() {
  const here = useLocation();
  return isLoginPath(here) ? <Login /> : <Home here={here} />;
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
