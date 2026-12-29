/**
 * The only tools Harriman may call. Enforced here in code, independently of the read-tier token:
 * two separate guards, so neither a token mistake nor a code mistake can cause a write.
 */
export const ALLOWED_TOOLS = [
  'get_stack_health',
  'get_queue',
  'get_library',
  'get_calendar',
  'get_playback',
  'get_wanted',
  'get_requests',
  'get_history',
  'get_indexers',
  'get_subtitles',
  'get_media_details',
  // A read-only lookup. Used only to find a poster for titles the media server holds and no *arr does.
  'search_media',
] as const;

export type AllowedTool = (typeof ALLOWED_TOOLS)[number];

const SET: ReadonlySet<string> = new Set(ALLOWED_TOOLS);

export function assertAllowedTool(name: string): asserts name is AllowedTool {
  if (!SET.has(name)) throw new Error(`Tool is not allowed: ${JSON.stringify(name)}`);
}
