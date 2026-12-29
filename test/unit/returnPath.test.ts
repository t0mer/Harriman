import { describe, expect, it } from 'vitest';
import { isLoginPath, safeReturnPath } from '../../web/src/returnPath.ts';

describe('safeReturnPath', () => {
  it.each(['/', '/library', '/library?kind=movie&page=2', '/details/radarr%2Fhd/12', '/calendar#today'])('keeps %s', (p) => {
    expect(safeReturnPath(p)).toBe(p);
  });
  it.each([
    null, undefined, '', 'library', '//evil.example', '///evil.example', '/\\evil.example', '\\\\evil.example',
    'https://evil.example', 'http://evil.example/x', 'javascript:alert(1)', 'data:text/html,hi',
    '/\t/evil.example', '/\n/evil.example', '/\r/evil.example', '/\u0000x', ' //evil.example', '/ /evil.example'.replace(' ', ' /'),
    '/login', '/login?next=/', '/login#x', '/login/', '/login/x', '/LOGIN/../login',
  ])('falls back to / for %j', (p) => {
    expect(safeReturnPath(p as string | null | undefined)).toBe('/');
  });
});

describe('isLoginPath', () => {
  it.each(['/login', '/login?next=%2F', '/login/', '/login/x#y'])('%s is the login page', (p) => expect(isLoginPath(p)).toBe(true));
  it.each(['/', '/loginx', '/library?x=/login', '/logins'])('%s is not', (p) => expect(isLoginPath(p)).toBe(false));
});
