import { useEffect, useState } from 'react';
import { localDayKey } from './format.ts';

const now = () => localDayKey(new Date().toISOString()) ?? '';

/** Today's local day key. Re-checked every minute so a tab left open past midnight rolls over. */
export function useToday(): string {
  const [today, setToday] = useState(now);
  useEffect(() => {
    const id = setInterval(() => setToday(now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return today;
}
