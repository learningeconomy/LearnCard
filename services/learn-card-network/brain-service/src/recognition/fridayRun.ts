import { createHmac, timingSafeEqual } from 'node:crypto';

import { environment } from '@environment';

const MAX_FRIDAY_PROOF_AGE_MS = 2 * 60 * 1000;

/** Verify the runner independently of the agent's draft grant. The shared key stays off the wire. */
export const verifyRecognitionFridayRun = (header: unknown, grantId: string): boolean => {
    const secret = environment.RECOGNITION_FRIDAY_RUN_SECRET;
    if (
        !secret ||
        grantId !== environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID ||
        grantId === environment.RECOGNITION_NOTIFICATION_GRANT_ID ||
        typeof header !== 'string'
    ) {
        return false;
    }

    const [, timestampText, digest] = /^(\d{13})\.([0-9a-f]{64})$/.exec(header) ?? [];
    if (!timestampText || !digest) return false;

    const timestamp = Number(timestampText);
    if (Math.abs(Date.now() - timestamp) > MAX_FRIDAY_PROOF_AGE_MS) return false;

    const expected = createHmac('sha256', Buffer.from(secret, 'hex'))
        .update(JSON.stringify(['recognition-friday-v1', grantId, timestamp]))
        .digest();
    return timingSafeEqual(expected, Buffer.from(digest, 'hex'));
};
