import { describe, expect, it, vi } from 'vitest';
import { healthPanel } from '../../src/core/panels/health.ts';

const raw = (over: Record<string, unknown> = {}) => ({
  services: [
    { ok: true, service: 'radarr', latency_ms: 29, version: '5.0.0' },
    { ok: false, service: 'sonarr', latency_ms: 10000, error: { kind: 'Unreachable', detail: 'connect ECONNREFUSED', remedy: 'Check the URL' } },
  ],
  failures: { items: [{ service: 'radarr', source: 'IndexerStatusCheck', type: 'warning', message: 'Indexer X is down' }], total: 1, returned: 1, offset: 0, truncated: false, degraded: [] },
  disks: { items: [{ freeSpace: 400, totalSpace: 1000, services: ['radarr'], mounts: ['media'] }], total: 1, returned: 1, offset: 0, truncated: false, degraded: [] },
  scans: [{ service: 'radarr', lastCompleted: '2026-12-29T03:00:00Z' }, { service: 'sonarr' }],
  degraded: ['radarr', 'sonarr'],
  commands: [],
  ...over,
});

describe('health panel', () => {
  it('asks get_stack_health with no arguments and a 60 s TTL', () => {
    expect(healthPanel.tool).toBe('get_stack_health');
    expect(healthPanel.args()).toEqual({});
    expect(healthPanel.ttlMs).toBe(60_000);
  });

  it('maps services, failures, disks and scans to the API shape', () => {
    const { data } = healthPanel.map(raw(), vi.fn());
    expect(data.services).toEqual([
      { service: 'radarr', ok: true, latencyMs: 29, version: '5.0.0' },
      { service: 'sonarr', ok: false, latencyMs: 10000, error: { kind: 'Unreachable', detail: 'connect ECONNREFUSED', remedy: 'Check the URL' } },
    ]);
    expect(data.failures).toEqual([{ service: 'radarr', source: 'IndexerStatusCheck', type: 'warning', message: 'Indexer X is down' }]);
    expect(data.disks).toEqual([{ freeBytes: 400, totalBytes: 1000, services: ['radarr'], mounts: ['media'] }]);
    expect(data.scans).toEqual([{ service: 'radarr', lastCompleted: '2026-12-29T03:00:00Z' }, { service: 'sonarr' }]);
  });

  it('degraded means "did not answer", so a service that only has warnings is not an outage', () => {
    expect(healthPanel.map(raw(), vi.fn()).degraded).toEqual(['sonarr']);
    const warningsOnly = raw({ services: [{ ok: true, service: 'radarr', latency_ms: 5 }] });
    expect(healthPanel.map(warningsOnly, vi.fn()).degraded).toEqual([]);
  });

  it('shows nothing for absent optional fields, never undefined or an invented zero', () => {
    const { data } = healthPanel.map(raw({ services: [{ ok: true, service: 'radarr', latency_ms: 1 }], disks: { items: [{ freeSpace: 5, services: [], mounts: [] }], total: 1, returned: 1, offset: 0 } }), vi.fn());
    expect(data.services[0]).not.toHaveProperty('version');
    expect(data.services[0]).not.toHaveProperty('error');
    expect(data.disks[0]).not.toHaveProperty('totalBytes');
  });

  it('drops a bad row without failing the panel, and reports it without leaking row contents', () => {
    const onDrop = vi.fn();
    const { data } = healthPanel.map(raw({ services: [{ ok: true, service: 'radarr', latency_ms: 1 }, { service: 42, secret: 'do-not-log' }, 'junk'] }), onDrop);
    expect(data.services).toHaveLength(1);
    expect(onDrop).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(onDrop.mock.calls)).not.toContain('do-not-log');
  });

  it('tolerates missing optional sections (old arr-mcp, or detail levels that omit them)', () => {
    const { data } = healthPanel.map({ services: [{ ok: true, service: 'radarr', latency_ms: 1 }] }, vi.fn());
    expect(data).toMatchObject({ failures: [], disks: [], scans: [] });
  });

  it('rejects a response with no services array', () => {
    expect(() => healthPanel.map({ nope: true }, vi.fn())).toThrow();
  });
});
