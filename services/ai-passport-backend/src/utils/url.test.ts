import { expect, test } from 'bun:test';
import { joinUrlPath } from './url';

test.each([
    ['https://host', '/oauth/token'],
    ['https://host/', '/oauth/token'],
    ['https://host///', '/oauth/token'],
    ['https://host/', 'oauth/token'],
])('joinUrlPath(%s, %s) has exactly one slash at the join', (base, path) => {
    expect(joinUrlPath(base, path)).toBe('https://host/oauth/token');
});

test('joinUrlPath keeps a base path', () => {
    expect(joinUrlPath('https://host/api/', '/ai/sessions')).toBe('https://host/api/ai/sessions');
});
