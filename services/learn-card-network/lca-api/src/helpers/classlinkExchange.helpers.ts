import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { isSyntheticEmail } from '@helpers/syntheticEmail.helpers';

import { getClassLinkConfig, getClassLinkTenant } from '@helpers/classlink.config';
import { exchangeClassLinkCode, verifyClassLinkIdToken } from '@helpers/classlink.helpers';
import { classLinkSubjectDigest } from '@helpers/classlinkPii.helpers';
import { classifyClassLinkRole } from '@helpers/classlinkRole.helpers';
import type { PhaseTimer } from '@helpers/phaseTimer.helpers';
import type { ClassLinkClaims, ClassLinkConfig, ClassLinkTenantConfig } from 'types/classlink';

/** Only an explicit verification of the primary email claim can renew the school alias. */
export const getSchoolEmailClaim = (claims: ClassLinkClaims, tenant: ClassLinkTenantConfig) => {
    const claimed = (claims.email?.trim() || claims.or_email?.trim())?.toLowerCase();
    const email =
        claimed && z.string().email().safeParse(claimed).success && !isSyntheticEmail(claimed)
            ? claimed
            : undefined;
    const emailTrusted = Boolean(
        email &&
        claims.email_verified !== false &&
        tenant.allowedEmailDomains.some(domain => domain.toLowerCase() === email.split('@')[1])
    );
    const exactVerified =
        emailTrusted &&
        claims.email_verified === true &&
        claims.email?.trim().toLowerCase() === email;
    return { email, emailTrusted, exactVerified };
};

export const classLinkRedirectUri = z.string().min(1).max(2048);
export const classLinkNonce = z.string().min(1).max(512);

export const classLinkExchangeInput = z
    .object({
        code: z.string().min(1).max(4096),
        codeVerifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
        redirectUri: classLinkRedirectUri,
        nonce: classLinkNonce,
    })
    .strict();

export type ClassLinkExchangeInput = z.infer<typeof classLinkExchangeInput>;

export const requireClassLinkConfig = (redirectUri: string): ClassLinkConfig => {
    const config = getClassLinkConfig();
    if (!config)
        throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message: 'School sign-in is not configured.',
        });
    // Exact matching also supports explicitly registered native custom schemes.
    if (!config.redirectUris.includes(redirectUri)) {
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'This sign-in return address is not allowed.',
        });
    }
    return config;
};

/**
 * Log which api_fields names a district sends (never values) so admins can set the
 * district's stateStudentIdField. Field names are configured by district admins.
 */
const logApiFieldNames = (tenantId: string, apiFields: unknown): void => {
    let fields = apiFields;
    if (typeof fields === 'string') {
        try {
            fields = JSON.parse(fields);
        } catch {
            fields = undefined;
        }
    }
    const names =
        fields && typeof fields === 'object' && !Array.isArray(fields) ? Object.keys(fields) : [];
    console.info('classlink.api_fields', { tenantId, fieldNames: names.slice(0, 50) });
};

export interface VerifiedClassLinkExchange {
    config: ClassLinkConfig;
    claims: ClassLinkClaims;
    tenantId: string;
    tenant: ClassLinkTenantConfig;
    identityKey: string;
}

/**
 * Server-side code exchange plus id_token verification, shared by sign-in and connect.
 * `timer` (optional) records the ClassLink token call and the id_token check as steps.
 */
export const verifyClassLinkExchange = async (
    input: ClassLinkExchangeInput,
    timer?: PhaseTimer
): Promise<VerifiedClassLinkExchange> => {
    const config = requireClassLinkConfig(input.redirectUri);
    const tokens = await exchangeClassLinkCode(input);
    timer?.step('classLinkTokenMs');
    const claims = await verifyClassLinkIdToken(tokens.id_token, { nonce: input.nonce });
    timer?.step('classLinkIdTokenVerifyMs');
    const tenantId = claims.classLink_tenant_id;
    const tenant = getClassLinkTenant(config, tenantId);
    logApiFieldNames(tenantId, claims.api_fields);
    return {
        config,
        claims,
        tenantId,
        tenant,
        identityKey: `classlink:${tenantId}:v1:${classLinkSubjectDigest(tenantId, claims.classLink_sourcedId)}`,
    };
};

export const isClassLinkStudent = (claims: ClassLinkClaims): boolean =>
    classifyClassLinkRole(claims.classLink_role) === 'student';

/**
 * Whether the verified id_token carries a recognized role (`student` or a known non-student
 * role; `classifyClassLinkRole`). The claim is optional, and an unrecognized value (`guest`, a
 * typo) is not a role we can rely on: `isClassLinkStudent` is false but the person may still be
 * a student.
 */
export const hasRecognizedClassLinkRole = (claims: ClassLinkClaims): boolean =>
    classifyClassLinkRole(claims.classLink_role) !== 'unknown';
