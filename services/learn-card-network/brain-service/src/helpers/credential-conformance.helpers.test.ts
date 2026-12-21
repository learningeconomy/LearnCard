import { describe, expect, it, vi } from 'vitest';

import {
    CONFORMANCE_CODES,
    lintCredentialConformance,
    runSendConformanceLint,
    type ConformanceLogEvent,
} from './credential-conformance.helpers';

const NOW = Date.parse('2026-01-15T00:00:00.000Z');
const RECIPIENT = 'did:web:network.example.org:users:student';
const ISSUER = 'did:web:records.example.org';
const PROOF = { type: 'DataIntegrityProof', verificationMethod: `${ISSUER}#key-1` };

const achievement = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    '@context': [
        'https://www.w3.org/ns/credentials/v2',
        'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
    ],
    type: ['VerifiableCredential', 'AchievementCredential'],
    issuer: { id: ISSUER, name: 'Example School District' },
    validFrom: '2025-06-01T00:00:00.000Z',
    credentialSubject: { id: RECIPIENT, achievement: { name: 'Geometry' } },
    proof: PROOF,
    ...overrides,
});

const clr = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    '@context': [
        'https://www.w3.org/ns/credentials/v2',
        'https://purl.imsglobal.org/spec/clr/v2p0/context.json',
        'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
    ],
    type: ['VerifiableCredential', 'ClrCredential'],
    issuer: { id: ISSUER, name: 'Example State Transcript Issuer' },
    validFrom: '2025-12-01T00:00:00.000Z',
    credentialSubject: {
        id: RECIPIENT,
        type: ['ClrSubject'],
        verifiableCredential: [achievement(), achievement()],
    },
    proof: PROOF,
    ...overrides,
});

const lint = (credential: unknown) =>
    lintCredentialConformance(credential, { recipientDids: [RECIPIENT], now: NOW });

describe('lintCredentialConformance', () => {
    it('finds nothing wrong with a conforming CLR', () => {
        expect(lint(clr())).toEqual({
            outcome: 'clean',
            credentialType: 'ClrCredential',
            codes: [],
            counts: {},
            nestedCredentialCount: 2,
        });
        expect(lint(achievement())).toMatchObject({
            outcome: 'clean',
            credentialType: 'AchievementCredential',
        });
    });

    it('skips encrypted (JWE) credentials, JSON or compact', () => {
        const skipped = {
            outcome: 'encrypted_skipped',
            codes: [],
            counts: {},
            nestedCredentialCount: 0,
        };
        expect(lint({ protected: 'eyJ', iv: 'a', ciphertext: 'b', tag: 'c' })).toEqual(skipped);
        expect(lint('aaa.bbb.ccc.ddd.eee')).toEqual(skipped);
    });

    it('ignores credentials that are neither CLR nor Open Badge', () => {
        expect(
            lint({
                '@context': ['https://www.w3.org/2018/credentials/v1'],
                type: ['VerifiableCredential'],
                credentialSubject: {},
            })
        ).toBeUndefined();
        expect(lint(null)).toBeUndefined();
    });

    it('flags a start date in the future, counting nested credentials', () => {
        const report = lint(
            clr({
                validFrom: '2026-06-01T00:00:00.000Z',
                credentialSubject: {
                    id: RECIPIENT,
                    verifiableCredential: [
                        achievement({ validFrom: '2026-09-01T00:00:00.000Z' }),
                        achievement(),
                    ],
                },
            })
        );
        expect(report?.codes).toEqual(['valid_from_in_future']);
        expect(report?.counts).toEqual({ valid_from_in_future: 2 });

        // Within the clock-skew allowance is fine; issuanceDate counts as a start date too.
        expect(lint(clr({ validFrom: '2026-01-15T00:04:00.000Z' }))?.codes).toEqual([]);
        expect(
            lint(clr({ validFrom: undefined, issuanceDate: '2027-01-01T00:00:00Z' }))?.codes
        ).toEqual(['valid_from_in_future']);
    });

    it('flags an end date in the past', () => {
        expect(lint(clr({ validUntil: '2025-01-01T00:00:00.000Z' }))?.codes).toEqual([
            'valid_until_past',
        ]);
        expect(lint(clr({ expirationDate: '2025-01-01T00:00:00.000Z' }))?.codes).toEqual([
            'valid_until_past',
        ]);
    });

    it('flags a missing subject ID, or one that is not the recipient', () => {
        expect(
            lint(clr({ credentialSubject: { type: ['ClrSubject'], verifiableCredential: [] } }))
                ?.codes
        ).toEqual(['subject_id_missing']);
        expect(lint(clr({ credentialSubject: { id: 'did:key:someone-else' } }))?.codes).toEqual([
            'subject_id_not_recipient',
        ]);
        // Any of the recipient's DIDs is accepted.
        expect(
            lintCredentialConformance(clr({ credentialSubject: { id: 'did:key:profile' } }), {
                recipientDids: [RECIPIENT, 'did:key:profile'],
                now: NOW,
            })?.codes
        ).toEqual([]);
    });

    it('flags a missing proof and a missing issuer', () => {
        expect(lint(clr({ proof: undefined }))?.codes).toEqual(['proof_missing']);
        expect(lint(clr({ proof: null }))?.codes).toEqual(['proof_missing']);
        expect(lint(clr({ proof: [] }))?.codes).toEqual(['proof_missing']);
        expect(lint(clr({ issuer: undefined }))?.codes).toEqual(['issuer_missing']);
        expect(lint(clr({ issuer: { name: 'No ID' } }))?.codes).toEqual(['issuer_missing']);
    });

    it('flags contexts the network does not bundle, counting each one', () => {
        const report = lint(
            clr({
                '@context': [
                    'https://www.w3.org/ns/credentials/v2',
                    'https://purl.imsglobal.org/spec/clr/v2p0/context-2.0.1.json',
                    'https://contexts.example.org/custom.json',
                    { inline: 'https://schema.org/inline' },
                ],
            })
        );
        expect(report?.codes).toEqual(['context_unrecognized']);
        expect(report?.counts).toEqual({ context_unrecognized: 2 });
    });

    it('flags nested credentials without a proof, with a count', () => {
        const { proof: _proof, ...unsigned } = achievement();
        const report = lint(
            clr({
                credentialSubject: {
                    id: RECIPIENT,
                    verifiableCredential: [
                        unsigned,
                        unsigned,
                        { ...unsigned, proof: null },
                        { ...unsigned, proof: [] },
                        achievement(),
                        'header.body.sig',
                    ],
                },
            })
        );
        expect(report?.codes).toEqual(['nested_proof_missing']);
        expect(report?.counts).toEqual({ nested_proof_missing: 4 });
    });

    it('flags a CLR or Open Badge context without the matching type', () => {
        const report = lint(clr({ type: ['VerifiableCredential'] }));
        expect(report).toMatchObject({
            outcome: 'issues',
            credentialType: 'unknown',
            codes: ['type_missing_clr_or_ob'],
        });
    });

    it('reports several codes in a stable order', () => {
        const report = lint(clr({ proof: undefined, validUntil: '2020-01-01T00:00:00Z' }));
        expect(report?.codes).toEqual(['valid_until_past', 'proof_missing']);
        expect(report?.codes.every(code => CONFORMANCE_CODES.includes(code))).toBe(true);
    });

    const withNested = (verifiableCredential: unknown[]) =>
        clr({ credentialSubject: { id: RECIPIENT, verifiableCredential } });

    it('marks depth-limited inspection incomplete but a leaf at the limit clean', () => {
        const chain = (leaf: Record<string, unknown>, depth: number) => {
            let nested = leaf;
            for (let index = 0; index < depth; index++) nested = withNested([nested]);
            return nested;
        };
        expect(lint(chain(achievement(), 4))).toMatchObject({
            outcome: 'clean',
            nestedCredentialCount: 4,
        });
        expect(lint(chain(achievement({ proof: undefined }), 5))).toMatchObject({
            outcome: 'incomplete',
            codes: [],
            nestedCredentialCount: 4,
        });
    });

    it('marks count-limited inspection incomplete and preserves issues already found', () => {
        const atLimit = Array.from({ length: 500 }, () => achievement());
        expect(lint(withNested(atLimit))).toMatchObject({
            outcome: 'clean',
            nestedCredentialCount: 500,
        });
        const tooWide = withNested([
            ...atLimit,
            achievement({ validFrom: '2026-06-01T00:00:00.000Z' }),
        ]);
        expect(lint(tooWide)).toMatchObject({
            outcome: 'incomplete',
            codes: [],
            nestedCredentialCount: 500,
        });
        const log = vi.fn();
        runSendConformanceLint({
            credential: { ...tooWide, proof: undefined },
            senderProfileId: 'example-issuer',
            recipientDids: [RECIPIENT],
            route: 'credential.send',
            now: NOW,
            log,
        });
        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({
                outcome: 'incomplete',
                codes: ['proof_missing'],
                nestedCredentialCount: 500,
            })
        );
    });
});

