import type { PanelId } from './types.ts';

const MIN = 60_000;

/** Cache lifetime per panel (CLAUDE.md §5). The server caches for this long and the UI polls at it. */
export const PANEL_TTL_MS: Readonly<Record<PanelId, number>> = {
  health: MIN,
  queue: 10_000,
  playing: 15_000,
  'next-up': 5 * MIN,
  calendar: 15 * MIN,
  requests: 2 * MIN,
  history: 2 * MIN,
  missing: 30 * MIN,
  upgradable: 30 * MIN,
  indexers: 5 * MIN,
  subtitles: 30 * MIN,
};

/**
 * Library pages. arr-mcp keeps its joined library for five minutes and rebuilds it (about ten
 * seconds on a large library) on the first read after that. Staying just under that, while a
 * browser is on the Library page, keeps every later query fast. Nothing is fetched when no
 * browser is open.
 */
export const LIBRARY_TTL_MS = 4 * MIN;
