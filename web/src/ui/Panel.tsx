import type { UseQueryResult } from '@tanstack/react-query';
import { AlertTriangle, CircleSlash } from 'lucide-react';
import type { ReactNode } from 'react';
import type { PanelResponse } from '../../../src/shared/types.ts';
import { cn } from '../lib/cn.ts';
import { formatClock } from '../lib/format.ts';

type Props<T> = {
  title: string;
  /** Shown beside the title, e.g. which media-server user the panel is for. */
  subtitle?: string;
  query: UseQueryResult<PanelResponse<T>>;
  isEmpty: (data: T) => boolean;
  emptyText?: string;
  children: (data: T) => ReactNode;
  className?: string;
};

/**
 * One panel with its five states: loading, data, empty, degraded, and error (with older data when
 * there is some). Each panel loads, fails and refreshes on its own, so one dead service never
 * blanks the page. No aria-live: polling panels must not chatter at screen readers.
 */
export function Panel<T>({ title, subtitle, query, isEmpty, emptyText = 'Nothing to show.', children, className }: Props<T>) {
  const resp = query.data;
  const data = resp?.data ?? null;
  const asOf = formatClock(resp?.fetchedAt);
  const pollFailed = query.isError && data !== null;
  const notices: ReactNode[] = [];

  if (data !== null && resp?.error) {
    notices.push(<Notice key="err" tone="warn">Could not refresh. Showing data as of {asOf || 'earlier'}. {resp.error.message}</Notice>);
  } else if (pollFailed) {
    notices.push(<Notice key="poll" tone="warn">Could not refresh. Showing data as of {asOf || 'earlier'}.</Notice>);
  } else if (resp?.stale) {
    notices.push(<p key="stale" className="text-xs text-[var(--muted)]">As of {asOf}</p>);
  }
  const degraded = resp?.degraded ?? [];
  if (data !== null && degraded.length > 0) {
    notices.push(<Notice key="deg" tone="warn">No answer from {degraded.join(', ')}. This may be incomplete.</Notice>);
  }

  let body: ReactNode;
  if (query.isPending) {
    body = <div aria-busy="true" className="flex flex-col gap-2" data-state="loading"><div className="h-4 w-2/3 animate-pulse rounded bg-[var(--border)]" /><div className="h-4 w-1/2 animate-pulse rounded bg-[var(--border)]" /><div className="h-4 w-3/4 animate-pulse rounded bg-[var(--border)]" /></div>;
  } else if (data === null) {
    const message = resp?.error?.message ?? 'Could not load this panel. Try again shortly.';
    body = <Notice tone="error" state="error">{message}</Notice>;
  } else if (isEmpty(data)) {
    // An empty list with a failing instance is an outage, not "nothing here".
    body = degraded.length > 0
      ? <Notice tone="error" state="outage">No answer from {degraded.join(', ')}, so this list is not reliable.</Notice>
      : <p data-state="empty" className="flex items-center gap-2 text-sm text-[var(--muted)]"><CircleSlash aria-hidden className="size-4" />{emptyText}</p>;
  } else {
    body = <div data-state="data">{children(data)}</div>;
  }

  return (
    <section aria-label={title} className={cn('flex flex-col gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4', className)}>
      <h2 className="flex items-baseline justify-between gap-2 text-base font-semibold">
        <span>{title}</span>
        {subtitle && <span dir="auto" className="text-xs font-normal text-[var(--muted)]">{subtitle}</span>}
      </h2>
      {notices}
      {body}
    </section>
  );
}

function Notice({ tone, state, children }: { tone: 'warn' | 'error'; state?: string; children: ReactNode }) {
  return (
    <p data-state={state} className={cn('flex items-start gap-2 rounded border px-3 py-2 text-sm',
      tone === 'error' ? 'border-[var(--danger)] text-[var(--danger)]' : 'border-[var(--warn)] text-[var(--warn)]')}>
      <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
