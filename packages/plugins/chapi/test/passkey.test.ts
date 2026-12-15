import { afterEach, expect, it, vi } from 'vitest';

import { loadOnce } from 'credential-handler-polyfill';
import { getCHAPIPlugin } from '../src/chapi';

vi.mock('credential-handler-polyfill', () => ({ loadOnce: vi.fn() }));
vi.mock('web-credential-handler', () => ({}));

afterEach(() => vi.unstubAllGlobals());

it('preserves the WebAuthn receiver when CHAPI wraps the credential container', async () => {
    const credentials = {
        create() {
            if (this !== credentials) throw new TypeError('Illegal invocation');
            return 'passkey';
        },
        get: vi.fn(),
        store: vi.fn(),
    };
    const navigator = { credentials };
    vi.stubGlobal('window', { navigator });
    vi.mocked(loadOnce).mockImplementationOnce(async () => {
        navigator.credentials = new Proxy(credentials, {});
    });

    await getCHAPIPlugin();
    const create = navigator.credentials.create;
    expect(navigator.credentials.create()).toBe('passkey');

    await getCHAPIPlugin();
    expect(navigator.credentials.create).toBe(create);
});
