import { createHmac, timingSafeEqual } from 'node:crypto';
import { RecognitionPersonalWalletDidValidator } from '@learncard/types';
import { z } from 'zod';

import { readRecognitionBrokerKey } from './runtime';

export const RECOGNITION_PERSONAL_SEND_HEADER = 'x-learncard-recognition-personal-send';
const PERSONAL_SEND_BROKER_PREFIX = 'lc-recognition-personal-v1.';
const payloadPattern = /^[A-Za-z0-9_-]{1,8192}$/u;
const macPattern = /^[A-Za-z0-9_-]{43}$/u;
const assertion = z.tuple([
    z.uuid(),
    z.string().min(1).max(2048),
    RecognitionPersonalWalletDidValidator,
    z.int().positive(),
]);

export type RecognitionPersonalSendAssertion = {
    grantId: string;
    clientId: string;
    subject: string;
    expiresAt: number;
};

/** Authorizes only the private personal-send procedures. */
export const readRecognitionPersonalSendAssertion = (
    header: unknown
): RecognitionPersonalSendAssertion | undefined => {
    if (typeof header !== 'string' || !header.startsWith(PERSONAL_SEND_BROKER_PREFIX))
        return undefined;
    const [payload, mac, extra] = header.slice(PERSONAL_SEND_BROKER_PREFIX.length).split('.');
    if (
        !payload ||
        !payloadPattern.test(payload) ||
        !mac ||
        !macPattern.test(mac) ||
        extra !== undefined
    )
        return undefined;

    const brokerKey = readRecognitionBrokerKey();
    if (!brokerKey) return undefined;
    const expectedMac = createHmac('sha256', brokerKey)
        .update(PERSONAL_SEND_BROKER_PREFIX + payload)
        .digest('base64url');
    if (!timingSafeEqual(Buffer.from(mac), Buffer.from(expectedMac))) return undefined;

    const bytes = Buffer.from(payload, 'base64url');
    if (bytes.toString('base64url') !== payload) return undefined;
    try {
        const [grantId, clientId, subject, expiresAt] = assertion.parse(
            JSON.parse(bytes.toString('utf8'))
        );
        const now = Math.floor(Date.now() / 1000);
        return expiresAt > now && expiresAt <= now + 60
            ? { grantId, clientId, subject, expiresAt }
            : undefined;
    } catch {
        return undefined;
    }
};
