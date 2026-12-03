/** Registered OAuth clients live in the HCP store, so an AS restart keeps them. */
import { describe, expect, it } from 'vitest';

import { createMemoryHcpV1Store } from '../v1/store/memory';
import { registerThenRestart } from './client-persistence.fixture';

describe('HCP OAuth client registration', () => {
    it('keeps a registered client across an AS restart over the same store', async () => {
        const store = createMemoryHcpV1Store();
        const outcome = await registerThenRestart(() => store);
        expect(outcome.afterRestart.status).toBe(302);
        expect(outcome.afterRestart.location).toMatch(/^http:\/\/app\.test\/hcp\/connect\?/);
    });

    it('explains every invalid_client', async () => {
        const outcome = await registerThenRestart(() => createMemoryHcpV1Store());
        // A fresh store has no registration, so even the earlier client is unknown.
        expect(outcome.afterRestart.status).toBe(400);
        for (const { status, body } of [outcome.unknownAuthorize, outcome.unknownToken]) {
            expect([400, 401]).toContain(status);
            expect(body.error).toBe('invalid_client');
            expect(body.error_description).toMatch(/register again/);
        }
    });
});
