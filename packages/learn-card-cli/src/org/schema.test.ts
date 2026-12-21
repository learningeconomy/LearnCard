import { describe, expect, it } from 'vitest';
import { OrgSpecValidator } from './schema';

const validSpec = {
    issuer: {
        profileId: 'scde',
        displayName: 'South Carolina Department of Education',
        signingAuthority: { type: 'learncard-hosted', name: 'scde-clr' },
    },
    profileManager: {
        displayName: 'SC Districts',
        managed: [{ profileId: 'sc-greenville', displayName: 'Greenville County Schools' }],
    },
    serviceAccounts: [
        {
            name: 'ea-clr-issuer',
            scopes: ['inbox:write', 'inbox:read', 'credentials:write', 'credentials:read'],
            expiresAt: '2027-06-30',
        },
    ],
    webhooks: [{ url: 'https://clr.example.org/learncard/webhook' }],
};

describe('OrgSpecValidator', () => {
    it.each([
        ['read-only', 'READ_ONLY'],
        ['issuer', 'issuer'],
        ['Issuer', 'issuer'],
    ])('rejects duplicate normalized secrets keys: %s / %s', (first, second) => {
        const result = OrgSpecValidator.safeParse({
            ...validSpec,
            serviceAccounts: [first, second].map(name => ({ name, scopes: ['inbox:read'] })),
        });
        expect(result.success).toBe(false);
        if (!result.success)
            expect(result.error.issues).toContainEqual(
                expect.objectContaining({
                    path: ['serviceAccounts', 1, 'name'],
                    message: expect.stringContaining('Duplicate service-account secrets key'),
                })
            );
    });

    it('accepts distinct normalized secrets keys', () => {
        expect(
            OrgSpecValidator.safeParse({
                ...validSpec,
                serviceAccounts: ['read-only', 'write-only'].map(name => ({
                    name,
                    scopes: ['inbox:read'],
                })),
            }).success
        ).toBe(true);
    });

    it('accepts a fully-populated spec', () => {
        const result = OrgSpecValidator.safeParse(validSpec);
        expect(result.success).toBe(true);
    });

    it('accepts the minimal issuer-only spec', () => {
        const result = OrgSpecValidator.safeParse({ issuer: validSpec.issuer });
        expect(result.success).toBe(true);
    });

    it('rejects a self-hosted signing authority missing endpoint/did', () => {
        const result = OrgSpecValidator.safeParse({
            issuer: {
                ...validSpec.issuer,
                signingAuthority: { type: 'self-hosted', name: 'my-issuer' },
            },
        });
        expect(result.success).toBe(false);
    });

    it('accepts a valid self-hosted signing authority', () => {
        const result = OrgSpecValidator.safeParse({
            issuer: {
                ...validSpec.issuer,
                signingAuthority: {
                    type: 'self-hosted',
                    name: 'my-issuer',
                    endpoint: 'https://issuer.example/api',
                    did: 'did:web:issuer.example',
                },
            },
        });
        expect(result.success).toBe(true);
    });

    it('rejects an unknown scope resource', () => {
        const result = OrgSpecValidator.safeParse({
            ...validSpec,
            serviceAccounts: [{ name: 'ea-clr-issuer', scopes: ['unicorns:write'] }],
        });
        expect(result.success).toBe(false);
        if (!result.success)
            expect(
                result.error.issues.some(issue => issue.message.includes('Unknown scope resource'))
            ).toBe(true);
    });

    it('rejects a malformed scope action', () => {
        const result = OrgSpecValidator.safeParse({
            ...validSpec,
            serviceAccounts: [{ name: 'ea-clr-issuer', scopes: ['boosts:admin'] }],
        });
        expect(result.success).toBe(false);
    });

    it('rejects a signing authority name that is too long', () => {
        const result = OrgSpecValidator.safeParse({
            issuer: {
                ...validSpec.issuer,
                signingAuthority: { type: 'learncard-hosted', name: 'this-name-is-way-too-long' },
            },
        });
        expect(result.success).toBe(false);
    });

    it('rejects a signing authority name with uppercase or invalid characters', () => {
        const result = OrgSpecValidator.safeParse({
            issuer: {
                ...validSpec.issuer,
                signingAuthority: { type: 'learncard-hosted', name: 'SCDE_CLR' },
            },
        });
        expect(result.success).toBe(false);
    });

    it('rejects a profileId that is too short', () => {
        const result = OrgSpecValidator.safeParse({
            issuer: { ...validSpec.issuer, profileId: 'ab' },
        });
        expect(result.success).toBe(false);
    });

    it('rejects a profileId with uppercase or invalid characters', () => {
        const result = OrgSpecValidator.safeParse({
            issuer: { ...validSpec.issuer, profileId: 'SCDE_Org!' },
        });
        expect(result.success).toBe(false);
    });

    it('rejects a webhook URL that is not https', () => {
        const result = OrgSpecValidator.safeParse({
            ...validSpec,
            webhooks: [{ url: 'http://clr.example.org/webhook' }],
        });
        expect(result.success).toBe(false);
    });

    it('defaults profileManager.managed to an empty array when omitted', () => {
        const result = OrgSpecValidator.safeParse({
            issuer: validSpec.issuer,
            profileManager: { displayName: 'SC Districts' },
        });
        expect(result.success).toBe(true);
        if (result.success) expect(result.data.profileManager?.managed).toEqual([]);
    });

    it.each([
        [
            'profileManager.managedProfiles',
            { profileManager: { displayName: 'SC Districts', managedProfiles: [] } },
            ['profileManager'],
        ],
        [
            'issuer.signingAuthority.endpoint on a hosted signer',
            {
                issuer: {
                    ...validSpec.issuer,
                    signingAuthority: {
                        type: 'learncard-hosted',
                        name: 'scde-clr',
                        endpoint: 'https://x',
                    },
                },
            },
            ['issuer', 'signingAuthority'],
        ],
        [
            'serviceAccounts[].scope',
            { serviceAccounts: [{ name: 'a', scope: ['inbox:read'] }] },
            ['serviceAccounts', 0],
        ],
        ['top-level typo', { webhook: [{ url: 'https://x' }] }, []],
    ])('rejects unknown keys instead of silently dropping them: %s', (_label, override, path) => {
        const result = OrgSpecValidator.safeParse({ ...validSpec, ...override });
        expect(result.success).toBe(false);
        if (!result.success)
            expect(result.error.issues).toContainEqual(
                expect.objectContaining({ code: 'unrecognized_keys', path })
            );
    });
});

