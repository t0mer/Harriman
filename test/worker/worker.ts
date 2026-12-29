import { exports } from 'cloudflare:workers';

// `Exports` only knows `default` after `wrangler types`; type the one member we use.
export const worker = (exports as unknown as { default: Fetcher }).default;
