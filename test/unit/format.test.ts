import { describe, expect, it } from 'vitest';
import { calendarDay, formatBytes, formatDuration, formatEta, formatPercent, localDayKey } from '../../web/src/lib/format.ts';

describe('formatBytes', () => {
  it.each([[0, '0 B'], [999, '999 B'], [1000, '1.0 kB'], [1_500_000, '1.5 MB'], [8_000_000_000, '8.0 GB'], [400_000_000_000, '400 GB'], [1_000_000_000_000, '1.0 TB']])('%i -> %s', (n, s) => {
    expect(formatBytes(n)).toBe(s);
  });
  it('shows nothing for a missing or invalid size, never "NaN" or 0', () => {
    for (const v of [undefined, null, Number.NaN, -5, Infinity]) expect(formatBytes(v as never)).toBe('');
  });
});

describe('formatEta / formatDuration', () => {
  it.each([[0, 'now'], [45, '45 s'], [600, '10 min'], [3600, '1 h'], [5400, '1 h 30 min'], [90_000, '1 d 1 h']])('%i s -> %s', (n, s) => {
    expect(formatEta(n)).toBe(s);
  });
  it('is empty when there is no ETA', () => {
    for (const v of [undefined, null, -1, Number.NaN]) expect(formatEta(v as never)).toBe('');
  });
  it('formatDuration shows h:mm:ss for playback positions', () => {
    expect(formatDuration(75)).toBe('1:15');
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatDuration(undefined)).toBe('');
  });
});

describe('formatPercent', () => {
  it('rounds and clamps', () => {
    expect(formatPercent(49.6)).toBe('50%');
    expect(formatPercent(120)).toBe('100%');
    expect(formatPercent(-3)).toBe('0%');
    expect(formatPercent(undefined)).toBe('');
  });
});

describe('calendar days are not shifted through UTC', () => {
  it('a date without a time stays on that calendar day, whatever the time zone', () => {
    for (const tz of ['Pacific/Kiritimati', 'America/Los_Angeles', 'UTC', 'Asia/Jerusalem']) {
      expect(localDayKey('2026-12-30', tz), tz).toBe('2026-12-30');
    }
  });
  it('an instant is placed on the viewer\'s local day', () => {
    expect(localDayKey('2026-12-30T23:30:00Z', 'Asia/Jerusalem')).toBe('2026-12-31');
    expect(localDayKey('2026-12-30T23:30:00Z', 'America/Los_Angeles')).toBe('2026-12-30');
  });
  it('an unparsable date has no day', () => {
    expect(localDayKey('soon', 'UTC')).toBeUndefined();
  });
  it('labels a day for the agenda', () => {
    expect(calendarDay('2026-12-30', '2026-12-29')).toBe('Tomorrow');
    expect(calendarDay('2026-12-29', '2026-12-29')).toBe('Today');
    expect(calendarDay('2026-12-28', '2026-12-29')).toBe('Yesterday');
    expect(calendarDay('2027-01-05', '2026-12-29', 'en')).toMatch(/Tue/);
  });
});
