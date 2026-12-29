import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { CalendarRow, ListData, QueueRow, RequestRow, WantedRow } from '../../../src/shared/rows.ts';
import type { HealthData } from '../../../src/shared/types.ts';
import { usePanel } from '../data/hooks.ts';
import { calendarBuckets, diskUsage, gapsByService, queueSummary, requestsByStatus, type DiskLevel, type QueueGroupKey, type RequestStatusKey } from '../lib/chartData.ts';
import { calendarDay, formatBytes } from '../lib/format.ts';
import { cn } from '../lib/cn.ts';
import { useToday } from '../lib/useToday.ts';
import { Panel } from './Panel.tsx';
import { T } from './Text.tsx';

// Charts are plain SVG: the CSP forbids inline styles, so geometry goes in attributes and colour in
// classes. Colour only ever carries state, and every state is also written in words.

const LEVEL: Record<DiskLevel, { fill: string; word: string; Icon: typeof CheckCircle2; text: string }> = {
  ok: { fill: 'fill-[var(--ok)]', word: 'OK', Icon: CheckCircle2, text: 'text-[var(--ok)]' },
  warn: { fill: 'fill-[var(--warn)]', word: 'Getting full', Icon: AlertTriangle, text: 'text-[var(--warn)]' },
  bad: { fill: 'fill-[var(--danger)]', word: 'Almost full', Icon: XCircle, text: 'text-[var(--danger)]' },
};

