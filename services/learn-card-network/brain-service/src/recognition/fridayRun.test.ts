import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { verifyRecognitionFridayRun } from './fridayRun';

const { testEnvironment } = vi.hoisted(() => ({
    testEnvironment: {
        RECOGNITION_FRIDAY_RUN_SECRET: 'a'.repeat(64),
        RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID: 'friday-grant',
        RECOGNITION_NOTIFICATION_GRANT_ID: 'tutor-grant',
    },
}));

vi.mock('@environment', () => ({ environment: testEnvironment }));

const timestamp = 1_796_750_000_000;

const sign = (grant: string, time: number): string => {
    const digest = createHmac(
        'sha256',
        Buffer.from(testEnvironment.RECOGNITION_FRIDAY_RUN_SECRET, 'hex')
    )
        .update(JSON.stringify(['recognition-friday-v1', grant, time]))
        .digest('hex');
    return `${time}.${digest}`;
};

afterEach(() => {
    vi.restoreAllMocks();
});

describe('Friday runner proof', () => {
    it('verifies separate runner authorization for the configured Friday grant', () => {
        vi.spyOn(Date, 'now').mockReturnValue(timestamp);
        expect(verifyRecognitionFridayRun(sign('friday-grant', timestamp), 'friday-grant')).toBe(
            true
        );
        expect(verifyRecognitionFridayRun(sign('tutor-grant', timestamp), 'tutor-grant')).toBe(
            false
        );
        expect(verifyRecognitionFridayRun(sign('tutor-grant', timestamp), 'friday-grant')).toBe(
            false
        );
    });

    it('rejects missing, malformed, and expired runner proofs', () => {
        vi.spyOn(Date, 'now').mockReturnValue(timestamp);
        expect(verifyRecognitionFridayRun(undefined, 'friday-grant')).toBe(false);
        expect(verifyRecognitionFridayRun(['duplicate'], 'friday-grant')).toBe(false);
        expect(
            verifyRecognitionFridayRun(sign('friday-grant', timestamp - 120_001), 'friday-grant')
        ).toBe(false);
        expect(
            verifyRecognitionFridayRun(sign('friday-grant', timestamp + 120_001), 'friday-grant')
        ).toBe(false);
    });
});
