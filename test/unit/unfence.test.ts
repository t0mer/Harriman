import { describe, expect, it } from 'vitest';
import { deepUnfence, unfence } from '../../src/core/mcp/unfence.ts';

describe('unfence', () => {
  it('removes the markers and keeps the text', () => {
    expect(unfence('<<untrusted:radarr.title>>Alien<</>>')).toBe('Alien');
  });
  it('handles the older <</untrusted>> close', () => {
    expect(unfence('<<untrusted:radarr.title>>Alien<</untrusted>>')).toBe('Alien');
  });
  it('handles several fences in one string and leaves other text alone', () => {
    expect(unfence('a <<untrusted:x.a>>one<</>> b <<untrusted:x.b>>two<</>> c')).toBe('a one b two c');
  });
  it('restores escaped angle brackets inside a fence only', () => {
    expect(unfence('<<untrusted:x.m>>\\u003cscript\\u003e<</>>')).toBe('<script>');
    expect(unfence('plain \\u003c stays')).toBe('plain \\u003c stays');
  });
  it('handles text that itself contains angle brackets and arrows', () => {
    expect(unfence('<<untrusted:x.t>>a << b >> c<</>>')).toBe('a << b >> c');
    expect(unfence('<<untrusted:x.t>>1 < 2 && 3 > 2<</>>')).toBe('1 < 2 && 3 > 2');
  });
  it('is a no-op on text with no fence', () => {
    expect(unfence('nothing here')).toBe('nothing here');
    expect(unfence('')).toBe('');
  });
});

describe('deepUnfence', () => {
  it('unfences every string in nested objects and arrays, leaving other values untouched', () => {
    const input = {
      a: '<<untrusted:r.t>>X<</>>',
      n: 5,
      b: false,
      z: null,
      list: [{ t: '<<untrusted:r.t>>Y<</>>' }, '<<untrusted:r.t>>Z<</>>', 3],
    };
    expect(deepUnfence(input)).toEqual({ a: 'X', n: 5, b: false, z: null, list: [{ t: 'Y' }, 'Z', 3] });
  });
  it('does not mutate its input', () => {
    const input = { a: '<<untrusted:r.t>>X<</>>' };
    deepUnfence(input);
    expect(input.a).toBe('<<untrusted:r.t>>X<</>>');
  });
});
