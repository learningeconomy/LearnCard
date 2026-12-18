import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTenantFromRequest } from '@learncard/email-templates';

const mocks = vi.hoisted(() => ({
    sendCredential: vi.fn(),
    logCredentialSent: vi.fn(),
    lookup: vi.fn(),
    /** Replaces the lint's arguments, to force a real failure inside the real lint. */
    lintArgs: undefined as undefined | ((args: Record<string, unknown>) => Record<string, unknown>),
}));

vi.mock('@sentry/serverless', () => ({
    Handlers: {
        trpcMiddleware:
            () =>
            async (opts: { next: () => Promise<unknown> }): Promise<unknown> =>
                opts.next(),
    },
    configureScope: vi.fn(),
    setUser: vi.fn(),
}));
vi.mock('@accesslayer/profile/read', () => ({
    getProfileByDid: mocks.lookup,
    getProfileByProfileId: mocks.lookup,
    localUsersProfileId: () => null,
}));
vi.mock('@helpers/rateLimit.helpers', () => ({ enforceRateLimits: vi.fn() }));
vi.mock('@helpers/connection.helpers', () => ({ isRelationshipBlocked: async () => false }));
vi.mock('@helpers/activity.helpers', () => ({ logCredentialSent: mocks.logCredentialSent }));
vi.mock('@helpers/credential.helpers', () => ({
    sendCredential: mocks.sendCredential,
    acceptCredential: vi.fn(),
}));
vi.mock('@helpers/did.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/did.helpers')>()),
    getProfileIdFromString: async (id: string) => id,
}));
vi.mock('@helpers/credential-conformance.helpers', async importOriginal => {
    const actual = await importOriginal<typeof import('@helpers/credential-conformance.helpers')>();
    return {
        ...actual,
        runSendConformanceLint: (args: Parameters<typeof actual.runSendConformanceLint>[0]) =>
            actual.runSendConformanceLint(
                mocks.lintArgs
                    ? (mocks.lintArgs(args as unknown as Record<string, unknown>) as typeof args)
                    : args
            ),
    };
});

import { credentialsRouter } from './credentials';
import type { Context } from './index';

const SENDER = { profileId: 'example-issuer', did: 'did:key:issuer', displayName: 'Issuer' };
const RECIPIENT = { profileId: 'student', did: 'did:key:student', displayName: 'Student' };
const RECIPIENT_DID_WEB = 'did:web:example.com:users:student';
const URI = 'lc:network:example.com/trpc:credential:abc';

const clr = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    '@context': [
        'https://www.w3.org/ns/credentials/v2',
        'https://purl.imsglobal.org/spec/clr/v2p0/context.json',
    ],
    id: 'urn:uuid:7f1f4b6e-0000-4000-8000-000000000001',
    type: ['VerifiableCredential', 'ClrCredential'],
    issuer: { id: 'did:web:records.example.org', name: 'Example State Transcript Issuer' },
    validFrom: '2020-01-01T00:00:00.000Z',
    name: 'Sample Student Transcript',
    credentialSubject: { id: RECIPIENT_DID_WEB, type: ['ClrSubject'] },
    proof: {
        type: 'DataIntegrityProof',
        proofPurpose: 'assertionMethod',
        verificationMethod: 'did:web:records.example.org#key-1',
        created: '2020-01-01T00:00:00.000Z',
        proofValue: 'z123',
    },
    ...overrides,
});

const ctx: Context = {
    domain: 'example.com',
    tenant: resolveTenantFromRequest({}),
    user: { did: SENDER.did, isChallengeValid: true, scope: '*:*' },
};

const send = (credential: Record<string, unknown>): Promise<string> =>
    credentialsRouter
        .createCaller(ctx)
        .sendCredential({ profileId: RECIPIENT.profileId, credential } as never);

