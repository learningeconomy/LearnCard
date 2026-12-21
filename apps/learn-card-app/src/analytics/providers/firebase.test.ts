import { describe, expect, it, vi } from 'vitest';

const { logEvent, setUserId } = vi.hoisted(() => ({ logEvent: vi.fn(), setUserId: vi.fn() }));
vi.mock('@capacitor-firebase/analytics', () => ({
    FirebaseAnalytics: { logEvent, setUserId },
}));
vi.mock('learn-card-base/logging/logger', () => ({ getLogger: () => ({ error: vi.fn() }) }));

import { AnalyticsEvents } from '../events';
import { FirebaseProvider } from './firebase';

describe('FirebaseProvider transcript diagnostics', () => {
    it('drops diagnostics rather than using the identified installation', async () => {
        const provider = new FirebaseProvider();
        await provider.identify('did:key:signed-in-wallet');
        await provider.track(AnalyticsEvents.TRANSCRIPT_MARK_RECEIVED, {
            request_ref: 'tr_123456789abc',
            outcome: 'failed',
            attempt: 1,
        });
        expect(setUserId).toHaveBeenCalledWith({ userId: 'did:key:signed-in-wallet' });
        expect(logEvent).not.toHaveBeenCalled();
    });
});
