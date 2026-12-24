import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from 'mongodb';
import { LEGACY_X25519_JWE_ALG, XWING_JWE_ALG } from '@learncard/types';
import {
    createLearnCardDagJweEncryptionService,
    type EncryptedJsonEnvelopeV1,
    type EncryptionService,
} from '../src/security/encryption';

import {
    createInMemoryLearnCardAssistantProfileRepository,
    createLearnCardAssistantProfileRuntime,
    createLearnCardAssistantProfileService,
    createMongoLearnCardAssistantProfileRepository,
} from '../src/assistantProfile';
import type { MongoRuntime } from '../src/mongo';

const unavailableMongoRuntime: MongoRuntime = {
    getClient: async () => {
        throw new Error('No Mongo.');
    },
    getDb: async () => {
        throw new Error('No Mongo.');
    },
    getStatus: async () => ({ configured: false, connected: false, dbName: 'test' }),
    close: async () => undefined,
};

const createService = () =>
    createLearnCardAssistantProfileService(createInMemoryLearnCardAssistantProfileRepository());

describe('LearnCard Assistant profile', () => {
    it('retries lazy profile initialization after a transient Mongo outage', async () => {
        let connected = false;
        const runtime = createLearnCardAssistantProfileRuntime({
            mongoRuntime: {
                ...unavailableMongoRuntime,
                getStatus: async () => ({ configured: true, connected, dbName: 'test' }),
                getDb: async () =>
                    ({
                        collection: () => ({
                            createIndex: async () => 'owner-index',
                            find: () => ({ toArray: async () => [] }),
                            findOne: async () => undefined,
                        }),
                    }) as unknown as Db,
            },
            getEncryption: () =>
                createLearnCardDagJweEncryptionService({
                    keyId: 'unused-test-key',
                    getWallet: async () => {
                        throw new Error('An empty profile needs no wallet.');
                    },
                }),
        });
        await expect(runtime.getProfile('did:key:user')).rejects.toThrow(
            'storage is not available'
        );
        connected = true;
        await expect(runtime.getProfile('did:key:user')).resolves.toMatchObject({
            ownerDid: 'did:key:user',
            name: 'My Assistant',
        });
    });

    it('returns the default profile when none exists', async () => {
        const profile = await createService().getProfile('did:key:user');

        expect(profile).toMatchObject({
            ownerDid: 'did:key:user',
            name: 'My Assistant',
            personality: 'Encouraging, practical, and focused on helping you grow your career.',
            avatarVariant: 'robot',
        });
        expect(profile.createdAt).toBeInstanceOf(Date);
        expect(profile.updatedAt).toBeInstanceOf(Date);
    });

    it('validates updates', async () => {
        const service = createService();

        await expect(service.updateProfile({ ownerDid: '', name: 'Taylor' })).rejects.toThrow();
        await expect(
            service.updateProfile({ ownerDid: 'did:key:user', name: '' })
        ).rejects.toThrow();
        await expect(
            service.updateProfile({
                ownerDid: 'did:key:user',
                name: 'A'.repeat(61),
            })
        ).rejects.toThrow();
    });

    it('persists profile updates', async () => {
        const service = createService();

        await service.updateProfile({
            ownerDid: 'did:key:user',
            name: 'LearnCard Assistant',
            personality: 'Direct and practical.',
        });

        await expect(service.getProfile('did:key:user')).resolves.toMatchObject({
            ownerDid: 'did:key:user',
            name: 'LearnCard Assistant',
            personality: 'Direct and practical.',
            avatarVariant: 'robot',
        });
    });

    it('builds the profile prompt', async () => {
        const service = createService();
        const runtime = createLearnCardAssistantProfileRuntime({
            mongoRuntime: unavailableMongoRuntime,
            service,
        });

        await service.updateProfile({
            ownerDid: 'did:key:user',
            name: 'Coach',
            personality: 'Concise and encouraging.',
        });

        await expect(runtime.getPrompt('did:key:user')).resolves.toBe(
            [
                'LearnCard Assistant profile:',
                'Name: Coach',
                'Personality: Concise and encouraging.',
                'Speak consistently with this profile while staying concise and useful.',
            ].join('\n')
        );
    });

    it('returns defaults and no prompt when Mongo is unavailable', async () => {
        const runtime = createLearnCardAssistantProfileRuntime({
            mongoRuntime: unavailableMongoRuntime,
        });

        await expect(runtime.getProfile('did:key:user')).resolves.toMatchObject({
            ownerDid: 'did:key:user',
            name: 'My Assistant',
        });
        await expect(runtime.getPrompt('did:key:user')).resolves.toBeUndefined();
        await expect(
            runtime.updateProfile({ ownerDid: 'did:key:user', name: 'Coach' })
        ).rejects.toThrow('LearnCard Assistant profile storage is not available.');
    });

    describe('Mongo assistant profile CAS lazy re-encryption (N-B2)', () => {
        afterEach(() => {
            delete process.env.PQC_LAZY_REENCRYPT_XWING;
        });

        const makeEnv = (alg: string, ciphertext: string): EncryptedJsonEnvelopeV1 => ({
            __learnCardAiAgentEncrypted: true,
            version: 1,
            format: 'dag-jwe',
            kid: 'agent-key-v1',
            recipientDid: 'did:key:agent',
            jwe: {
                protected: 'p',
                iv: 'iv',
                ciphertext,
                tag: 't',
                recipients: [
                    {
                        header: { alg, iv: 'r', tag: 'rt', kid: 'did:key:agent#k' },
                        encrypted_key: 'e',
                    },
                ],
            },
        });

        it('updates via conditional CAS filter when flag is on, skips when off, and survives concurrent writes', async () => {
            const storedDoc = {
                ownerDid: 'did:key:user',
                name: makeEnv(LEGACY_X25519_JWE_ALG, 'old-name-ct'),
                personality: makeEnv(LEGACY_X25519_JWE_ALG, 'old-pers-ct'),
                avatarVariant: 'robot' as const,
                createdAt: new Date('2026-01-01T00:00:00Z'),
                updatedAt: new Date('2026-01-01T00:00:00Z'),
            };
            const updateOne = vi.fn().mockResolvedValue({ modifiedCount: 1 });
            const db = {
                collection: () => ({
                    createIndex: async () => 'owner-index',
                    find: () => ({ toArray: async () => [] }),
                    findOne: async () => storedDoc,
                    updateOne,
                }),
            } as unknown as Db;

            const encryption: EncryptionService = {
                encryptJson: vi.fn(),
                decryptJson: vi.fn(),
                decryptLegacyOrEnvelope: vi.fn(async (_val, fieldAad) => ({
                    value: (fieldAad.includes(':field:name:') ? 'Coach' : 'Kind') as never,
                    legacyPlaintext: false,
                })),
                reencryptEnvelopeToXWing: vi.fn(async (_env, fieldAad) => ({
                    value: (fieldAad.includes(':field:name:') ? 'Coach' : 'Kind') as never,
                    reencrypted: makeEnv(
                        XWING_JWE_ALG,
                        fieldAad.includes(':field:name:') ? 'xwing-name-ct' : 'xwing-pers-ct'
                    ),
                })),
            };

            const repo = createMongoLearnCardAssistantProfileRepository(db, encryption);

            // (a) Flag off -> no updateOne
            await expect(repo.findByOwnerDid('did:key:user')).resolves.toMatchObject({
                name: 'Coach',
                personality: 'Kind',
            });
            expect(updateOne).not.toHaveBeenCalled();

            // (b) Flag on -> CAS updateOne filters on BOTH old ciphertexts
            process.env.PQC_LAZY_REENCRYPT_XWING = 'true';
            await expect(repo.findByOwnerDid('did:key:user')).resolves.toMatchObject({
                name: 'Coach',
                personality: 'Kind',
            });
            expect(updateOne).toHaveBeenCalledWith(
                {
                    ownerDid: 'did:key:user',
                    'name.jwe.ciphertext': 'old-name-ct',
                    'personality.jwe.ciphertext': 'old-pers-ct',
                },
                {
                    $set: {
                        name: expect.objectContaining({
                            jwe: expect.objectContaining({ ciphertext: 'xwing-name-ct' }),
                        }),
                        personality: expect.objectContaining({
                            jwe: expect.objectContaining({ ciphertext: 'xwing-pers-ct' }),
                        }),
                    },
                }
            );

            // (c) Concurrent writer wins (modifiedCount: 0) or re-encrypt fails -> read still succeeds
            updateOne.mockResolvedValueOnce({ modifiedCount: 0 });
            await expect(repo.findByOwnerDid('did:key:user')).resolves.toMatchObject({
                name: 'Coach',
                personality: 'Kind',
            });

            vi.mocked(encryption.reencryptEnvelopeToXWing!).mockRejectedValueOnce(
                new Error('verify failed')
            );
            await expect(repo.findByOwnerDid('did:key:user')).resolves.toMatchObject({
                name: 'Coach',
                personality: 'Kind',
            });
        });
    });
});
