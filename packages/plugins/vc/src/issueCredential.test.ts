import { vi } from 'vitest';
vi.mock('multiformats/bases/base58', () => ({ base58btc: {} }));
vi.mock('multiformats/bases/base64', () => ({ base64url: {} }));

import { issueCredential } from './issueCredential';
import { MANAGED_REFRESH_SERVICE_CONTEXT } from '@learncard/helpers';

type Keypair = {
    kty: string;
    crv: string;
    x: string;
    d: string;
};

type Credential = {
    '@context': string[];
    type: string[];
    issuer: string;
    validFrom: string;
    credentialSubject: { id: string };
    refreshService?: unknown;
};

type ProofOptionsForTest = {
    type?: string;
    proofPurpose?: string;
    cryptosuite?: string;
    proofFormat?: string;
    verificationMethod?: string;
};

const keypair: Keypair = {
    kty: 'OKP',
    crv: 'Ed25519',
    x: 'issuer-key',
    d: 'issuer-secret',
};

const credential: Credential = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential'],
    issuer: 'did:example:issuer',
    validFrom: '2026-01-01T00:00:00Z',
    credentialSubject: { id: 'did:example:subject' },
};

const getLearnCard = () => {
    const issueCredentialMock = vi.fn(
        async (
            unsignedCredential: Credential,
            _options: ProofOptionsForTest,
            _keypair: Keypair
        ) => ({
            ...unsignedCredential,
            proof: {
                type: 'DataIntegrityProof',
                created: '2026-01-01T00:00:00Z',
                proofPurpose: 'assertionMethod',
                verificationMethod: 'did:example:issuer#key-1',
            },
        })
    );

    const initLearnCard = {
        invoke: {
            issueCredential: issueCredentialMock,
        },
    };

    const learnCard = {
        id: {
            keypair: () => keypair,
        },
        invoke: {
            didToVerificationMethod: vi.fn(async () => 'did:example:issuer#key-1'),
            resolveDid: vi.fn(async () => ({ verificationMethod: [] })),
        },
    };

    return { initLearnCard, issueCredentialMock, learnCard };
};

