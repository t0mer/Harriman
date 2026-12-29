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

/**
 * Throttle key for a client address: IPv4-mapped IPv6 is unwrapped, and IPv6 collapses to its
 * /64, so one host cannot dodge the limit by rotating addresses inside its own prefix.
 */
export function throttleKey(addr: string): string {
  const a = addr.trim().toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(a);
  if (mapped) return mapped[1] as string;
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(a);
  if (hex) {
    const [hi, lo] = [parseInt(hex[1] as string, 16), parseInt(hex[2] as string, 16)];
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  if (!a.includes(':') || !/^[0-9a-f:.]+$/.test(a)) return a;
  const [head = '', tail] = a.split('::') as [string, string?];
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = tail === undefined ? h : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  const prefix = groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '') || '0');
  while (prefix.length < 4) prefix.push('0');
  return `${prefix.join(':')}::/64`;
}
