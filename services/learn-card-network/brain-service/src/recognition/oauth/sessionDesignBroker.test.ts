import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readRecognitionBrokerKey } from './runtime';
import {
    RECOGNITION_SESSION_BROKER_PREFIX,
    readRecognitionSessionBrokerSubject,
} from './sessionDesignBroker';

vi.mock('./runtime', () => ({ readRecognitionBrokerKey: vi.fn() }));

const key = Buffer.alloc(32, 1);
const now = 1_800_000_000;
const grantId = '733ef237-163f-4efb-b946-fdac61c45e2b';
const clientId = 'https://chatgpt.com/oauth/client.json';
const subject = 'did:example:learner';

const credential = (expiresAt: number, signingKey = key): string => {
    const payload = Buffer.from(JSON.stringify([grantId, clientId, subject, expiresAt])).toString(
        'base64url'
    );
    const message = RECOGNITION_SESSION_BROKER_PREFIX + payload;
    return `${message}.${createHmac('sha256', signingKey).update(message).digest('base64url')}`;
};

describe('Recognition session broker credentials', () => {
    beforeEach(() => {
        vi.spyOn(Date, 'now').mockReturnValue(now * 1000);
        vi.mocked(readRecognitionBrokerKey).mockReturnValue(key);
    });

    afterEach(() => vi.restoreAllMocks());

    it('resolves the learner only for the authenticated session grant and client', () => {
        const token = credential(now + 30);
        expect(readRecognitionSessionBrokerSubject(token, grantId, clientId)).toBe(subject);
        expect(
            readRecognitionSessionBrokerSubject(token, 'different-grant', clientId)
        ).toBeUndefined();
        expect(
            readRecognitionSessionBrokerSubject(token, grantId, 'different-client')
        ).toBeUndefined();
    });

    it('rejects credentials signed with a different key or when the broker is disabled', () => {
        const untrusted = credential(now + 30, Buffer.alloc(32, 2));
        expect(readRecognitionSessionBrokerSubject(untrusted, grantId, clientId)).toBeUndefined();
        vi.mocked(readRecognitionBrokerKey).mockReturnValue(undefined);
        expect(
            readRecognitionSessionBrokerSubject(credential(now + 30), grantId, clientId)
        ).toBeUndefined();
    });

    it.each([0, 61])('rejects credentials expiring %s seconds from now', offset => {
        expect(
            readRecognitionSessionBrokerSubject(credential(now + offset), grantId, clientId)
        ).toBeUndefined();
    });
});
