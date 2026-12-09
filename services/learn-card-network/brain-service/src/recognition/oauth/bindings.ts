import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX } from '@learncard/types';

import { createAuthGrant } from '@accesslayer/auth-grant/create';
import { deleteAuthGrant } from '@accesslayer/auth-grant/delete';
import { getAuthGrantById, isAuthGrantAssociatedWithProfile } from '@accesslayer/auth-grant/read';
import { associateAuthGrantWithProfile } from '@accesslayer/auth-grant/relationships/create';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { getManagedServiceProfiles } from '@accesslayer/profile/relationships/read';
import { getDidWeb } from '@helpers/did.helpers';
import type { ProfileType } from 'types/profile';

import { getRecognitionDraftTemplateIds } from '../grants';
import { getRecognitionOAuthKv, readRecognitionBrokerKey } from './runtime';

export const RECOGNITION_BROKER_PREFIX = 'lc-recognition-oauth.';
export const RECOGNITION_OAUTH_GRANT_CHALLENGE_PREFIX =
    AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX + 'recognition-oauth-draft:';
const GRANT_TTL_SECONDS = 24 * 60 * 60;
const GRANT_ID = z.uuid();

const connection = z.object({
    actorId: z.string(),
    organizationId: z.string(),
    subject: z.string(),
    clientId: z.string(),
    boostId: z.uuid(),
});
type RecognitionConnection = z.infer<typeof connection>;

const isOrganization = (profile: ProfileType): boolean =>
    profile.isServiceProfile === true &&
    (profile.type === 'organization' || profile.type === undefined);

export const listConsentOrganizations = async (actor: ProfileType): Promise<ProfileType[]> => {
    const organizations = await getManagedServiceProfiles(actor.profileId, { limit: 100 });
    return (isOrganization(actor) ? [actor, ...organizations] : organizations).filter(
        isOrganization
    );
};

export const findConsentOrganization = async (
    actor: ProfileType,
    organizationId: string
): Promise<ProfileType | undefined> => {
    if (actor.profileId === organizationId) return isOrganization(actor) ? actor : undefined;

    const [organization] = await getManagedServiceProfiles(actor.profileId, {
        targetId: organizationId,
        limit: 1,
    });
    return organization && isOrganization(organization) ? organization : undefined;
};

export const createRecognitionConnection = async (
    input: RecognitionConnection,
    clientName: string
): Promise<string> => {
    const kv = getRecognitionOAuthKv();
    const grant = await createAuthGrant({
        name: `Recognition MCP · ${clientName}`.slice(0, 120),
        scope: `recognition:draft:${input.boostId}`,
        status: 'active',
        challenge: RECOGNITION_OAUTH_GRANT_CHALLENGE_PREFIX + randomUUID(),
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + GRANT_TTL_SECONDS * 1000).toISOString(),
    });
    try {
        await associateAuthGrantWithProfile(grant.id, input.organizationId);
        await kv.set(`connection:${grant.id}`, JSON.stringify(input), GRANT_TTL_SECONDS);
        return grant.id;
    } catch (error) {
        await deleteAuthGrant(grant.id);
        throw error;
    }
};

type RecognitionBrokerGrant = {
    id: string;
    profileId: string;
    subject: string;
    templateIds: ReadonlySet<string>;
};

/** This capability belongs exclusively to the first-party MCP-to-Brain connection. */
export const resolveRecognitionBrokerGrant = async (
    token: string,
    domain: string,
    expectedGrant: unknown
): Promise<RecognitionBrokerGrant | undefined> => {
    const [grantId, mac, extra] = token.slice(RECOGNITION_BROKER_PREFIX.length).split('.');
    if (
        extra !== undefined ||
        grantId !== expectedGrant ||
        !GRANT_ID.safeParse(grantId).success ||
        typeof mac !== 'string' ||
        !/^[A-Za-z0-9_-]{43}$/u.test(mac)
    )
        return;

    const key = readRecognitionBrokerKey();
    if (!key) return;

    const saved = await getRecognitionOAuthKv().get(`connection:${grantId}`);
    if (!saved) return;
    const parsed = connection.safeParse(JSON.parse(saved));
    if (!parsed.success) return;
    const { actorId, organizationId, boostId, clientId, subject } = parsed.data;
    const expected = createHmac('sha256', key)
        .update(JSON.stringify([grantId, clientId]))
        .digest('base64url');
    if (!timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return;

    const [grant, associated, actor] = await Promise.all([
        getAuthGrantById(grantId!),
        isAuthGrantAssociatedWithProfile(grantId!, organizationId),
        getProfileByProfileId(actorId),
    ]);
    if (
        !associated ||
        !actor ||
        subject !== getDidWeb(domain, actorId) ||
        !grant?.challenge.startsWith(RECOGNITION_OAUTH_GRANT_CHALLENGE_PREFIX) ||
        grant.status !== 'active' ||
        grant.actAs ||
        !grant.expiresAt ||
        !(Date.parse(grant.expiresAt) > Date.now())
    )
        return;

    const templateIds = getRecognitionDraftTemplateIds(grant.scope);
    if (templateIds?.size !== 1 || !templateIds.has(boostId)) return;
    if (!(await findConsentOrganization(actor, organizationId))) return;

    return { id: grant.id, profileId: organizationId, subject, templateIds };
};
