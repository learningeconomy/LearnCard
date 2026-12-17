import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    runTranscriptDeliveryReconciler,
    UNCLAIMED_DELIVERY_AGE_MS,
    UNCLAIMED_DELIVERY_MESSAGE,
} from './transcriptDeliveryReconciler';

const mocks = vi.hoisted(() => ({
    count: vi.fn(),
    captureMessage: vi.fn(),
    clearBreadcrumbs: vi.fn(),
    setExtras: vi.fn(),
}));

vi.mock('@sentry/serverless', () => ({
    captureMessage: mocks.captureMessage,
    withScope: (
        callback: (scope: {
            clearBreadcrumbs: typeof mocks.clearBreadcrumbs;
            setExtras: typeof mocks.setExtras;
        }) => void
    ) => callback({ clearBreadcrumbs: mocks.clearBreadcrumbs, setExtras: mocks.setExtras }),
}));
vi.mock('../models/TranscriptRequest', () => ({
    countUnclaimedTranscriptDeliveries: mocks.count,
}));

const now = new Date('2026-06-01T12:00:00.000Z');

describe('transcript delivery reconciler', () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('stays quiet when every linked delivery was claimed', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        mocks.count.mockResolvedValue({ count: 0 });

        await expect(runTranscriptDeliveryReconciler(now)).resolves.toEqual({ unclaimed: 0 });

        expect(mocks.count).toHaveBeenCalledExactlyOnceWith(
            new Date(now.getTime() - UNCLAIMED_DELIVERY_AGE_MS)
        );
        expect(warn).not.toHaveBeenCalled();
        expect(mocks.captureMessage).not.toHaveBeenCalled();
    });

    it('warns once with the count and oldest age only', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        mocks.count.mockResolvedValue({
            count: 3,
            oldestDeliveredAt: new Date(now.getTime() - 42 * 60_000 - 5_000),
        });

        await expect(runTranscriptDeliveryReconciler(now)).resolves.toEqual({
            unclaimed: 3,
            oldestAgeMinutes: 42,
        });

        expect(warn).toHaveBeenCalledExactlyOnceWith('transcripts.delivery.unclaimed', {
            count: 3,
            oldestAgeMinutes: 42,
        });
        expect(mocks.setExtras).toHaveBeenCalledExactlyOnceWith({ count: 3, oldestAgeMinutes: 42 });
        expect(mocks.captureMessage).toHaveBeenCalledExactlyOnceWith(
            UNCLAIMED_DELIVERY_MESSAGE,
            'warning'
        );
        expect(mocks.clearBreadcrumbs).toHaveBeenCalledTimes(1);
    });
});
