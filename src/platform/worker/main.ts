import { DurableObject } from 'cloudflare:workers';
import { createApp } from '../../core/app.ts';
import { parseConfig } from '../../core/config.ts';

type Env = Record<string, string | undefined> & { STACK: DurableObjectNamespace };

/** Stub for M0. Holds the store, single-flight map and MCP client from M3. */
export class StackObject extends DurableObject {}

export default {
  fetch(request: Request, env: Env, _ctx: ExecutionContext): Response | Promise<Response> {
    const config = parseConfig(env);
    return createApp({ config }).fetch(request);
  },
} satisfies ExportedHandler<Env>;