describe('serviceAccounts[].actAs', () => {
    it('accepts "*" when a profileManager is present', () => {
        const result = OrgSpecValidator.safeParse({
            ...validSpec,
            serviceAccounts: [{ ...validSpec.serviceAccounts[0], actAs: '*' }],
        });
        expect(result.success).toBe(true);
    });

    it('accepts a list of profileIds that are all managed', () => {
        const result = OrgSpecValidator.safeParse({
            ...validSpec,
            serviceAccounts: [{ ...validSpec.serviceAccounts[0], actAs: ['sc-greenville'] }],
        });
        expect(result.success).toBe(true);
    });

    it('rejects a list naming a profileId that is not managed', () => {
        const result = OrgSpecValidator.safeParse({
            ...validSpec,
            serviceAccounts: [
                { ...validSpec.serviceAccounts[0], actAs: ['sc-greenville', 'sc-north'] },
            ],
        });
        expect(result.success).toBe(false);
        if (!result.success) {
            const issue = result.error.issues.find(i => i.message.includes('sc-north'));
            expect(issue?.message).toBe('"sc-north" is not a managed profile in this spec');
            expect(issue?.path).toEqual(['serviceAccounts', 0, 'actAs']);
        }
    });

    it('rejects "*" when there is no profileManager', () => {
        const result = OrgSpecValidator.safeParse({
            issuer: validSpec.issuer,
            serviceAccounts: [{ ...validSpec.serviceAccounts[0], actAs: '*' }],
        });
        expect(result.success).toBe(false);
        if (!result.success)
            expect(
                result.error.issues.some(issue => issue.message.includes('profileManager'))
            ).toBe(true);
    });
});

describe('examples/*.network.yaml', () => {
    it('every shipped example parses', async () => {
        const fs = await import('node:fs/promises');
        const path = await import('node:path');
        const { loadOrgSpec } = await import('./load');
        const dir = path.resolve(__dirname, '../../examples');
        const files = (await fs.readdir(dir)).filter(f => f.endsWith('.network.yaml'));
        expect(files.length).toBeGreaterThanOrEqual(5);
        for (const file of files) {
            const spec = await loadOrgSpec(path.join(dir, file));
            expect(spec.issuer.profileId, file).toBeTruthy();
        }
    });
});

describe('referral outcome modes', () => {
    const parse = (outcomes: unknown, delivery?: { readable: boolean }) =>
        OrgSpecValidator.safeParse({
            issuer: {
                profileId: 'example-program',
                displayName: 'Example Program',
                signingAuthority: {
                    type: 'self-hosted',
                    name: 'example',
                    did: 'did:web:example.org',
                    endpoint: 'https://example.org/signer',
                },
            },
            referralPrograms: [
                {
                    name: 'Example',
                    partner: 'example-program',
                    referrers: ['example-referrer'],
                    outcomes,
                    delivery,
                },
            ],
        });
    it('accepts uploads with only the mode, or with a valid owner-supplied issuer policy', () => {
        expect(parse({ mode: 'learner-uploaded' }).success).toBe(true);
        expect(
            parse(
                { mode: 'learner-uploaded', expectedIssuers: ['did:web:issuer.example'] },
                { readable: true }
            ).success
        ).toBe(true);
    });
    it.each([
        {},
        { mode: 'typo' },
        { issuer: 'example-program' },
        { category: 'Achievement' },
        { mode: 'learner-uploaded', issuer: 'example-writer' },
        { mode: 'learner-uploaded', category: 'Achievement' },
        { mode: 'learner-uploaded', required: true },
        { mode: 'learner-uploaded', expectedIssuers: ['example-writer'] },
        {
            issuer: 'example-program',
            category: 'Achievement',
            expectedIssuers: ['did:web:issuer.example'],
        },
    ])('rejects incomplete or mixed outcome settings %j', outcomes => {
        expect(parse(outcomes).success).toBe(false);
    });
    it('prevents enabling delivery for a recipient shared with a non-readable program', () => {
        const spec = parse({ mode: 'learner-uploaded' }).data!;
        const uploaded = spec.referralPrograms![0]!;
        const direct = {
            ...uploaded,
            name: 'Direct example',
            outcomes: { issuer: uploaded.partner, category: 'Achievement' },
        };
        expect(
            OrgSpecValidator.safeParse({ ...spec, referralPrograms: [direct, uploaded] }).success
        ).toBe(false);
        expect(
            OrgSpecValidator.safeParse({
                ...spec,
                referralPrograms: [{ ...direct, delivery: { readable: true } }, uploaded],
            }).success
        ).toBe(true);
    });
    it('rejects disabling readable delivery for uploads', () => {
        expect(
            parse({ mode: 'learner-uploaded' }, { readable: false }).error?.issues
        ).toContainEqual(
            expect.objectContaining({ path: ['referralPrograms', 0, 'delivery', 'readable'] })
        );
    });
});
