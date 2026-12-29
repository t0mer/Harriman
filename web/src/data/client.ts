import { QueryCache, QueryClient } from '@tanstack/react-query';
import { LoginRequired } from '../api.ts';
import { navigate } from '../router.ts';

let leaving = false;

/** A 401 anywhere: stop all polling, drop everything cached, and go to the login page. */
export function onLoginRequired(): void {
  if (leaving) return;
  leaving = true;
  queryClient.cancelQueries();
  queryClient.clear();
  const here = location.pathname + location.search;
  navigate(`/login?next=${encodeURIComponent(here)}`, true);
  leaving = false;
}

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (err) => {
      if (err instanceof LoginRequired) onLoginRequired();
    },
  }),
  defaultOptions: {
    queries: {
      // A failed poll never clears what is on screen: react-query keeps the last data on error.
      retry: (count, err) => !(err instanceof LoginRequired) && count < 1,
      refetchOnWindowFocus: true,
      refetchIntervalInBackground: false, // stop polling when the tab is hidden
      staleTime: 0,
    },
  },
});
