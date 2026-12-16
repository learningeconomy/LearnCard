import { createHmac } from 'node:crypto';
import { canonicalizeCredentialJson } from '@learncard/helpers';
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
const draftPath = 'recognition.draftRecognition';
const batchPath = 'recognition.assembleBatch';
const draftInput = {
    boostId: '5e916240-95e0-418b-a429-a87924caf28a',
    recipientProfileId: 'recipient',
    idempotencyKey: 'b'.repeat(64),
    evidenceRefs: ['PR-42'],
};
const batchInput = { draftIds: ['fd978fc6-579e-41ae-98f0-b8fe4db672c7'] };

const sign = (
    grant: string,
    time: number,
    path = draftPath,
    input: unknown = draftInput
): string => {
    const digest = createHmac(
        'sha256',
        Buffer.from(testEnvironment.RECOGNITION_FRIDAY_RUN_SECRET, 'hex')
    )
        .update(canonicalizeCredentialJson(['recognition-friday-v2', grant, time, path, input]))
        .digest('hex');
    return `${time}.${digest}`;
};

afterEach(() => {
    vi.restoreAllMocks();
});

describe('Friday runner proof', () => {
    it('verifies separate runner authorization for the configured Friday grant', () => {
        vi.spyOn(Date, 'now').mockReturnValue(timestamp);
        expect(
            verifyRecognitionFridayRun(
                sign('friday-grant', timestamp),
                'friday-grant',
                draftPath,
                draftInput
            )
        ).toBe(true);
        expect(
            verifyRecognitionFridayRun(
                sign('tutor-grant', timestamp),
                'tutor-grant',
                draftPath,
                draftInput
            )
        ).toBe(false);
        expect(
            verifyRecognitionFridayRun(
                sign('tutor-grant', timestamp),
                'friday-grant',
                draftPath,
                draftInput
            )
        ).toBe(false);
    });

    it('binds the proof to the operation and the validated request', () => {
        vi.spyOn(Date, 'now').mockReturnValue(timestamp);
        const draftProof = sign('friday-grant', timestamp);
        const batchProof = sign('friday-grant', timestamp, batchPath, batchInput);
        expect(verifyRecognitionFridayRun(draftProof, 'friday-grant', batchPath, batchInput)).toBe(
            false
        );
        expect(
            verifyRecognitionFridayRun(draftProof, 'friday-grant', draftPath, {
                ...draftInput,
                recipientProfileId: 'other-recipient',
            })
        ).toBe(false);
        expect(
            verifyRecognitionFridayRun(draftProof, 'friday-grant', draftPath, {
                ...draftInput,
                evidenceRefs: ['PR-43'],
            })
        ).toBe(false);
        expect(
            verifyRecognitionFridayRun(draftProof, 'friday-grant', draftPath, {
                ...draftInput,
                unrecognized: true,
            })
        ).toBe(false);
        expect(verifyRecognitionFridayRun(batchProof, 'friday-grant', batchPath, batchInput)).toBe(
            true
        );
        expect(
            verifyRecognitionFridayRun(batchProof, 'friday-grant', batchPath, {
                draftIds: ['5e916240-95e0-418b-a429-a87924caf28a'],
            })
        ).toBe(false);
    });

    it('accepts equivalent field order and exact request retries', () => {
        vi.spyOn(Date, 'now').mockReturnValue(timestamp);
        const proof = sign('friday-grant', timestamp);
        const equivalent = {
            evidenceRefs: draftInput.evidenceRefs,
            idempotencyKey: draftInput.idempotencyKey,
            recipientProfileId: draftInput.recipientProfileId,
            boostId: draftInput.boostId,
        };
        expect(verifyRecognitionFridayRun(proof, 'friday-grant', draftPath, equivalent)).toBe(true);
        expect(verifyRecognitionFridayRun(proof, 'friday-grant', draftPath, draftInput)).toBe(true);
    });

    it('rejects missing, malformed, and expired runner proofs', () => {
        vi.spyOn(Date, 'now').mockReturnValue(timestamp);
        expect(verifyRecognitionFridayRun(undefined, 'friday-grant', draftPath, draftInput)).toBe(
            false
        );
        expect(
            verifyRecognitionFridayRun(['duplicate'], 'friday-grant', draftPath, draftInput)
        ).toBe(false);
        expect(
            verifyRecognitionFridayRun(
                sign('friday-grant', timestamp - 120_001),
                'friday-grant',
                draftPath,
                draftInput
            )
        ).toBe(false);
        expect(
            verifyRecognitionFridayRun(
                sign('friday-grant', timestamp + 120_001),
                'friday-grant',
                draftPath,
                draftInput
            )
        ).toBe(false);
    });
});
