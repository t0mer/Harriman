import type { ThrottleVerdict } from '../store/types.ts';

export const PER_IP_MAX = 5;
export const PER_IP_WINDOW_MS = 15 * 60_000;
export const GLOBAL_MAX = 30;
export const GLOBAL_WINDOW_MS = 60_000;

/**
 * Pure policy shared by every LoginThrottle implementation.
 * Inputs are failure timestamps (ms); entries outside a window are ignored.
 */
export function throttleDecision(ipFailures: number[], allFailures: number[], now: number): ThrottleVerdict {
  const wait = (times: number[], max: number, windowMs: number): number => {
    const live = times.filter((t) => t > now - windowMs).sort((a, b) => a - b);
    if (live.length < max) return 0;
    // The limit lifts when enough old failures age out of the window.
    const unblockAt = (live[live.length - max] as number) + windowMs;
    return Math.max(1, Math.ceil((unblockAt - now) / 1000));
  };
  const retryAfter = Math.max(
    wait(ipFailures, PER_IP_MAX, PER_IP_WINDOW_MS),
    wait(allFailures, GLOBAL_MAX, GLOBAL_WINDOW_MS),
  );
  return retryAfter > 0 ? { allowed: false, retryAfter } : { allowed: true };
}
