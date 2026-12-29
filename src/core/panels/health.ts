import { z } from 'zod';
import { parseEnvelope } from '../mcp/envelope.ts';
import type { HealthData } from '../../shared/types.ts';
import { PANEL_TTL_MS } from '../../shared/ttl.ts';
import type { PanelDef } from './types.ts';

const serviceRow = z.object({
  ok: z.boolean(),
  service: z.string(),
  latency_ms: z.number().nullish(),
  version: z.string().optional(),
  error: z.object({ kind: z.string(), detail: z.string().optional(), remedy: z.string().optional() }).optional(),
});
const failureRow = z.object({ service: z.string(), source: z.string(), type: z.string(), message: z.string() });
const diskRow = z.object({
  freeSpace: z.number(),
  totalSpace: z.number().optional(),
  services: z.array(z.string()).default([]),
  mounts: z.array(z.string()).default([]),
});
const scanRow = z.object({ service: z.string(), lastCompleted: z.string().optional(), running: z.boolean().optional() });

const emptyEnvelope = { items: [], total: 0, returned: 0, offset: 0 };

function rows<T>(raw: unknown, schema: z.ZodType<T>, onDrop: (r: string) => void): T[] {
  if (!Array.isArray(raw)) return [];
  const out: T[] = [];
  for (const r of raw) {
    const p = schema.safeParse(r);
    if (p.success) out.push(p.data);
    else onDrop(p.error.issues.map((i) => i.path.join('.') || '(row)').join(','));
  }
  return out;
}

export const healthPanel: PanelDef<HealthData> = {
  id: 'health',
  tool: 'get_stack_health',
  ttlMs: PANEL_TTL_MS.health,
  needs: 'always',
  args: () => ({}),
  map(raw, onDrop) {
    const top = z.object({ services: z.array(z.unknown()) }).passthrough().parse(raw) as Record<string, unknown>;
    const services = rows(top['services'], serviceRow, onDrop);
    // Secondary sections never fail the panel: a malformed one degrades to empty.
    const section = <T>(raw: unknown, schema: z.ZodType<T>): T[] => {
      try { return parseEnvelope(raw ?? emptyEnvelope, schema, onDrop).items; } catch { onDrop('(section)'); return []; }
    };
    const failures = section(top['failures'], failureRow);
    const disks = section(top['disks'], diskRow);
    const scans = rows(top['scans'], scanRow, onDrop);
    const data: HealthData = {
      services: services.map((s) => ({
        service: s.service,
        ok: s.ok,
        ...(s.latency_ms != null ? { latencyMs: s.latency_ms } : {}),
        ...(s.version !== undefined ? { version: s.version } : {}),
        ...(s.error !== undefined ? { error: { kind: s.error.kind, ...(s.error.detail !== undefined ? { detail: s.error.detail } : {}), ...(s.error.remedy !== undefined ? { remedy: s.error.remedy } : {}) } } : {}),
      })),
      failures,
      disks: disks.map((d) => ({
        freeBytes: d.freeSpace,
        ...(d.totalSpace !== undefined ? { totalBytes: d.totalSpace } : {}),
        services: d.services,
        mounts: d.mounts,
      })),
      scans: scans.map((s) => ({ service: s.service, ...(s.lastCompleted !== undefined ? { lastCompleted: s.lastCompleted } : {}), ...(s.running !== undefined ? { running: s.running } : {}) })),
    };
    // arr-mcp's own `degraded` also lists services that only have health warnings. For this panel
    // "degraded" means "did not answer", so it is derived from the services themselves.
    return { data, degraded: data.services.filter((s) => !s.ok).map((s) => s.service) };
  },
};
