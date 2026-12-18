import { exportJWK, generateKeyPair, SignJWT, type JWK, type JWTHeaderParameters } from 'jose';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createStagingTokenVerifier } from './staging-token';

const issuerUrl = 'https://issuer.example';
const resourceUrl = 'https://recognition.example/';
const jwksUrl = issuerUrl + '/.well-known/jwks.json';
const options = { issuerUrl, resourceUrl, jwksUrl };

const subject = 'did:example:pilot-owner';
const clientId = 'pilot-client';
const grantId = 'pilot-draft-grant';

const fetchJwks = vi.fn<typeof fetch>();
let issuerKeys: Awaited<ReturnType<typeof generateKeyPair>>;
let otherKeys: Awaited<ReturnType<typeof generateKeyPair>>;
let issuerJwk: JWK;

const issueFixture = (
    claims: Record<string, unknown> = {},
    header: Partial<JWTHeaderParameters> = {},
    signingKey = issuerKeys.privateKey
): Promise<string> => {
    const now = Math.floor(Date.now() / 1000);

    return new SignJWT({
        iss: issuerUrl,
        aud: resourceUrl,
        sub: subject,
        client_id: clientId,
        grant_id: grantId,
        scope: 'recognition:draft',
        jti: 'pilot-token',
        iat: now,
        exp: now + 300,
        ...claims,
    })
        .setProtectedHeader({ alg: 'ES256', kid: 'test-issuer-key', typ: 'at+jwt', ...header })
        .sign(signingKey);
};

beforeAll(async () => {
    [issuerKeys, otherKeys] = await Promise.all([
        generateKeyPair('ES256'),
        generateKeyPair('ES256'),
    ]);
    issuerJwk = { ...(await exportJWK(issuerKeys.publicKey)), kid: 'test-issuer-key' };
});