describe('runSendConformanceLint', () => {
    const run = (credential: unknown, log = vi.fn()) => {
        runSendConformanceLint({
            credential,
            senderProfileId: 'example-issuer',
            recipientDids: [RECIPIENT, undefined],
            route: 'credential.send',
            now: NOW,
            log,
        });
        return log;
    };

    it('logs the sender, type and codes, and nothing about the recipient or content', () => {
        const log = run(clr({ validFrom: '2026-06-01T00:00:00.000Z' }));
        const event = log.mock.calls[0]?.[0] as ConformanceLogEvent | undefined;
        expect(event).toEqual({
            type: 'CREDENTIAL_CONFORMANCE',
            route: 'credential.send',
            senderProfileId: 'example-issuer',
            outcome: 'issues',
            credentialType: 'ClrCredential',
            codes: ['valid_from_in_future'],
            counts: { valid_from_in_future: 1 },
            nestedCredentialCount: 2,
        });
        const serialized = JSON.stringify(log.mock.calls);
        for (const secret of [RECIPIENT, ISSUER, 'Geometry', 'Example School District']) {
            expect(serialized).not.toContain(secret);
        }
    });

    it('counts encrypted sends as skipped, and logs nothing for other credential types', () => {
        expect(run({ protected: 'x', ciphertext: 'y' }).mock.calls[0]?.[0]).toMatchObject({
            outcome: 'encrypted_skipped',
        });
        expect(run({ type: ['VerifiableCredential'] })).not.toHaveBeenCalled();
    });

    it('never throws when the lint throws, and logs only the error class', () => {
        const hostile = new Proxy(clr(), {
            get: (target, key) => {
                if (key === 'credentialSubject') throw new TypeError('Sample Student grade A');
                return Reflect.get(target, key);
            },
        });
        let log: ReturnType<typeof vi.fn> | undefined;
        expect(() => {
            log = run(hostile);
        }).not.toThrow();
        expect(log?.mock.calls[0]?.[0]).toMatchObject({
            outcome: 'lint_failed',
            errorName: 'TypeError',
            senderProfileId: 'example-issuer',
        });
        expect(JSON.stringify(log?.mock.calls)).not.toContain('Sample Student');
    });

    it('never throws when logging throws', () => {
        expect(() =>
            run(
                clr(),
                vi.fn(() => {
                    throw new Error('log sink down');
                })
            )
        ).not.toThrow();
    });
});
