import { describe, expect, it, vi } from 'vitest';

vi.mock('../../providers/useAuthSessionProvider', () => ({ useAuthSessionProvider: vi.fn() }));

import { requirePersonalEmailSession } from './usePersonalEmailSession';

describe('personal email session proof', () => {
    it.each(['firebase', 'keycloak'] as const)('returns the current %s session', async provider => {
        const auth = {
            getProviderType: () => provider,
            getIdToken: vi.fn(async () => 'fixture-session'),
        };
        await expect(requirePersonalEmailSession(auth)).resolves.toEqual({
            provider,
            idToken: 'fixture-session',
        });
        expect(auth.getIdToken).toHaveBeenCalledOnce();
    });
    it('prompts for a new sign-in when the current session is unavailable', async () => {
        const reason = { data: { reason: 'recent_sign_in_required' } };
        await expect(requirePersonalEmailSession(null)).rejects.toMatchObject(reason);
        await expect(
            requirePersonalEmailSession({
                getProviderType: () => 'firebase',
                getIdToken: async () => {
                    throw new Error('Unavailable');
                },
            })
        ).rejects.toMatchObject(reason);
    });
});
