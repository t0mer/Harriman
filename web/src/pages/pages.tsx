import type { ReactNode } from 'react';
import { CalendarChart, DiskChart, QueueChart } from '../ui/charts.tsx';
import { useMeta } from '../data/hooks.ts';
import type { PanelId } from '../../../src/shared/types.ts';
import { Agenda, Disks, Downloads, Indexers, Missing, NextUp, NowPlaying, RecentActivity, Requests, Scans, Services, StatusStrip, Subtitles, Upcoming, Upgradable, Warnings } from '../ui/panels.tsx';

/** Renders its children only when the stack has a service that can feed the panel. */
function usePanels(): { show: (id: PanelId) => boolean; ready: boolean } {
  const meta = useMeta();
  return { ready: meta.data !== undefined, show: (id) => meta.data?.panels.includes(id) ?? false };
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">{children}</div>;
const Loading = () => <div aria-busy="true" className="h-32 animate-pulse rounded-lg border border-[var(--border)] bg-[var(--surface)]" />;

export function Overview() {
  const { show, ready } = usePanels();
  return (
    <>
      {!ready ? <Loading /> : (
        <>
          <Grid>
            {show('playing') && <NowPlaying />}
            {show('queue') && <Downloads />}
            {show('calendar') && <Upcoming />}
          </Grid>
          <Grid>
            <DiskChart />
            {show('queue') && <QueueChart />}
            {show('calendar') && <CalendarChart />}
          </Grid>
          <Grid>
            {show('history') && <RecentActivity />}
            {show('requests') && <Requests />}
            {show('next-up') && <NextUp />}
          </Grid>
        </>
      )}
      {/* Health warnings come last on this page. */}
      <StatusStrip />
    </>
  );
}

export function CalendarPage() {
  const { show, ready } = usePanels();
  if (!ready) return <Loading />;
  return show('calendar') ? <Agenda /> : <p className="text-[var(--muted)]">No configured service provides a calendar.</p>;
}

export function GapsPage() {
  const { show, ready } = usePanels();
  if (!ready) return <Loading />;
  const any = show('missing') || show('upgradable') || show('subtitles');
  return any ? (
    <Grid>
      {show('missing') && <Missing />}
      {show('upgradable') && <Upgradable />}
      {show('subtitles') && <Subtitles />}
    </Grid>
  ) : <p className="text-[var(--muted)]">No configured service reports gaps.</p>;
}

export function SystemPage() {
  const { show, ready } = usePanels();
  return (
    <>
      <StatusStrip />
      {!ready ? <Loading /> : (
        <Grid>
          <Services />
          <Warnings />
          <Disks />
          <Scans />
          {show('indexers') && <Indexers />}
        </Grid>
      )}
    </>
  );
}
