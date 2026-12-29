import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startRadarrStub, STUB_API_KEY, type RadarrStub, type StubOptions } from './radarrStub.ts';

export const ARR_MCP_IMAGE = 'ghcr.io/bardesss/arr-mcp:2.12.0';

export type Stack = {
  /** MCP endpoint on localhost, including /mcp. */
  url: string;
  /** A read-tier token preset in the fixture's config. */
  token: string;
  stub: RadarrStub;
  stopArrMcp(): void;
  stop(): Promise<void>;
};

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

/**
 * Starts a real arr-mcp container wired to a stub Radarr. Never reads .env and never touches
 * a real media stack: everything is local, invented, and torn down afterwards.
 */
export async function startStack(opts: StubOptions & { allowedHosts?: string[] } = {}): Promise<Stack> {
  const stub = await startRadarrStub(opts);
  const token = randomBytes(24).toString('hex'); // 48 chars; arr-mcp needs at least 32
  const dir = mkdtempSync(join(tmpdir(), 'harriman-arrmcp-'));
  const hosts = opts.allowedHosts ? `\n  allowed_hosts: ${JSON.stringify(opts.allowedHosts)}` : '';
  writeFileSync(
    join(dir, 'config.yaml'),
    `services:
  radarr:
    url: http://host.docker.internal:${stub.port}
    api_key: ${STUB_API_KEY}
auth:
  tokens:
    - name: harriman-test
      tier: read
      token: ${token}${hosts}
`,
  );
  chmodSync(dir, 0o777);
  chmodSync(join(dir, 'config.yaml'), 0o666);
  const name = `harriman-fixture-${randomBytes(4).toString('hex')}`;
  docker('run', '-d', '--rm', '--name', name, '-p', '127.0.0.1::6060', '--add-host', 'host.docker.internal:host-gateway',
    '-v', `${dir}:/config`, '-e', 'PUID=1000', '-e', 'PGID=1000', ARR_MCP_IMAGE);
  const port = docker('port', name, '6060/tcp').split('\n')[0]!.split(':').pop()!;
  let up = false;
  for (let i = 0; i < 100 && !up; i++) {
    try {
      up = (await fetch(`http://127.0.0.1:${port}/healthz`)).ok;
    } catch { /* not up yet */ }
    if (!up) await new Promise((r) => setTimeout(r, 200));
  }
  if (!up) {
    try { docker('rm', '-f', name); } catch { /* already gone */ }
    throw new Error('fixture arr-mcp did not become healthy within 20 s');
  }
  let stopped = false;
  const stopArrMcp = () => {
    if (stopped) return;
    stopped = true;
    try { docker('rm', '-f', name); } catch { /* already gone */ }
  };
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    token,
    stub,
    stopArrMcp,
    stop: async () => {
      stopArrMcp();
      await stub.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