export function DiskChart() {
  const q = usePanel<HealthData>('health');
  return (
    <Panel title="Disk space" query={q} isEmpty={(d) => !d.disks.some((k) => diskUsage(k))} emptyText="No disk information.">
      {(d) => (
        <ul className="flex flex-col gap-3">
          {d.disks.map((k, i) => {
            const u = diskUsage(k);
            if (!u) return null;
            const { fill, word, Icon, text } = LEVEL[u.level];
            const name = k.mounts.join(', ') || k.services.join(', ');
            return (
              <li key={i} className="flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-2">
                  <T className="min-w-0 break-words font-medium">{name}</T>
                  <span dir="auto" className={cn('flex shrink-0 items-center gap-1 text-xs', text)}><Icon aria-hidden className="size-3.5" />{u.usedPct}% used · {word}</span>
                </span>
                <svg role="img" aria-label={`${name}: ${u.usedPct}% used, ${formatBytes(u.freeBytes)} free of ${formatBytes(u.totalBytes)}`} viewBox="0 0 100 4" preserveAspectRatio="none" className="h-2.5 w-full">
                  <rect width="100" height="4" rx="1" className="fill-[var(--border)]" />
                  <rect width={u.usedPct} height="4" rx="1" className={fill} />
                </svg>
                <span dir="auto" className="text-xs text-[var(--muted)]">{formatBytes(u.freeBytes)} free of {formatBytes(u.totalBytes)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

const QUEUE_FILL: Record<QueueGroupKey, string> = {
  downloading: 'fill-[var(--accent)]',
  queued: 'fill-[var(--muted)]',
  paused: 'fill-[var(--warn)]',
  failed: 'fill-[var(--danger)]',
  other: 'fill-[var(--border)]',
};
const QUEUE_SWATCH: Record<QueueGroupKey, string> = {
  downloading: 'bg-[var(--accent)]',
  queued: 'bg-[var(--muted)]',
  paused: 'bg-[var(--warn)]',
  failed: 'bg-[var(--danger)]',
  other: 'bg-[var(--border)]',
};

export function QueueChart() {
  const q = usePanel<ListData<QueueRow>>('queue');
  return (
    <Panel title="Download queue" query={q} isEmpty={(d) => d.items.length === 0} emptyText="The queue is empty.">
      {(d) => {
        const s = queueSummary(d.items);
        let x = 0;
        return (
          <div className="flex flex-col gap-3">
            <svg role="img" aria-label={`Queue by state: ${s.groups.map((g) => `${g.count} ${g.label.toLowerCase()}`).join(', ')}`} viewBox={`0 0 ${s.total} 1`} preserveAspectRatio="none" className="h-3 w-full">
              {s.groups.map((g) => {
                const rect = <rect key={g.key} x={x} width={g.count} height="1" className={QUEUE_FILL[g.key]} />;
                x += g.count;
                return rect;
              })}
            </svg>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {s.groups.map((g) => (
                <li key={g.key} className="flex items-center gap-1.5"><span aria-hidden className={cn('inline-block size-2.5 rounded-sm', QUEUE_SWATCH[g.key])} />{g.label} <strong>{g.count}</strong></li>
              ))}
            </ul>
            {s.progressPct !== undefined && (
              <div className="flex flex-col gap-1">
                <progress aria-label="Overall download progress" className="h-1.5 w-full" max={s.sizeBytes} value={s.sizeBytes - s.remainingBytes} />
                <span dir="auto" className="text-xs text-[var(--muted)]">{s.progressPct}% of {formatBytes(s.sizeBytes)} · {formatBytes(s.remainingBytes)} left</span>
              </div>
            )}
            {d.total > d.items.length && <span dir="auto" className="text-xs text-[var(--muted)]">Counting the first {d.items.length} of {d.total} items.</span>}
          </div>
        );
      }}
    </Panel>
  );
}

const DAYS = 14;
const COL = 20;
const BAR_TOP = 4;
const BAR_H = 44;

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function CalendarChart() {
  const q = usePanel<ListData<CalendarRow>>('calendar');
  const today = useToday();
  return (
    <Panel title="Releases per day" subtitle="next two weeks" query={q} isEmpty={(d) => calendarBuckets(d.items, today, DAYS).every((b) => b.total === 0)} emptyText="Nothing due in the next two weeks.">
      {(d) => {
        const buckets = calendarBuckets(d.items, today, DAYS);
        const max = Math.max(1, ...buckets.map((b) => b.total));
        const unit = BAR_H / max;
        const sum = (k: 'movie' | 'episode' | 'album') => buckets.reduce((n, b) => n + b[k], 0);
        return (
          <div className="flex flex-col gap-2">
            <svg role="img" aria-label={`Releases per day, ${plural(sum('movie'), 'movie')}, ${plural(sum('episode'), 'episode')}, ${plural(sum('album'), 'album')} in the next ${DAYS} days`} viewBox={`0 0 ${DAYS * COL} 64`} className="h-auto w-full">
              <line x1="0" x2={DAYS * COL} y1={BAR_TOP + BAR_H} y2={BAR_TOP + BAR_H} className="stroke-[var(--border)]" strokeWidth="0.5" />
              {buckets.map((b, i) => {
                let y = BAR_TOP + BAR_H;
                const seg = (n: number, cls: string, key: string) => {
                  if (n === 0) return null;
                  const h = n * unit;
                  y -= h;
                  return <rect key={key} x={i * COL + 4} y={y} width={COL - 8} height={h} className={cls} />;
                };
                return (
                  <g key={b.key}>
                    <title>{`${calendarDay(b.key, today)}: ${plural(b.movie, 'movie')}, ${plural(b.episode, 'episode')}, ${plural(b.album, 'album')}`}</title>
                    {seg(b.movie, 'fill-[var(--accent)]', 'm')}
                    {seg(b.episode, 'fill-[var(--accent)] opacity-55', 'e')}
                    {seg(b.album, 'fill-[var(--muted)]', 'a')}
                    {b.total > 0 && <text x={i * COL + COL / 2} y={y - 1.5} textAnchor="middle" fontSize="5" className="fill-[var(--muted)]">{b.total}</text>}
                    <text x={i * COL + COL / 2} y="55" textAnchor="middle" fontSize="5.5" className={cn(i === 0 ? 'fill-[var(--accent)] font-bold' : 'fill-[var(--muted)]')}>{b.key.slice(8)}</text>
                    <text x={i * COL + COL / 2} y="61" textAnchor="middle" fontSize="4.5" className="fill-[var(--muted)]">{calendarDay(b.key, today).slice(0, 3)}</text>
                  </g>
                );
              })}
            </svg>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm bg-[var(--accent)]" />Movies <strong>{sum('movie')}</strong></li>
              <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm bg-[var(--accent)] opacity-55" />Episodes <strong>{sum('episode')}</strong></li>
              <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm bg-[var(--muted)]" />Albums <strong>{sum('album')}</strong></li>
            </ul>
          </div>
        );
      }}
    </Panel>
  );
}

const REQUEST_FILL: Record<RequestStatusKey, string> = {
  pending: 'fill-[var(--warn)]', approved: 'fill-[var(--accent)]', declined: 'fill-[var(--muted)]',
  failed: 'fill-[var(--danger)]', completed: 'fill-[var(--ok)]', unknown: 'fill-[var(--border)]',
};
const REQUEST_SWATCH: Record<RequestStatusKey, string> = {
  pending: 'bg-[var(--warn)]', approved: 'bg-[var(--accent)]', declined: 'bg-[var(--muted)]',
  failed: 'bg-[var(--danger)]', completed: 'bg-[var(--ok)]', unknown: 'bg-[var(--border)]',
};

export function RequestsChart() {
  const q = usePanel<ListData<RequestRow>>('requests');
  return (
    <Panel title="Requests by status" query={q} isEmpty={(d) => d.items.length === 0} emptyText="No requests.">
      {(d) => {
        const s = requestsByStatus(d.items);
        let x = 0;
        return (
          <div className="flex flex-col gap-3">
            <svg role="img" aria-label={`Requests by status: ${s.groups.map((g) => `${g.count} ${g.label.toLowerCase()}`).join(', ')}`} viewBox={`0 0 ${s.total} 1`} preserveAspectRatio="none" className="h-3 w-full">
              {s.groups.map((g) => {
                const rect = <rect key={g.key} x={x} width={g.count} height="1" className={REQUEST_FILL[g.key]} />;
                x += g.count;
                return rect;
              })}
            </svg>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {s.groups.map((g) => (
                <li key={g.key} className="flex items-center gap-1.5"><span aria-hidden className={cn('inline-block size-2.5 rounded-sm', REQUEST_SWATCH[g.key])} />{g.label} <strong>{g.count}</strong></li>
              ))}
            </ul>
            {d.total > d.items.length && <span dir="auto" className="text-xs text-[var(--muted)]">Counting the latest {d.items.length} of {d.total} requests.</span>}
          </div>
        );
      }}
    </Panel>
  );
}

export function GapsChart({ showUpgradable }: { showUpgradable: boolean }) {
  const missing = usePanel<ListData<WantedRow>>('missing');
  const upgradable = usePanel<ListData<WantedRow>>('upgradable', showUpgradable);
  const g = gapsByService(missing.data?.data?.counts, upgradable.data?.data?.counts);
  // One panel from two answers: it is as loaded, stale or failed as the first one.
  return (
    <Panel title="Gaps by service" query={missing} isEmpty={() => g.rows.length === 0} emptyText="Nothing is missing and nothing needs an upgrade.">
      {() => (
        <div className="flex flex-col gap-3">
          <ul className="flex flex-col gap-2">
            {g.rows.map((r) => (
              <li key={r.service} dir="auto" className="flex flex-col gap-0.5">
                <span className="flex items-baseline justify-between gap-2 text-sm"><T className="min-w-0 break-words font-medium">{r.service}</T><span className="shrink-0 text-xs text-[var(--muted)]">{r.missing} missing · {r.upgradable} upgradable</span></span>
                <svg role="img" aria-label={`${r.service}: ${r.missing} missing, ${r.upgradable} upgradable`} viewBox="0 0 100 7" preserveAspectRatio="none" className="h-3 w-full">
                  <rect width={(r.missing / g.max) * 100} height="3" className="fill-[var(--warn)]" />
                  <rect y="4" width={(r.upgradable / g.max) * 100} height="3" className="fill-[var(--accent)]" />
                </svg>
              </li>
            ))}
          </ul>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm bg-[var(--warn)]" />Missing <strong>{g.missing}</strong></li>
            <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm bg-[var(--accent)]" />Upgradable <strong>{g.upgradable}</strong></li>
          </ul>
        </div>
      )}
    </Panel>
  );
}
