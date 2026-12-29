export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogEvent = Record<string, unknown>;

const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

/** Structured JSON, one line per event, filtered by LOG_LEVEL. An event without a level is `info`. */
export function createLogger(min: LogLevel, write: (line: string) => void): (event: LogEvent) => void {
  return (event) => {
    const level = typeof event['level'] === 'string' && event['level'] in ORDER ? (event['level'] as LogLevel) : 'info';
    if (ORDER[level] >= ORDER[min]) write(JSON.stringify(event));
  };
}
