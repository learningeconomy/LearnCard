import { randomUUID } from 'node:crypto';

import {
    RecognitionPersonalProfileIdValidator,
    RecognitionPersonalWalletDidValidator,
} from '@learncard/types';
import { z } from 'zod';

import type { OAuthKv } from '../../oauth/kv';

const PERSONAL_SEND_GRANT_TTL_SECONDS = 30 * 24 * 60 * 60;

const grantSchema = z.object({
    grantId: z.uuid(),
    clientId: z.string().min(1).max(2048),
    subject: RecognitionPersonalWalletDidValidator,
    profileId: RecognitionPersonalProfileIdValidator,
    templatesEnabled: z.literal(true).optional(),
    expiresAt: z.int().positive(),
});

export type RecognitionPersonalSendGrant = z.infer<typeof grantSchema>;

type PersonalSendGrantBinding = Pick<
    RecognitionPersonalSendGrant,
    'clientId' | 'subject' | 'profileId' | 'templatesEnabled'
>;

const grantKey = (grantId: string): string => 'personal-send-grant:' + grantId;
const currentSeconds = (): number => Math.floor(Date.now() / 1000);

export const createPersonalSendGrant = async (
    kv: OAuthKv,
    binding: PersonalSendGrantBinding,
    now = currentSeconds()
): Promise<string> => {
    const grant = grantSchema.parse({
        ...binding,
        grantId: randomUUID(),
        expiresAt: now + PERSONAL_SEND_GRANT_TTL_SECONDS,
    });
    if (
        !(await kv.setIfAbsent(
            grantKey(grant.grantId),
            JSON.stringify(grant),
            PERSONAL_SEND_GRANT_TTL_SECONDS
        ))
    ) {
        throw new Error('Recognition personal send grant already exists');
    }
    return grant.grantId;
};

export const readPersonalSendGrant = async (
    kv: OAuthKv,
    grantId: string,
    now = currentSeconds()
): Promise<RecognitionPersonalSendGrant | undefined> => {
    if (!z.uuid().safeParse(grantId).success) return;
    const raw = await kv.get(grantKey(grantId));
    if (!raw) return;
    const grant = grantSchema.parse(JSON.parse(raw));
    return grant.grantId === grantId && grant.expiresAt > now ? grant : undefined;
};

export const revokePersonalSendGrant = (kv: OAuthKv, grantId: string): Promise<void> =>
    kv.delete(grantKey(grantId));