describe('issueCredential', () => {
    test.each([
        ['production', 'true', false],
        ['development', 'false', false],
        ['development', 'true', true],
    ] as const)('debug privacy with %s / %s', async (environment, flag, enabled) => {
        vi.stubEnv('NODE_ENV', environment);
        vi.stubEnv('LEARNCARD_DEBUG_CREDENTIALS', flag);
        try {
            const { initLearnCard, learnCard } = getLearnCard();
            const debug = vi.fn();
            await issueCredential(initLearnCard as never)(
                { ...learnCard, debug } as never,
                credential as never
            );
            expect(debug).toHaveBeenCalledTimes(enabled ? 1 : 0);
            expect(JSON.stringify(debug.mock.calls)).not.toContain(keypair.d);
            expect(JSON.stringify(debug.mock.calls)).not.toContain(keypair.x);
        } finally {
            vi.unstubAllEnvs();
        }
    });

    test('defaults to DataIntegrityProof with eddsa-rdfc-2022', async () => {
        const { initLearnCard, issueCredentialMock, learnCard } = getLearnCard();

        await issueCredential(initLearnCard as never)(learnCard as never, credential as never);

        expect(issueCredentialMock).toHaveBeenCalledWith(
            credential,
            expect.objectContaining({
                type: 'DataIntegrityProof',
                cryptosuite: 'eddsa-rdfc-2022',
                proofPurpose: 'assertionMethod',
                verificationMethod: 'did:example:issuer#key-1',
            }),
            keypair
        );
    });

    test('does not add a cryptosuite for explicit non-DataIntegrity proofs', async () => {
        const { initLearnCard, issueCredentialMock, learnCard } = getLearnCard();

        await issueCredential(initLearnCard as never)(learnCard as never, credential as never, {
            type: 'Ed25519Signature2020',
        });

        const options = issueCredentialMock.mock.calls[0][1] as ProofOptionsForTest;

        expect(options.type).toBe('Ed25519Signature2020');
        expect(options.cryptosuite).toBeUndefined();
    });

    test('preserves explicit DataIntegrity cryptosuite overrides', async () => {
        const { initLearnCard, issueCredentialMock, learnCard } = getLearnCard();

        await issueCredential(initLearnCard as never)(learnCard as never, credential as never, {
            type: 'DataIntegrityProof',
            cryptosuite: 'json-eddsa-2022',
        });

        const options = issueCredentialMock.mock.calls[0][1] as ProofOptionsForTest;

        expect(options.cryptosuite).toBe('json-eddsa-2022');
    });

    test('leaves type unset and does not inject a cryptosuite for JWT proof format', async () => {
        const { initLearnCard, issueCredentialMock, learnCard } = getLearnCard();

        await issueCredential(initLearnCard as never)(learnCard as never, credential as never, {
            proofFormat: 'jwt',
        });

        const options = issueCredentialMock.mock.calls[0][1] as ProofOptionsForTest;

        expect(options.type).toBeUndefined();
        expect(options.cryptosuite).toBeUndefined();
        expect(options.proofFormat).toBe('jwt');
    });

    test('passes an untouched credential through unchanged when no managed refresh service is present', async () => {
        const { initLearnCard, issueCredentialMock, learnCard } = getLearnCard();

        await issueCredential(initLearnCard as never)(learnCard as never, credential as never);

        const payload = issueCredentialMock.mock.calls[0][0] as Credential;

        expect(payload).toEqual(credential);
        expect(payload['@context']).toEqual(credential['@context']);
    });

    test('injects the managed inline context when a managed refresh service is present', async () => {
        const { initLearnCard, issueCredentialMock, learnCard } = getLearnCard();

        const refreshableCredential = {
            ...credential,
            refreshService: {
                id: 'https://network.learncard.test/api/credential-refreshes/refresh-1',
                type: 'LearnCardCredentialRefresh2026',
                authorization: { type: 'LearnCardDIDAuth' },
            },
        };

        await issueCredential(initLearnCard as never)(
            learnCard as never,
            refreshableCredential as never
        );

        const payload = issueCredentialMock.mock.calls[0][0] as Credential;

        expect(payload).not.toBe(refreshableCredential);
        expect(payload['@context']).toEqual([
            ...credential['@context'],
            MANAGED_REFRESH_SERVICE_CONTEXT,
        ]);
        expect(payload.refreshService).toEqual(refreshableCredential.refreshService);

        // Signing options are unaffected by context preparation
        const options = issueCredentialMock.mock.calls[0][1] as ProofOptionsForTest;

        expect(options.type).toBe('DataIntegrityProof');
        expect(options.cryptosuite).toBe('eddsa-rdfc-2022');
        expect(options.verificationMethod).toBe('did:example:issuer#key-1');
    });

    test('does not duplicate the inline context when an equivalent mapping already exists', async () => {
        const { initLearnCard, issueCredentialMock, learnCard } = getLearnCard();

        const refreshableCredential = {
            ...credential,
            '@context': [...credential['@context'], MANAGED_REFRESH_SERVICE_CONTEXT],
            refreshService: {
                id: 'https://network.learncard.test/api/credential-refreshes/refresh-1',
                type: 'LearnCardCredentialRefresh2026',
                authorization: { type: 'LearnCardDIDAuth' },
            },
        };

        await issueCredential(initLearnCard as never)(
            learnCard as never,
            refreshableCredential as never
        );

        const payload = issueCredentialMock.mock.calls[0][0] as Credential;

        expect(payload['@context']).toEqual(refreshableCredential['@context']);
    });

    test('rejects a credential with a conflicting managed term mapping', async () => {
        const { initLearnCard, learnCard } = getLearnCard();

        const conflictingCredential = {
            ...credential,
            '@context': [
                ...credential['@context'],
                {
                    LearnCardCredentialRefresh2026:
                        'https://evil.example/other#LearnCardCredentialRefresh2026',
                },
            ],
            refreshService: {
                id: 'https://network.learncard.test/api/credential-refreshes/refresh-1',
                type: 'LearnCardCredentialRefresh2026',
            },
        };

        await expect(
            issueCredential(initLearnCard as never)(
                learnCard as never,
                conflictingCredential as never
            )
        ).rejects.toThrow(/LearnCardCredentialRefresh2026/);
    });

    test('preserves explicit signing options while preparing a refreshable credential', async () => {
        const { initLearnCard, issueCredentialMock, learnCard } = getLearnCard();

        const refreshableCredential = {
            ...credential,
            refreshService: {
                id: 'https://network.learncard.test/api/credential-refreshes/refresh-1',
                type: 'LearnCardCredentialRefresh2026',
            },
        };

        await issueCredential(initLearnCard as never)(
            learnCard as never,
            refreshableCredential as never,
            { type: 'Ed25519Signature2020' }
        );

        const options = issueCredentialMock.mock.calls[0][1] as ProofOptionsForTest;

        expect(options.type).toBe('Ed25519Signature2020');
        expect(options.cryptosuite).toBeUndefined();

        const payload = issueCredentialMock.mock.calls[0][0] as Credential;
        const contexts = payload['@context'] as unknown[];

        expect(contexts[contexts.length - 1]).toEqual(MANAGED_REFRESH_SERVICE_CONTEXT);
    });
});
