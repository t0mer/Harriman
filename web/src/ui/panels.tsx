import { CheckCircle2, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { CalendarRow, HistoryRow, IndexerRow, ListData, PlaybackRow, QueueRow, RequestRow, SubtitleRow, WantedRow } from '../../../src/shared/rows.ts';
import type { HealthData } from '../../../src/shared/types.ts';
import { usePanel } from '../data/hooks.ts';
import { calendarDay, formatBytes, formatClock, formatDuration, formatEta, formatPercent, localDayKey } from '../lib/format.ts';
import { cn } from '../lib/cn.ts';
import { Panel } from './Panel.tsx';
import { T } from './Text.tsx';

const noItems = (d: ListData<unknown>) => d.items.length === 0;
const Rows = ({ children }: { children: ReactNode }) => <ul className="divide-y divide-[var(--border)]">{children}</ul>;
const Row = ({ children, className }: { children: ReactNode; className?: string }) => <li className={cn('flex flex-col gap-1 py-2 first:pt-0 last:pb-0', className)}>{children}</li>;
const Muted = ({ children }: { children: ReactNode }) => <span className="text-xs text-[var(--muted)]">{children}</span>;
const Badge = ({ children, tone }: { children: ReactNode; tone?: 'ok' | 'warn' | 'bad' }) => (
  <span className={cn('rounded border px-1.5 py-0.5 text-xs', tone === 'ok' && 'border-[var(--ok)] text-[var(--ok)]', tone === 'warn' && 'border-[var(--warn)] text-[var(--warn)]', tone === 'bad' && 'border-[var(--danger)] text-[var(--danger)]', !tone && 'border-[var(--border)] text-[var(--muted)]')}>{children}</span>
);
const more = (d: ListData<unknown>, shown: number) => (d.total > shown ? <p className="mt-2 text-xs text-[var(--muted)]">Showing {shown} of {d.total}.</p> : null);
const episode = (r: { season?: number | undefined; episode?: number | undefined }) =>
  r.season !== undefined && r.episode !== undefined ? ` S${String(r.season).padStart(2, '0')}E${String(r.episode).padStart(2, '0')}` : '';

export function StatusStrip() {
  const q = usePanel<HealthData>('health');
  const d = q.data?.data;
  if (q.isPending) return <div data-testid="status-strip" aria-busy="true" className="h-12 animate-pulse rounded-lg border border-[var(--border)] bg-[var(--surface)]" />;
  if (!d) {
    return (
      <div data-testid="status-strip" data-status="error" className="flex items-start gap-2 rounded-lg border border-[var(--danger)] bg-[var(--surface)] p-4 text-[var(--danger)]">
        <XCircle aria-hidden className="mt-0.5 size-5 shrink-0" />
        <p>{q.data?.error?.message ?? 'Could not load the status of the stack.'}</p>
      </div>
    );
  }
  const down = d.services.filter((s) => !s.ok);
  const warnings = d.failures;
  // The last good snapshot is shown when a refresh fails, but it must not claim "all good" about now.
  if (q.isError || q.data?.error) {
    return (
      <div data-testid="status-strip" data-status="stale" className="flex flex-col gap-1 rounded-lg border border-[var(--warn)] bg-[var(--surface)] p-4">
        <p className="flex items-center gap-2 font-semibold"><XCircle aria-hidden className="size-5 text-[var(--warn)]" />Status unknown</p>
        <p className="text-sm">Could not refresh. Last known status, as of {formatClock(q.data?.fetchedAt) || 'earlier'}: {down.length} not responding, {warnings.length} warning{warnings.length === 1 ? '' : 's'}.</p>
      </div>
    );
  }
  if (down.length === 0 && warnings.length === 0) {
    return (
      <div data-testid="status-strip" data-status="ok" className="flex items-center gap-2 rounded-lg border border-[var(--ok)] bg-[var(--surface)] p-4 text-[var(--ok)]">
        <CheckCircle2 aria-hidden className="size-5" />
        <p><span className="font-semibold">All good.</span> {d.services.length} service{d.services.length === 1 ? '' : 's'} responding.</p>
      </div>
    );
  }
  return (
    <div data-testid="status-strip" data-status={down.length ? 'down' : 'warning'} className={cn('flex flex-col gap-2 rounded-lg border bg-[var(--surface)] p-4', down.length ? 'border-[var(--danger)]' : 'border-[var(--warn)]')}>
      <p className="flex items-center gap-2 font-semibold">
        <XCircle aria-hidden className={cn('size-5', down.length ? 'text-[var(--danger)]' : 'text-[var(--warn)]')} />
        {down.length ? `${down.length} service${down.length === 1 ? '' : 's'} not responding` : `${warnings.length} health warning${warnings.length === 1 ? '' : 's'}`}
      </p>
      <ul className="flex flex-col gap-1 text-sm">
        {down.map((s) => (
          <li key={s.service}><T className="font-medium">{s.service}</T>: <T>{s.error?.detail ?? 'did not answer'}</T>{s.error?.remedy && <> <Muted><T>{s.error.remedy}</T></Muted></>}</li>
        ))}
        {warnings.slice(0, 5).map((w, i) => <li key={`w${i}`}><T className="font-medium">{w.service}</T>: <T>{w.message}</T></li>)}
      </ul>
    </div>
  );
}

export function NowPlaying() {
  const q = usePanel<ListData<PlaybackRow>>('playing');
  const user = q.data?.data?.items[0]?.user;
  return (
    <Panel title="Now playing" {...(user ? { subtitle: `for ${user}` } : {})} query={q} isEmpty={(d) => !d.items.some((i) => i.kind === 'now_playing')} emptyText="Nothing is playing.">
      {(d) => (
        <Rows>
          {d.items.filter((i) => i.kind === 'now_playing').map((i) => (
            <Row key={`${i.service}${i.itemId}`}>
              <T className="font-medium">{i.seriesTitle ? `${i.seriesTitle}${episode(i)} · ${i.title}` : i.title}</T>
              <Muted>{[formatPercent(i.percentComplete), i.positionSeconds !== undefined && i.runtimeSeconds !== undefined ? `${formatDuration(i.positionSeconds)} of ${formatDuration(i.runtimeSeconds)}` : '', i.stream?.method].filter(Boolean).join(' · ')}</Muted>
            </Row>
          ))}
        </Rows>
      )}
    </Panel>
  );
}

export function NextUp() {
  const q = usePanel<ListData<PlaybackRow>>('next-up');
  const user = q.data?.data?.items[0]?.user;
  return (
    <Panel title="Up next" {...(user ? { subtitle: `for ${user}` } : {})} query={q} isEmpty={noItems} emptyText="Nothing waiting to be watched.">
      {(d) => <Rows>{d.items.slice(0, 6).map((i) => <Row key={`${i.service}${i.itemId}`}><T className="font-medium">{i.seriesTitle ? `${i.seriesTitle}${episode(i)}` : i.title}</T>{i.seriesTitle && <Muted><T>{i.title}</T></Muted>}</Row>)}</Rows>}
    </Panel>
  );
}

export function Downloads() {
  const q = usePanel<ListData<QueueRow>>('queue');
  return (
    <Panel title="Downloads" query={q} isEmpty={noItems} emptyText="Nothing is downloading.">
      {(d) => (
        <>
          <Rows>
            {d.items.slice(0, 8).map((i) => {
              const done = i.sizeBytes !== undefined && i.remainingBytes !== undefined ? i.sizeBytes - i.remainingBytes : undefined;
              const failed = i.errorMessage !== undefined || /fail|error/i.test(i.status);
              return (
                <Row key={`${i.service}${i.id}`}>
                  <span className="flex items-baseline justify-between gap-2"><T className="min-w-0 break-words font-medium">{i.title}</T><Badge tone={failed ? 'bad' : undefined}>{i.status}</Badge></span>
                  {done !== undefined && i.sizeBytes ? <progress aria-label={`${i.title} progress`} className="h-1.5 w-full" max={i.sizeBytes} value={done} /> : null}
                  <Muted>{[formatBytes(i.sizeBytes), formatEta(i.etaSeconds) && `ETA ${formatEta(i.etaSeconds)}`, i.protocol].filter(Boolean).join(' · ')}</Muted>
                  {i.errorMessage && <span className="text-xs text-[var(--danger)]"><T>{i.errorMessage}</T></span>}
                </Row>
              );
            })}
          </Rows>
          {more(d, Math.min(8, d.items.length))}
        </>
      )}
    </Panel>
  );
}

export function Upcoming() {
  const q = usePanel<ListData<CalendarRow>>('calendar');
  const today = localDayKey(new Date().toISOString()) ?? '';
  return (
    <Panel title="Coming up" query={q} isEmpty={(d) => !d.items.some((i) => (localDayKey(i.date) ?? '') >= today)} emptyText="Nothing due in the next two weeks.">
      {(d) => (
        <Rows>
          {d.items.filter((i) => (localDayKey(i.date) ?? '') >= today).slice(0, 8).map((i) => (
            <Row key={`${i.service}${i.kind}${i.id}${i.date}`}>
              <T className="font-medium">{i.seriesTitle ? `${i.seriesTitle}${episode(i)}` : i.artist ? `${i.artist} · ${i.title}` : i.title}</T>
              <Muted>{calendarDay(localDayKey(i.date) ?? today, today)}{i.hasFile ? ' · on disk' : ''}</Muted>
            </Row>
          ))}
        </Rows>
      )}
    </Panel>
  );
}

export function RecentActivity() {
  const q = usePanel<ListData<HistoryRow>>('history');
  return (
    <Panel title="Recent activity" query={q} isEmpty={noItems} emptyText="No recent activity.">
      {(d) => <Rows>{d.items.slice(0, 10).map((i) => <Row key={`${i.service}${i.id}`}><span className="flex items-baseline justify-between gap-2"><T className="min-w-0 break-words">{i.title}</T><Badge tone={/fail|delet/i.test(i.event) ? 'bad' : undefined}>{i.event}</Badge></span><Muted>{[i.quality, i.indexer, new Date(i.at).toLocaleString()].filter(Boolean).join(' · ')}</Muted>{i.reason && <Muted><T>{i.reason}</T></Muted>}</Row>)}</Rows>}
    </Panel>
  );
}

export function Requests() {
  const q = usePanel<ListData<RequestRow>>('requests');
  return (
    <Panel title="Requests" query={q} isEmpty={noItems} emptyText="No requests.">
      {(d) => <Rows>{d.items.slice(0, 10).map((i) => <Row key={`${i.service}${i.id}`}><span className="flex items-baseline justify-between gap-2"><T className="min-w-0 break-words font-medium">{i.title ?? `${i.mediaType} ${i.tmdbId ?? i.tvdbId ?? ''}`}</T><Badge tone={i.status === 'failed' || i.status === 'declined' ? 'bad' : i.status === 'pending' ? 'warn' : undefined}>{i.status}</Badge></span><Muted>by <T>{i.requestedBy}</T></Muted></Row>)}</Rows>}
    </Panel>
  );
}

export function Services() {
  const q = usePanel<HealthData>('health');
  return (
    <Panel title="Services" query={q} isEmpty={(d) => d.services.length === 0} emptyText="No services configured.">
      {(d) => (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-start text-xs text-[var(--muted)]"><th className="py-1 pe-3 text-start font-normal">Service</th><th className="py-1 pe-3 text-start font-normal">State</th><th className="py-1 pe-3 text-start font-normal">Latency</th><th className="py-1 text-start font-normal">Version</th></tr></thead>
            <tbody>
              {d.services.map((s) => (
                <tr key={s.service} className="border-t border-[var(--border)]">
                  <td className="py-1.5 pe-3"><T>{s.service}</T></td>
                  <td className="py-1.5 pe-3">{s.ok ? <span className="text-[var(--ok)]">● Up</span> : <span className="text-[var(--danger)]">▲ Down</span>}{s.error?.detail && <> <Muted><T>{s.error.detail}</T></Muted></>}</td>
                  <td className="py-1.5 pe-3">{s.latencyMs !== undefined ? `${s.latencyMs} ms` : ''}</td>
                  <td className="py-1.5">{s.version && <T>{s.version}</T>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export function Warnings() {
  const q = usePanel<HealthData>('health');
  return (
    <Panel title="Health warnings" query={q} isEmpty={(d) => d.failures.length === 0} emptyText="No warnings.">
      {(d) => <Rows>{d.failures.map((f, i) => <Row key={i}><span className="flex items-baseline justify-between gap-2"><T className="font-medium">{f.service}</T><Badge tone={f.type === 'error' ? 'bad' : 'warn'}>{f.type}</Badge></span><T>{f.message}</T><Muted><T>{f.source}</T></Muted></Row>)}</Rows>}
    </Panel>
  );
}

export function Disks() {
  const q = usePanel<HealthData>('health');
  return (
    <Panel title="Disk space" query={q} isEmpty={(d) => d.disks.length === 0} emptyText="No disk information.">
      {(d) => (
        <Rows>
          {d.disks.map((k, i) => (
            <Row key={i}>
              <T className="font-medium">{k.mounts.join(', ') || k.services.join(', ')}</T>
              {k.totalBytes ? <meter aria-label="Free space" className="h-2 w-full" min={0} max={k.totalBytes} low={k.totalBytes * 0.1} optimum={k.totalBytes} value={k.freeBytes} /> : null}
              <Muted>{formatBytes(k.freeBytes)} free{k.totalBytes ? ` of ${formatBytes(k.totalBytes)}` : ''} · <T>{k.services.join(', ')}</T></Muted>
            </Row>
          ))}
        </Rows>
      )}
    </Panel>
  );
}

export function Scans() {
  const q = usePanel<HealthData>('health');
  return (
    <Panel title="Last scans" query={q} isEmpty={(d) => d.scans.length === 0} emptyText="No scan information.">
      {(d) => <Rows>{d.scans.map((s) => <Row key={s.service}><span className="flex items-baseline justify-between gap-2"><T>{s.service}</T><Muted>{s.running ? 'running now' : s.lastCompleted ? new Date(s.lastCompleted).toLocaleString() : 'unknown'}</Muted></span></Row>)}</Rows>}
    </Panel>
  );
}

export function Indexers() {
  const q = usePanel<ListData<IndexerRow>>('indexers');
  return (
    <Panel title="Indexers" query={q} isEmpty={noItems} emptyText="No indexers.">
      {(d) => (
        <>
          {d.disabledCount ? <p className="mb-2 text-sm text-[var(--warn)]">{d.disabledCount} disabled</p> : null}
          {d.rejectionsUnavailable?.length ? <p className="mb-2 text-xs text-[var(--muted)]">Recent rejections unavailable for {d.rejectionsUnavailable.join(', ')}.</p> : null}
          <Rows>{d.items.map((i) => <Row key={`${i.service}${i.id}`}><span className="flex items-baseline justify-between gap-2"><T className="font-medium">{i.name}</T><Badge tone={i.enabled ? 'ok' : 'bad'}>{i.enabled ? 'enabled' : 'disabled'}</Badge></span><Muted>{[i.protocol, `priority ${i.priority}`, i.disabledUntil && `until ${new Date(i.disabledUntil).toLocaleString()}`].filter(Boolean).join(' · ')}</Muted>{i.lastFailure && <Muted><T>{i.lastFailure}</T></Muted>}</Row>)}</Rows>
        </>
      )}
    </Panel>
  );
}

function WantedList({ id, title, empty }: { id: 'missing' | 'upgradable'; title: string; empty: string }) {
  const q = usePanel<ListData<WantedRow>>(id);
  return (
    <Panel title={title} query={q} isEmpty={noItems} emptyText={empty}>
      {(d) => (
        <>
          <Rows>{d.items.slice(0, 25).map((i) => <Row key={`${i.service}${i.kind}${i.id}`}><T className="font-medium">{`${i.title}${episode(i)}${i.episodeTitle ? ` · ${i.episodeTitle}` : ''}${i.albumTitle ? ` · ${i.albumTitle}` : ''}`}</T><Muted>{[i.service, i.airDate && `aired ${i.airDate.slice(0, 10)}`, !i.monitored && 'not monitored'].filter(Boolean).join(' · ')}</Muted></Row>)}</Rows>
          {more(d, Math.min(25, d.items.length))}
        </>
      )}
    </Panel>
  );
}
export const Missing = () => <WantedList id="missing" title="Missing" empty="Nothing is missing." />;
export const Upgradable = () => <WantedList id="upgradable" title="Below quality cutoff" empty="Everything meets its cutoff." />;

export function Subtitles() {
  const q = usePanel<ListData<SubtitleRow>>('subtitles');
  return (
    <Panel title="Missing subtitles" query={q} isEmpty={noItems} emptyText="No subtitles are missing.">
      {(d) => (
        <>
          {d.providersUnavailable?.length ? <p className="mb-2 text-xs text-[var(--warn)]">Providers throttled or unavailable: {d.providersUnavailable.join(', ')}.</p> : null}
          <Rows>{d.items.slice(0, 25).map((i) => <Row key={`${i.service}${i.kind}${i.id}`}><T className="font-medium">{`${i.title}${episode(i)}${i.episodeTitle ? ` · ${i.episodeTitle}` : ''}`}</T><Muted>{i.missing.map((m) => m.name + (m.forced ? ' (forced)' : '') + (m.hearingImpaired ? ' (HI)' : '')).join(', ')}</Muted></Row>)}</Rows>
          {more(d, Math.min(25, d.items.length))}
        </>
      )}
    </Panel>
  );
}

export function Agenda() {
  const q = usePanel<ListData<CalendarRow>>('calendar');
  const today = localDayKey(new Date().toISOString()) ?? '';
  return (
    <Panel title="Agenda" query={q} isEmpty={noItems} emptyText="Nothing on the calendar.">
      {(d) => {
        const days = new Map<string, CalendarRow[]>();
        for (const i of d.items) {
          const k = localDayKey(i.date);
          if (k) days.set(k, [...(days.get(k) ?? []), i]);
        }
        return (
          <div className="flex flex-col gap-4">
            {[...days.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, rows]) => (
              <div key={k}>
                <h3 className={cn('mb-1 text-sm font-semibold', k === today && 'text-[var(--accent)]')}>{calendarDay(k, today)} <span className="text-xs font-normal text-[var(--muted)]">{k}</span></h3>
                <Rows>{rows.map((i) => <Row key={`${i.service}${i.kind}${i.id}`}><T className="font-medium">{i.seriesTitle ? `${i.seriesTitle}${episode(i)} · ${i.title}` : i.artist ? `${i.artist} · ${i.title}` : i.title}</T><Muted>{i.kind}{i.hasFile ? ' · on disk' : ' · not downloaded'}</Muted></Row>)}</Rows>
              </div>
            ))}
          </div>
        );
      }}
    </Panel>
  );
}