describe('credential send conformance lint', () => {
    beforeEach(() => {
        mocks.lintArgs = undefined;
        mocks.sendCredential.mockReset().mockResolvedValue(URI);
        mocks.logCredentialSent.mockReset().mockResolvedValue('activity-1');
        mocks.lookup
            .mockReset()
            .mockImplementation(async (key: string) =>
                key === SENDER.did ? SENDER : key === RECIPIENT.profileId ? RECIPIENT : SENDER
            );
    });

    const conformanceLines = (spy: {
        mock: { calls: unknown[][] };
    }): Array<Record<string, unknown>> =>
        spy.mock.calls
            .map(([line]): string => (typeof line === 'string' ? line : ''))
            .filter((line: string) => line.includes('CREDENTIAL_CONFORMANCE'))
            .map((line: string) => JSON.parse(line) as Record<string, unknown>);

    it.each([
        ['a conforming CLR', clr(), 'clean'],
        [
            'a CLR with a future start date',
            clr({ validFrom: '2999-01-01T00:00:00.000Z' }),
            'issues',
        ],
        ['an unsigned CLR', clr({ proof: undefined }), 'issues'],
        [
            'a CLR with uninspected nested records',
            clr({
                credentialSubject: {
                    id: RECIPIENT_DID_WEB,
                    verifiableCredential: Array.from({ length: 501 }, () => clr()),
                },
            }),
            'incomplete',
        ],
        [
            'an encrypted credential',
            { protected: 'eyJ', iv: 'a', ciphertext: 'b', tag: 'c', recipients: [] },
            'encrypted_skipped',
        ],
        [
            'a credential that is neither CLR nor Open Badge',
            {
                '@context': ['https://www.w3.org/2018/credentials/v1'],
                type: ['VerifiableCredential'],
                issuer: 'did:key:issuer',
                issuanceDate: '2020-01-01T00:00:00Z',
                credentialSubject: { id: RECIPIENT_DID_WEB },
            },
            undefined,
        ],
    ])('returns the same send result for %s', async (_case, credential, outcome) => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        await expect(send(credential)).resolves.toBe(URI);
        expect(mocks.sendCredential).toHaveBeenCalledTimes(1);
        // The credential reaches storage exactly as sent.
        expect(mocks.sendCredential.mock.calls[0]?.[2]).toEqual(credential);

        const lines = conformanceLines(info);
        if (outcome === undefined) expect(lines).toEqual([]);
        else
            expect(lines).toEqual([
                expect.objectContaining({ outcome, senderProfileId: SENDER.profileId }),
            ]);
        const serialized = JSON.stringify(lines);
        for (const secret of [RECIPIENT.profileId, RECIPIENT_DID_WEB, URI, 'Sample Student']) {
            expect(serialized).not.toContain(secret);
        }
        info.mockRestore();
    });

    it('compares the subject with the recipient network DID', async () => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        await send(clr({ credentialSubject: { id: 'did:key:someone-else' } }));
        await send(clr({ credentialSubject: { id: RECIPIENT.did } }));
        expect(conformanceLines(info).map(line => line.codes)).toEqual([
            ['subject_id_not_recipient'],
            [],
        ]);
        info.mockRestore();
    });

    it('keeps the send result when the lint throws or its log fails', async () => {
        // A real throw inside the lint: a start date compared with an unusable clock.
        mocks.lintArgs = args => ({ ...args, now: Symbol('unusable clock') });
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        await expect(send(clr())).resolves.toBe(URI);
        expect(conformanceLines(info)).toEqual([
            expect.objectContaining({ outcome: 'lint_failed', errorName: 'TypeError' }),
        ]);

        mocks.lintArgs = undefined;
        info.mockImplementation(() => {
            throw new Error('log sink down');
        });
        await expect(send(clr())).resolves.toBe(URI);
        info.mockRestore();
    });

    it('does not lint a send that failed', async () => {
        mocks.sendCredential.mockRejectedValue(new Error('storage down'));
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        await expect(send(clr())).rejects.toThrow('storage down');
        expect(conformanceLines(info)).toEqual([]);
        info.mockRestore();
    });
});
