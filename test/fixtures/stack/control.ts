import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Stack } from './stack.ts';

/**
 * A tiny HTTP control endpoint so a test running inside workerd (which cannot run Docker) can
 * stop the fixture arr-mcp or take the stub service down. Local only. Also registers a
 * synchronous exit hook so no container outlives the test run.
 */
export async function startControl(stack: Stack, opts: { port?: number; onAdvance?: (ms: number) => void } = {}): Promise<{ url: string; close: () => void }> {
  const server = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/stop-arr-mcp') stack.stopArrMcp();
    else if (req.method === 'POST' && req.url === '/service-down') stack.stub.setDown(true);
    else if (req.method === 'POST' && req.url === '/service-up') stack.stub.setDown(false);
    else if (req.method === 'POST' && req.url?.startsWith('/advance?ms=') && opts.onAdvance) opts.onAdvance(Number(req.url.split('=')[1]));
    else return void res.writeHead(404).end();
    res.writeHead(204).end();
  });
  await new Promise<void>((r) => server.listen(opts.port ?? 0, '127.0.0.1', r));
  const cleanup = () => {
    try {
      const ids = execFileSync('docker', ['ps', '-aq', '--filter', 'name=harriman-fixture'], { encoding: 'utf8' }).split('\n').filter(Boolean);
      if (ids.length) execFileSync('docker', ['rm', '-f', ...ids], { stdio: 'ignore' });
    } catch { /* docker gone: nothing to clean */ }
  };
  process.once('exit', cleanup);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}