beforeEach(() => {
    fetchJwks.mockReset().mockImplementation(async () => Response.json({ keys: [issuerJwk] }));
    vi.stubGlobal('fetch', fetchJwks);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('staging Recognition token verification', () => {
    it.each(['at+jwt', 'application/at+jwt'])('maps a signed %s access token', async typ => {
        const verify = createStagingTokenVerifier(options);
        const exp = Math.floor(Date.now() / 1000) + 300;

        await expect(
            verify(await issueFixture({ exp, author_grant_id: 'unneeded' }, { typ }))
        ).resolves.toEqual({
            issuer: issuerUrl,
            audience: resourceUrl,
            subject,
            clientId,
            grantId,
            scopes: ['recognition:draft'],
            expiresAt: exp,
        });
        expect(fetchJwks).toHaveBeenCalledExactlyOnceWith(
            jwksUrl,
            expect.objectContaining({
                credentials: 'omit',
                redirect: 'error',
                signal: expect.any(AbortSignal),
            })
        );
        const init = fetchJwks.mock.calls[0]?.[1];
        expect(new Headers(init?.headers).has('authorization')).toBe(false);
        expect(new Headers(init?.headers).has('cookie')).toBe(false);
    });

    it('maps the signed personal profile marker', async () => {
        const verify = createStagingTokenVerifier(options);
        const token = await issueFixture({ personal_profile_id: 'alex-rivera' });

        await expect(verify(token)).resolves.toMatchObject({
            personalProfileId: 'alex-rivera',
            scopes: ['recognition:draft'],
        });
    });

    it('accepts the signed in-chat permission only on a personal token', async () => {
        const verify = createStagingTokenVerifier(options);
        await expect(
            verify(
                await issueFixture({
                    personal_profile_id: 'alex-rivera',
                    personal_send_in_chat: true,
                })
            )
        ).resolves.toMatchObject({ personalSendInChat: true, personalProfileId: 'alex-rivera' });
        await expect(
            verify(await issueFixture({ personal_send_in_chat: true }))
        ).resolves.toBeNull();
    });

    it.each([
        ['wrong issuer', { iss: 'https://other-issuer.example' }],
        ['wrong audience', { aud: 'https://passport.example/' }],
        ['audience without the exact root slash', { aud: 'https://recognition.example' }],
        ['multiple audiences', { aud: [resourceUrl, 'https://passport.example/'] }],
        ['expired token', { exp: 1 }],
        ['missing expiration', { exp: undefined }],
        ['missing subject', { sub: undefined }],
        ['missing client', { client_id: undefined }],
        ['malformed grant ID', { grant_id: ' pilot-draft-grant' }],
        ['malformed scopes', { scope: ['recognition:draft'] }],
        ['scope with a newline', { scope: 'recognition:draft other\n' }],
        ['missing token ID', { jti: undefined }],
        ['malformed personal profile ID', { personal_profile_id: '@alex-rivera' }],
        ['reserved personal profile ID', { personal_profile_id: 'sample-alex' }],
    ])('rejects a signed token with %s', async (_description, claims) => {
        const verify = createStagingTokenVerifier(options);
        await expect(verify(await issueFixture(claims))).resolves.toBeNull();
    });

    it('maps personal template authority only on a signed personal chat token', async () => {
        const verify = createStagingTokenVerifier(options);
        const extras = { personal_profile_id: 'learner', personal_templates_enabled: true };

        await expect(verify(await issueFixture(extras))).resolves.toBeNull();
        await expect(
            verify(await issueFixture({ ...extras, personal_send_in_chat: true }))
        ).resolves.toMatchObject({
            personalProfileId: 'learner',
            personalSendInChat: true,
            templatesEnabled: true,
        });
    });

    describe('session design opt-in', () => {
        const now = 1_800_000_000;

        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(now * 1000);
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it('accepts a token from an issuer clock up to 30 seconds ahead', async () => {
            const verify = createStagingTokenVerifier(options);
            const token = await issueFixture({
                session_design_opt_in: true,
                iat: now + 30,
                exp: now + 30 + 15 * 60,
            });

            await expect(verify(token)).resolves.toMatchObject({
                expiresAt: now + 30 + 15 * 60,
                sessionDesignOptIn: true,
            });
        });

        it.each([
            ['an issuer clock more than 30 seconds ahead', now + 31, now + 31 + 15 * 60],
            ['a lifetime above 15 minutes', now + 30, now + 30 + 15 * 60 + 1],
            ['a token that already expired', now - 60, now],
            ['an expiry before issuance', now + 30, now + 29],
        ])('rejects %s', async (_description, iat, exp) => {
            const verify = createStagingTokenVerifier(options);
            const token = await issueFixture({ session_design_opt_in: true, iat, exp });
            await expect(verify(token)).resolves.toBeNull();
        });
    });

    it('rejects an ID token and an unexpected token signature', async () => {
        const verify = createStagingTokenVerifier(options);

        await expect(verify(await issueFixture({}, { typ: 'JWT' }))).resolves.toBeNull();
        await expect(verify(await issueFixture({}, {}, otherKeys.privateKey))).resolves.toBeNull();
    });

    it('selects keys only from the configured JWKS', async () => {
        const verify = createStagingTokenVerifier(options);
        const token = await issueFixture(
            {},
            {
                jku: 'https://other-issuer.example/keys',
                jwk: await exportJWK(otherKeys.publicKey),
            },
            otherKeys.privateKey
        );

        await expect(verify(token)).resolves.toBeNull();
        expect(fetchJwks.mock.calls.map(([url]) => url)).toEqual([jwksUrl]);
    });

    it('refuses a configured JWKS URL containing credentials', () => {
        expect(() =>
            createStagingTokenVerifier({ ...options, jwksUrl: 'https://user@issuer.example/keys' })
        ).toThrow('without credentials');
    });

    it('returns a sanitized availability error when the trusted JWKS fails', async () => {
        fetchJwks.mockRejectedValueOnce(new TypeError('private upstream details'));
        const verify = createStagingTokenVerifier(options);

        const verification = verify(await issueFixture());
        await expect(verification).rejects.toThrow('Recognition signing keys are unavailable');
        await expect(verification).rejects.not.toHaveProperty('cause');
        await expect(verify(await issueFixture())).resolves.not.toBeNull();
    });
});
