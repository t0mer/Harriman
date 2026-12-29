import { describe, expect, it } from 'vitest';
import { ALLOWED_TOOLS, assertAllowedTool } from '../../src/core/mcp/tools.ts';

describe('tool allowlist', () => {
  it('is exactly the eleven read tools from the contract', () => {
    expect([...ALLOWED_TOOLS].sort()).toEqual(
      ['get_calendar', 'get_history', 'get_indexers', 'get_library', 'get_media_details', 'get_playback', 'get_queue', 'get_requests', 'get_stack_health', 'get_subtitles', 'get_wanted'].sort(),
    );
  });
  it.each(['search_media', 'diagnose_media', 'delete_media', 'pause_queue', 'get_queue ', 'GET_QUEUE', '', '__proto__', 'constructor'])(
    'refuses %j',
    (name) => expect(() => assertAllowedTool(name)).toThrow(/not allowed/),
  );
  it('accepts every allowed tool', () => {
    for (const t of ALLOWED_TOOLS) expect(() => assertAllowedTool(t)).not.toThrow();
  });
});
