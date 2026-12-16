import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import { readRecognitionBrokerKey } from './runtime';

export const RECOGNITION_SESSION_BROKER_PREFIX = 'lc-recognition-session-broker.';

const encodedPayload = /^[A-Za-z0-9_-]{1,8192}$/u;
const encodedMac = /^[A-Za-z0-9_-]{43}$/u;
const assertion = z.tuple([z.uuid(), z.string().min(1), z.string().min(1), z.int().positive()]);

/** Accepts a first-party MCP assertion scoped to the selected grant and client. */
export const readRecognitionSessionBrokerSubject = (
    token: string,
    grantId: string,
    clientId: string
): string | undefined => {
    if (!token.startsWith(RECOGNITION_SESSION_BROKER_PREFIX)) return;
    const [payload, mac, extra] = token.slice(RECOGNITION_SESSION_BROKER_PREFIX.length).split('.');
    if (
        !payload ||
        !encodedPayload.test(payload) ||
        mac?.length !== 43 ||
        !encodedMac.test(mac) ||
        extra !== undefined
    ) {
        return;
    }

    const key = readRecognitionBrokerKey();
    if (!key) return;
    const expectedMac = createHmac('sha256', key)
        .update(RECOGNITION_SESSION_BROKER_PREFIX + payload)
        .digest('base64url');
    if (!timingSafeEqual(Buffer.from(mac), Buffer.from(expectedMac))) return;

    const bytes = Buffer.from(payload, 'base64url');
    if (bytes.toString('base64url') !== payload) return;
    try {
        const [boundGrantId, boundClientId, subject, expiresAt] = assertion.parse(
            JSON.parse(bytes.toString('utf8'))
        );
        const now = Math.floor(Date.now() / 1000);
        if (
            boundGrantId === grantId &&
            boundClientId === clientId &&
            expiresAt > now &&
            expiresAt <= now + 60
        ) {
            return subject;
        }
    } catch {
        return;
    }
    return undefined;
};
