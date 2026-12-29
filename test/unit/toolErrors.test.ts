import { describe, expect, it } from 'vitest';
import { MESSAGES, toolErrorMessage } from '../../src/core/mcp/errors.ts';

const text = (t: string) => [{ type: 'text', text: t }];

describe('toolErrorMessage', () => {
  it('explains the one case a user can fix: Seerr has no default user', () => {
    const m = toolErrorMessage(text('seerr not found: no user was named and none is configured. Set services.seerr.default_user in config.yaml, or pass a user explicitly.'));
    expect(m).toMatch(/services\.seerr\.default_user/);
    expect(m).toMatch(/arr-mcp/);
  });
  it('uses the generic text for everything else and never forwards upstream text', () => {
    for (const c of [text('boom at http://10.0.0.5:5055 key=abc123'), [], undefined, 'nope', [{ type: 'image' }], text('')]) {
      expect(toolErrorMessage(c)).toBe(MESSAGES.tool);
    }
  });
  it('does not echo the matched upstream text', () => {
    const m = toolErrorMessage(text('no user was named and none is configured http://10.0.0.5:5055 token=abc123'));
    expect(m).not.toMatch(/10\.0\.0\.5|abc123/);
  });
});
