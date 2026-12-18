import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac, randomUUID } from 'crypto';
import { redactSecretFields } from '../src/routes';
import cache from '@cache';
import * as models from '@models';
import {
    ESCROW_PIN_UNAVAILABLE_MESSAGE,
    ESCROW_PIN_MISMATCH_PATTERN,
    escrowPinMismatchMessage,
} from '@learncard/types';
import { generateOpenApiDocument } from 'trpc-to-openapi';
import {
    encryptEscrowBlob,
    decryptEscrowBlob,
    generateEscrowKeyPair,
    openEscrowRelease,
    splitPrivateKey,
    reconstructFromShares,
    signEscrowEnrollmentIntent,
    getEscrowBlobIdentity,
    violatesCarryContactRule,
    type EscrowEnvelope,
} from '@learncard/sss-key-manager';
import { client } from '@mongo';
import { environment } from '@environment';
import {
    createRecoverySession,
    consumeRecoverySession,
    storeRecoveryOtp,
} from '@cache/recoverySessions';
import { encryptAuthShare } from '@helpers/shareEncryption.helpers';
import { generateEscrowCancelToken, hashEscrowCancelToken } from '@helpers/escrowCancelToken';
import {
    createUserKeysIndexes,
    getUserKeysCollection,
    findUserKeyByAuthProvider,
    upsertUserKeyByAuthProvider,
    addRecoveryMethodToUserKeyByAuthProvider,
    getEscrowHoldsCollection,
    findEscrowHoldById,
    hashEscrowResumeToken,
    type AuthProviderMapping,
} from '@models';
import { appRouter } from '../src/app';
import { SHARED_SCHOOL_CONTACT_MESSAGE } from '../src/routes/escrow';
import { contactDigest } from '../src/helpers/escrowContactDigest';
import {
    getClassLinkIdentitiesCollection,
    upsertClassLinkIdentity,
} from '../src/models/ClassLinkIdentity';
import {
    __setEscrowEnclaveForTests,
    __resetEscrowAttestationCacheForTests,
    getEscrowEnclave,
    getEscrowBlobStaleReason,
    EscrowPolicyError,
    EscrowCodeError,
    EscrowBlobError,
    EscrowPinMismatchError,
    EscrowUnavailableError,
    type EscrowEnclave,
    type EnclaveAttestation,
} from '../src/services/escrow-enclave';
import { getClient, getUser } from './helpers/getClient';
import { runEscrowHoldReminders } from '../src/jobs/escrowHoldReminders';
import type {
    AuthorityMutationResult,
    AuthorityStateResponse,
} from '../src/services/escrow-enclave/authorityContract';
import type { ApplyEnrollmentInput } from '../src/services/escrow-enclave/types';

const makeMockToken = (email: string, uid: string): string =>
    `header.${Buffer.from(JSON.stringify({ sub: uid, email })).toString('base64url')}.signature`;
const keyId = 'escrow-route-test';
const pk = 'b'.repeat(64);
let enclaveKeys: Awaited<ReturnType<typeof generateEscrowKeyPair>>;
let recipient: Awaited<ReturnType<typeof generateEscrowKeyPair>>;
let shares: Awaited<ReturnType<typeof splitPrivateKey>>;
let did: string;
let authProvider: AuthProviderMapping;
let auth: { authToken: string; providerType: 'firebase' };
let envelope: EscrowEnvelope;
const owner = () => getClient({ did, isChallengeValid: true });
const record = () => findUserKeyByAuthProvider(authProvider.type, authProvider.id);
const enroll = () =>
    owner().escrow.enroll({ ...auth, envelope, shareVersion: 1, enclaveKeyId: keyId });
const start = () =>
    getClient().escrow.startRecovery({ ...auth, clientEphemeralPublicKey: recipient.publicKey });
const resume = (hold: { holdId: string; resumeToken: string | null }) => {
    if (!hold.resumeToken) throw new Error('Expected a new recovery request');
    return { holdId: hold.holdId, resumeToken: hold.resumeToken };
};
const setDuration = (ms: number): void => {
    process.env.ESCROW_HOLD_DURATION_MS = String(ms);
    __setEscrowEnclaveForTests(undefined);
};
const advanceToRelease = (hold: { releaseAfter: string }): void => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(hold.releaseAfter));
};

beforeAll(async () => {
    process.env.IS_E2E_TEST = 'true';
    process.env.SEED ||= 'a'.repeat(64);
    enclaveKeys = await generateEscrowKeyPair();
    recipient = await generateEscrowKeyPair();
    shares = await splitPrivateKey(pk);
    did = (await getUser(pk)).learnCard.id.did();
    process.env.ESCROW_ENCLAVE_MODE = 'software';
    process.env.ESCROW_ENCLAVE_SOFTWARE_PRIVATE_KEYS_JSON = JSON.stringify({
        [keyId]: enclaveKeys.privateKey,
    });
    process.env.ESCROW_ENCLAVE_ACTIVE_KEY_ID = keyId;
    // The factory seam refreshes the import-time environment snapshot as well as
    // the singleton; the real env-configured software backend is used throughout.
    setDuration(60_000);
    await client.connect();
    await createUserKeysIndexes();
});

beforeEach(async () => {
    const redis = cache.redis ?? cache.node;
    await redis.del('escrow:pin-complete:unknown');
    await redis.del('escrow:pin-start:unknown');
    setDuration(60_000);
    authProvider = { type: 'firebase', id: `escrow-route-${randomUUID()}` };
    const email = `${authProvider.id}@example.com`;
    auth = { authToken: makeMockToken(email, authProvider.id), providerType: 'firebase' };
    await upsertUserKeyByAuthProvider({ type: 'email', value: email }, authProvider, {
        primaryDid: did,
        authShare: encryptAuthShare(
            { encryptedData: shares.authShare, encryptedDek: '', iv: '' },
            environment.SEED
        ),
    });
    envelope = await encryptEscrowBlob(
        { recoveryShare: shares.recoveryShare, did, shareVersion: 1 },
        enclaveKeys.publicKey,
        keyId
    );
});

afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await getUserKeysCollection().deleteMany({ 'authProviders.id': authProvider.id });
    await getEscrowHoldsCollection().deleteMany({ 'authProvider.id': authProvider.id });
});

afterAll(async () => {
    delete process.env.ESCROW_ENCLAVE_MODE;
    delete process.env.ESCROW_ENCLAVE_SOFTWARE_PRIVATE_KEYS_JSON;
    delete process.env.ESCROW_ENCLAVE_ACTIVE_KEY_ID;
    delete process.env.ESCROW_HOLD_DURATION_MS;
    __setEscrowEnclaveForTests(undefined);
    await client.close();
});

describe('authority enrollment persistence', () => {
    it('redacts signed capabilities and receipts from telemetry', () => {
        expect(
            redactSecretFields({
                signedIntent: { signature: 'capability' },
                nested: { commitReceipt: 'receipt' },
            })
        ).toEqual({ signedIntent: '[Redacted]', nested: { commitReceipt: '[Redacted]' } });
    });
    const receipt = {
        version: 1 as const,
        kind: 'commit' as const,
        keyId,
        measurement: Array.from({ length: 32 }, () => 0),
        payload: 'AQ==',
        signature: Buffer.alloc(64).toString('base64'),
    };
    afterEach(() => {
        process.env.ESCROW_ENCLAVE_MODE = 'software';
        delete process.env.ESCROW_ENCLAVE_REMOTE_URL;
        delete process.env.ESCROW_ENCLAVE_REMOTE_TOKEN;
        __setEscrowEnclaveForTests(undefined);
    });
    /** `enclave`: the label the fake enclave signs; `intent`: the client's intent tenant. */
    const setup = async ({ enclave = 'learncard', intent = 'learncard' } = {}) => {
        const software = getEscrowEnclave();
        const attestation = await software.getAttestation();
        const persisted = await encryptEscrowBlob(
            { recoveryShare: shares.recoveryShare, did, shareVersion: 1 },
            enclaveKeys.publicKey,
            keyId
        );
        const apply = vi.fn(
            async (input: ApplyEnrollmentInput): Promise<AuthorityMutationResult> => {
                // P2-d (cross-language contract): reuses the same rule the
                // enclave enforces (escrow-authority.ts) so this fake cannot
                // silently accept a shape the real enclave refuses.
                const target = input.targetEnvelope
                    ? await decryptEscrowBlob(input.targetEnvelope, enclaveKeys.privateKey)
                    : null;
                if (violatesCarryContactRule(input.signedIntent.intent.action, target)) {
                    throw new EscrowPolicyError();
                }
                return {
                    envelope: persisted,
                    receipt,
                    authorityGeneration: 'fresh-g1',
                    enrollmentVersion: 1,
                    enrollmentEpoch: 1,
                };
            }
        );
        const state = vi.fn(
            async (input: {
                expectedDid: string;
                nonce: string;
            }): Promise<AuthorityStateResponse> => ({
                state: {
                    tenant: enclave,
                    authorityGeneration: 'fresh-g1',
                    did: input.expectedDid,
                    status: 'empty',
                    enrollmentVersion: 0,
                    enrollmentEpoch: 0,
                    envelope: null,
                    shareVersion: null,
                    hasPin: false,
                    pinGeneration: 0,
                    attemptsUsed: 0,
                },
                proof: { ...receipt, kind: 'snapshot' },
            })
        );
        process.env.ESCROW_ENCLAVE_MODE = 'remote';
        process.env.ESCROW_ENCLAVE_REMOTE_URL = 'https://escrow.invalid';
        process.env.ESCROW_ENCLAVE_REMOTE_TOKEN = 't'.repeat(32);
        __setEscrowEnclaveForTests(
            Object.assign(software, {
                getAttestation: async (): Promise<EnclaveAttestation> => ({
                    ...attestation,
                    mode: 'nitro',
                }),
                applyEnrollmentIntent: apply,
                getEnrollmentState: state,
            })
        );
        const signedIntent = await signEscrowEnrollmentIntent(
            {
                version: 2,
                tenant: intent,
                did,
                authorityGeneration: 'fresh-g1',
                expectedEnrollmentVersion: 0,
                action: 'enroll',
                sourceBlobIdentity: null,
                targetBlobIdentity: await getEscrowBlobIdentity(envelope),
                pinAction: 'keep',
                shareVersion: 1,
                enrollmentEpoch: 1,
                requestId: randomUUID(),
                allowRewrap: true,
                recoveryEmail: 'owner@example.com',
                recoveryLanguage: 'en',
            },
            pk
        );
        return {
            apply,
            state,
            persisted,
            input: { ...auth, envelope, shareVersion: 1, enclaveKeyId: keyId, signedIntent },
        };
    };
    it('P2-d: the authority-mode fake rejects a Carry target whose plaintext carries contact fields, and accepts one that does not', async () => {
        const { apply } = await setup();
        const carryInput = async (target: EscrowEnvelope): Promise<ApplyEnrollmentInput> => ({
            signedIntent: await signEscrowEnrollmentIntent(
                {
                    version: 2,
                    tenant: 'learncard',
                    did,
                    authorityGeneration: 'fresh-g1',
                    expectedEnrollmentVersion: 1,
                    action: 'carry',
                    sourceBlobIdentity: await getEscrowBlobIdentity(envelope),
                    targetBlobIdentity: await getEscrowBlobIdentity(target),
                    pinAction: 'keep',
                    shareVersion: 2,
                    enrollmentEpoch: 2,
                    requestId: randomUUID(),
                    allowRewrap: true,
                    recoveryEmail: null,
                    recoveryLanguage: null,
                },
                pk
            ),
            sourceEnvelope: envelope,
            targetEnvelope: target,
        });
        const badTarget = await encryptEscrowBlob(
            {
                recoveryShare: shares.recoveryShare,
                did,
                shareVersion: 2,
                recoveryEmail: 'attacker@example.com',
                recoveryLanguage: 'en',
            },
            enclaveKeys.publicKey,
            keyId
        );
        await expect(apply(await carryInput(badTarget))).rejects.toBeInstanceOf(EscrowPolicyError);
        const goodTarget = await encryptEscrowBlob(
            { recoveryShare: shares.recoveryShare, did, shareVersion: 2 },
            enclaveKeys.publicKey,
            keyId
        );
        await expect(apply(await carryInput(goodTarget))).resolves.toMatchObject({
            authorityGeneration: 'fresh-g1',
        });
    });
    it('stores and returns the persisted ciphertext with authoritative epoch, never the submitted target or Mongo epoch', async () => {
        await enroll();
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { 'escrowBlob.enrollmentEpoch': 900 } }
        );
        const { input, persisted, apply } = await setup();
        const result = await owner().escrow.enroll(input);
        expect(result.envelope).toEqual(persisted);
        expect(result.envelope).not.toEqual(envelope);
        expect((await record())?.escrowBlob).toMatchObject({
            envelope: persisted,
            enrollmentEpoch: 1,
            enrollmentVersion: 1,
            authorityGeneration: 'fresh-g1',
            commitReceipt: receipt,
        });
        expect(apply).toHaveBeenCalledTimes(1);
    });
    it('rejects unsigned enroll/disable and does not fall back after an authority error', async () => {
        const { input, apply } = await setup();
        await expect(enroll()).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        await expect(owner().escrow.remove({ ...auth, optOut: false })).rejects.toMatchObject({
            code: 'BAD_REQUEST',
        });
        expect(apply).not.toHaveBeenCalled();
        apply.mockRejectedValueOnce(new EscrowUnavailableError());
        await expect(owner().escrow.enroll(input)).rejects.toThrow();
        expect((await record())?.escrowBlob).toBeUndefined();
        expect(apply).toHaveBeenCalledTimes(1);
    });
    it('forwards the client nonce without using Mongo as authority', async () => {
        const { state } = await setup();
        const nonce = 'ab'.repeat(32);
        const result = await owner().escrow.getAuthorityState({ ...auth, nonce });
        expect(state).toHaveBeenCalledWith({ expectedDid: did, nonce });
        expect(result.state.enrollmentVersion).toBe(0);
        expect(result.proof.kind).toBe('snapshot');
    });
    it('disables through a POST body containing signed intent before clearing the Mongo cache', async () => {
        const { input, apply, persisted } = await setup();
        await owner().escrow.enroll(input);
        const signedIntent = await signEscrowEnrollmentIntent(
            {
                ...input.signedIntent.intent,
                expectedEnrollmentVersion: 1,
                action: 'disable',
                sourceBlobIdentity: await getEscrowBlobIdentity(persisted),
                targetBlobIdentity: null,
                allowRewrap: false,
                requestId: randomUUID(),
                recoveryEmail: null,
                recoveryLanguage: null,
            },
            pk
        );
        apply.mockResolvedValueOnce({
            envelope: null,
            receipt,
            authorityGeneration: 'fresh-g1',
            enrollmentVersion: 2,
            enrollmentEpoch: 1,
        });
        const result = await owner().escrow.disable({
            ...auth,
            optOut: false,
            signedIntent,
            sourceEnvelope: persisted,
        });
        expect(result.receipt).toEqual(receipt);
        expect((await record())?.escrowBlob).toBeUndefined();
        expect(apply.mock.calls.length).toBe(2);
    });
    it('does not overwrite a concurrent Mongo change after an authoritative commit', async () => {
        const { input, apply, persisted } = await setup();
        apply.mockImplementationOnce(async () => {
            await models.setEscrowBlobByAuthProvider(
                authProvider,
                {
                    envelope,
                    enclaveKeyId: keyId,
                    enclaveMode: 'nitro',
                    measurements: {},
                    shareVersion: 1,
                    createdAt: new Date(),
                },
                1
            );
            return {
                envelope: persisted,
                receipt,
                authorityGeneration: 'fresh-g1',
                enrollmentVersion: 1,
                enrollmentEpoch: 1,
            };
        });
        await expect(owner().escrow.enroll(input)).rejects.toMatchObject({ code: 'CONFLICT' });
        expect((await record())?.escrowBlob?.envelope).toEqual(envelope);
        expect(apply).toHaveBeenCalledTimes(1);
    });
    describe('authority tenant decoupled from the app tenant (VetPass on the learncard enclave)', () => {
        const vetpassOwner = () =>
            appRouter.createCaller({
                domain: 'localhost%3A3000',
                tenant: { id: 'vetpass', emailBranding: {}, resolvedVia: 'header' as const },
                user: { did, isChallengeValid: true, authorizedDid: false },
            });
        afterEach(() => {
            delete process.env.ESCROW_AUTHORITY_TENANT;
        });

        it('serves learncard authority state and applies learncard intents for X-Tenant-Id vetpass', async () => {
            const { input, apply, persisted } = await setup();
            const nonce = 'cd'.repeat(32);
            await expect(
                vetpassOwner().escrow.getAuthorityState({ ...auth, nonce })
            ).resolves.toMatchObject({ state: { tenant: 'learncard' } });
            await expect(vetpassOwner().escrow.enroll(input)).resolves.toMatchObject({
                success: true,
            });
            expect(apply).toHaveBeenCalledTimes(1);
            const signedIntent = await signEscrowEnrollmentIntent(
                {
                    ...input.signedIntent.intent,
                    expectedEnrollmentVersion: 1,
                    action: 'disable',
                    sourceBlobIdentity: await getEscrowBlobIdentity(persisted),
                    targetBlobIdentity: null,
                    allowRewrap: false,
                    requestId: randomUUID(),
                    recoveryEmail: null,
                    recoveryLanguage: null,
                },
                pk
            );
            apply.mockResolvedValueOnce({
                envelope: null,
                receipt,
                authorityGeneration: 'fresh-g1',
                enrollmentVersion: 2,
                enrollmentEpoch: 1,
            });
            await expect(
                vetpassOwner().escrow.disable({
                    ...auth,
                    optOut: false,
                    signedIntent,
                    sourceEnvelope: persisted,
                })
            ).resolves.toMatchObject({ receipt });
            expect(apply).toHaveBeenCalledTimes(2);
        });

        it('rejects an app-tenant (vetpass) intent before reaching the enclave', async () => {
            const { input, apply } = await setup({ intent: 'vetpass' });
            await expect(vetpassOwner().escrow.enroll(input)).rejects.toMatchObject({
                code: 'BAD_REQUEST',
            });
            await expect(owner().escrow.enroll(input)).rejects.toMatchObject({
                code: 'BAD_REQUEST',
            });
            expect(apply).not.toHaveBeenCalled();
            expect((await record())?.escrowBlob).toBeUndefined();
        });

        it('fails closed when the enclave signs a different authority tenant than configured', async () => {
            const { input, apply } = await setup({ enclave: 'scouts' });
            for (const caller of [owner, vetpassOwner]) {
                await expect(
                    caller().escrow.getAuthorityState({ ...auth, nonce: 'ef'.repeat(32) })
                ).rejects.toMatchObject({ code: 'FORBIDDEN' });
                await expect(caller().escrow.enroll(input)).rejects.toMatchObject({
                    code: 'FORBIDDEN',
                });
            }
            expect(apply).not.toHaveBeenCalled();
        });

        it('checks against ESCROW_AUTHORITY_TENANT, not the request tenant', async () => {
            process.env.ESCROW_AUTHORITY_TENANT = 'scouts';
            const { input, apply } = await setup({ enclave: 'scouts', intent: 'scouts' });
            await expect(
                vetpassOwner().escrow.getAuthorityState({ ...auth, nonce: 'ab'.repeat(32) })
            ).resolves.toMatchObject({ state: { tenant: 'scouts' } });
            await expect(vetpassOwner().escrow.enroll(input)).resolves.toMatchObject({
                success: true,
            });
            expect(apply).toHaveBeenCalledTimes(1);
        });

        it('keeps the per-app tenant on holds started from VetPass in authority mode', async () => {
            await enroll();
            const software = getEscrowEnclave();
            __setEscrowEnclaveForTests(
                Object.assign(software, { confirmHold: async () => ({ success: true as const }) })
            );
            const started = await appRouter
                .createCaller({
                    domain: 'localhost%3A3000',
                    tenant: { id: 'vetpass', emailBranding: {}, resolvedVia: 'header' as const },
                })
                .escrow.startRecovery({ ...auth, clientEphemeralPublicKey: recipient.publicKey });
            expect((await findEscrowHoldById(started.holdId))?.tenantId).toBe('vetpass');
        });
    });

    it('suppresses its own started notification and marks requiresConfirmation for an authority-mode hold', async () => {
        await enroll();
        const software = getEscrowEnclave();
        __setEscrowEnclaveForTests(
            Object.assign(software, { confirmHold: async () => ({ success: true as const }) })
        );
        const started = await start();
        const stored = await findEscrowHoldById(started.holdId);
        expect(stored?.requiresConfirmation).toBe(true);
        expect(stored?.startedNotificationPending).toBe(false);
    });
    it('persists an awaiting-confirmation hold even when code delivery failed', async () => {
        await enroll();
        const enclave = getEscrowEnclave();
        const create = enclave.createHold.bind(enclave);
        const delivery = { codeSent: false, proof: { ...receipt, kind: 'snapshot' as const } };
        vi.spyOn(enclave, 'createHold').mockImplementation(async input => ({
            ...(await create(input)),
            delivery,
        }));
        __setEscrowEnclaveForTests(
            Object.assign(enclave, { confirmHold: async () => ({ success: true as const }) })
        );
        const started = await start();
        expect(started.codeSent).toBe(false);
        expect(started.delivery).toEqual(delivery);
        const stored = await findEscrowHoldById(started.holdId);
        expect(stored?.holdRecord).toEqual(started.holdRecord);
        expect(stored?.requiresConfirmation).toBe(true);
        expect(stored?.confirmedAt).toBeUndefined();
    });
    it('persists a cancellation commit receipt before clearing the durable pending marker', async () => {
        await enroll();
        const started = await start();
        const software = getEscrowEnclave();
        __setEscrowEnclaveForTests(
            Object.assign(software, { cancelHold: async () => ({ receipt }) })
        );
        await owner().escrow.cancelRecovery(auth);
        const cancelled = await findEscrowHoldById(started.holdId);
        expect(cancelled?.enclaveCancelConfirmedAt).toBeInstanceOf(Date);
        expect(cancelled?.enclaveCancelPendingAt).toBeUndefined();
        expect(cancelled?.enclaveCancelReceipt).toEqual(receipt);
    });
});

describe('A6 escrow recovery', () => {
    it('preserves previous key IDs in the attestation route after rotation', async () => {
        const enclave = getEscrowEnclave();
        const attestation = await enclave.getAttestation();
        vi.spyOn(enclave, 'getAttestation').mockResolvedValue({
            ...attestation,
            previousKeyIds: ['retired-key-1', 'retired-key-2'],
        });
        expect(await getClient().escrow.getAttestation({})).toMatchObject({
            attestation: { ...attestation, previousKeyIds: ['retired-key-1', 'retired-key-2'] },
        });
    });

    describe('LC-2485 school address shared after enrollment', () => {
        const school = 'student@school.example';
        const identity = (key: string, primaryDid: string, uid: string, email = school) =>
            upsertClassLinkIdentity({
                identityKey: key,
                tenantId: 'tenant-shared',
                sub: key,
                role: 'student',
                email,
                sealedStateStudentId: null,
                state: 'XX',
                firebaseUid: uid,
                subject: `${key}-subject`,
                primaryDid,
                lastAuthTime: new Date(),
            });
        const sealToSchool = () =>
            models
                .getUserKeysCollection()
                .updateOne(
                    { primaryDid: did },
                    { $set: { escrowContactDigest: contactDigest(school) } }
                );

        afterEach(() =>
            getClassLinkIdentitiesCollection().deleteMany({ tenantId: 'tenant-shared' })
        );

        it("still starts a reset while the sealed school address is this account's alone", async () => {
            await enroll();
            await sealToSchool();
            await identity('classlink:tenant-shared:a', did, 'uid-a');
            await expect(start()).resolves.toMatchObject({ status: 'pending' });
        });

        it('refuses a reset once another student has the same school address', async () => {
            await enroll();
            await sealToSchool();
            await identity('classlink:tenant-shared:a', did, 'uid-a');
            await identity('classlink:tenant-shared:b', 'did:key:other-student', 'uid-b');
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await expect(start()).rejects.toMatchObject({
                code: 'PRECONDITION_FAILED',
                message: SHARED_SCHOOL_CONTACT_MESSAGE,
            });
            expect(warn).toHaveBeenCalledWith('escrow.hold.shared_school_contact');
        });

        it('refuses a reset when the district gave the sealed address to another student after changing this one', async () => {
            await enroll();
            await sealToSchool();
            await identity('classlink:tenant-shared:a', did, 'uid-a');
            // The district moves A to a new address, then reuses the old one for B.
            await identity('classlink:tenant-shared:a', did, 'uid-a', 'student.new@school.example');
            await identity('classlink:tenant-shared:b', 'did:key:other-student', 'uid-b');
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await expect(start()).rejects.toMatchObject({
                code: 'PRECONDITION_FAILED',
                message: SHARED_SCHOOL_CONTACT_MESSAGE,
            });
        });

        it('refuses a reset sealed to an address the district moved the account off, even if no one else signed in with it', async () => {
            await enroll();
            await sealToSchool();
            await identity('classlink:tenant-shared:a', did, 'uid-a');
            await identity('classlink:tenant-shared:a', did, 'uid-a', 'student.new@school.example');
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await expect(start()).rejects.toMatchObject({
                code: 'PRECONDITION_FAILED',
                message: SHARED_SCHOOL_CONTACT_MESSAGE,
            });
        });

        it('refuses to confirm a code once the address becomes shared after the reset started', async () => {
            await enroll();
            await sealToSchool();
            await identity('classlink:tenant-shared:a', did, 'uid-a');
            const started = await start();
            await identity('classlink:tenant-shared:b', 'did:key:other-student', 'uid-b');
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await expect(
                getClient().escrow.confirmRecovery({ ...resume(started), code: '12345678' })
            ).rejects.toMatchObject({
                code: 'PRECONDITION_FAILED',
                message: SHARED_SCHOOL_CONTACT_MESSAGE,
            });
            expect(warn).toHaveBeenCalledWith('escrow.confirm.shared_school_contact');
        });

        it('refuses to complete a reset once the address becomes shared during the waiting period', async () => {
            setDuration(1);
            await enroll();
            await sealToSchool();
            await identity('classlink:tenant-shared:a', did, 'uid-a');
            const started = await start();
            await identity('classlink:tenant-shared:b', 'did:key:other-student', 'uid-b');
            advanceToRelease(started);
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await expect(
                getClient().escrow.completeRecovery(resume(started))
            ).rejects.toMatchObject({
                code: 'PRECONDITION_FAILED',
                message: SHARED_SCHOOL_CONTACT_MESSAGE,
            });
            expect(warn).toHaveBeenCalledWith('escrow.complete.shared_school_contact');
        });

        it('refuses to resend a code once the address becomes shared after the reset started', async () => {
            await enroll();
            await sealToSchool();
            await identity('classlink:tenant-shared:a', did, 'uid-a');
            const started = await start();
            await identity('classlink:tenant-shared:b', 'did:key:other-student', 'uid-b');
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await expect(
                getClient().escrow.resendRecoveryCode(resume(started))
            ).rejects.toMatchObject({
                code: 'PRECONDITION_FAILED',
                message: SHARED_SCHOOL_CONTACT_MESSAGE,
            });
            expect(warn).toHaveBeenCalledWith('escrow.resend.shared_school_contact');
        });
    });

    it('P4.2 stores the full enclave record and releases exactly that record', async () => {
        setDuration(1);
        await enroll();
        const enclave = getEscrowEnclave();
        const create = vi.spyOn(enclave, 'createHold');
        const release = vi.spyOn(enclave, 'releaseEscrow');
        const started = await start();
        const stored = await findEscrowHoldById(started.holdId);
        const created = await create.mock.results[0]!.value;
        expect(stored?.holdRecord).toEqual(created.holdRecord);
        expect(stored?.holdRecord).toMatchObject({
            hold: {
                holdId: started.holdId,
                did,
                shareVersion: 1,
                enrollmentEpoch: 1,
                blobHash: (await record())?.escrowBlob?.blobHash,
                releasePolicy: 'hold',
                clientEphemeralPublicKey: recipient.publicKey,
                signature: 'software-mode-unsigned',
                createdLo: expect.any(Number),
                createdHi: expect.any(Number),
                policyVersion: 1,
            },
            holdDurationMs: 1,
            ledgerSeq: 0,
        });
        expect(create).toHaveBeenCalledWith({
            envelope,
            holdId: started.holdId,
            expectedDid: did,
            expectedShareVersion: 1,
            enrollmentEpoch: 1,
            releasePolicy: 'hold',
            clientEphemeralPublicKey: recipient.publicKey,
        });
        expect(Date.parse(started.releaseAfter)).toBe(
            created.holdRecord.hold.createdHi + created.holdRecord.holdDurationMs + 60_000
        );
        advanceToRelease(started);
        await getClient().escrow.completeRecovery(resume(started));
        expect(release).toHaveBeenCalledWith(expect.objectContaining({ hold: stored?.holdRecord }));
        expect(release.mock.calls[0]![0].hold).not.toHaveProperty('status');
    });
    it('P4.2 never inserts a Mongo hold when enclave creation fails', async () => {
        await enroll();
        vi.spyOn(getEscrowEnclave(), 'createHold').mockRejectedValueOnce(
            new EscrowUnavailableError()
        );
        await expect(start()).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
        expect(
            await getEscrowHoldsCollection().countDocuments({ 'authProvider.id': authProvider.id })
        ).toBe(0);
    });
    it('P4.2 increments enrollment epochs on authenticated re-enrollment', async () => {
        await enroll();
        expect((await record())?.escrowBlob?.enrollmentEpoch).toBe(1);
        await enroll();
        expect((await record())?.escrowBlob?.enrollmentEpoch).toBe(2);
    });
    it.each(['did', 'link', 'remove'] as const)(
        'P4.2 calls enclave cancel after %s cancellation and tolerates failure',
        async kind => {
            await enroll();
            const started = await start();
            const stored = await findEscrowHoldById(started.holdId);
            let statusAtEnclaveCall: string | undefined;
            const cancel = vi
                .spyOn(getEscrowEnclave(), 'cancelHold')
                .mockImplementationOnce(async () => {
                    statusAtEnclaveCall = (await findEscrowHoldById(started.holdId))?.status;
                    throw new EscrowUnavailableError();
                });
            const expectedCancel = {
                envelope,
                hold: stored?.holdRecord,
                clientEphemeralPublicKey: recipient.publicKey,
                expectedDid: did,
            };
            if (kind === 'did')
                expect(await owner().escrow.cancelRecovery(auth)).toEqual({
                    success: true,
                    cancelled: true,
                });
            else if (kind === 'remove') await owner().escrow.remove({ ...auth, optOut: false });
            else {
                const token = generateEscrowCancelToken();
                await getEscrowHoldsCollection().updateOne(
                    { _id: started.holdId },
                    { $set: { cancelTokenHash: hashEscrowCancelToken(token) } }
                );
                expect(
                    await getClient().escrow.cancelRecoveryByLink({ holdId: started.holdId, token })
                ).toEqual({ cancelled: true });
            }
            expect(cancel).toHaveBeenCalledExactlyOnceWith(expectedCancel);
            expect(statusAtEnclaveCall).toBe('cancelled');
            expect(await findEscrowHoldById(started.holdId)).toMatchObject({
                status: 'cancelled',
                enclaveCancelPendingAt: expect.any(Date),
                enclaveCancelAttempts: 1,
            });
            expect(
                (await findEscrowHoldById(started.holdId))?.enclaveCancelConfirmedAt
            ).toBeUndefined();
            if (kind === 'remove') {
                envelope = await encryptEscrowBlob(
                    { recoveryShare: shares.recoveryShare, did, shareVersion: 1 },
                    enclaveKeys.publicKey,
                    keyId
                );
                await enroll();
            }
            const create = vi.spyOn(getEscrowEnclave(), 'createHold');
            await expect(start()).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
            expect(create).not.toHaveBeenCalled();
            await runEscrowHoldReminders();
            expect(await findEscrowHoldById(started.holdId)).toMatchObject({
                status: 'cancelled',
                enclaveCancelConfirmedAt: expect.any(Date),
                enclaveCancelAttempts: 2,
            });
            expect(
                (await findEscrowHoldById(started.holdId))?.enclaveCancelPendingAt
            ).toBeUndefined();
            expect(cancel).toHaveBeenCalledTimes(2);
            expect(cancel).toHaveBeenLastCalledWith(expectedCancel);
            await runEscrowHoldReminders();
            expect(cancel).toHaveBeenCalledTimes(2);
            await expect(start()).resolves.toMatchObject({ status: 'pending' });
        }
    );
    it.each([23, -1])(
        'keeps unavailable cancellation pending and alarms at %s hours before release',
        async hours => {
            await enroll();
            const started = await start();
            const now = new Date();
            await getEscrowHoldsCollection().updateOne(
                { _id: started.holdId },
                {
                    $set: { releaseAfter: new Date(now.getTime() + hours * 60 * 60_000) },
                }
            );
            const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            vi.spyOn(getEscrowEnclave(), 'cancelHold').mockRejectedValue(
                new EscrowUnavailableError()
            );
            await expect(owner().escrow.cancelRecovery(auth)).resolves.toEqual({
                success: true,
                cancelled: true,
            });
            log.mockClear();
            await runEscrowHoldReminders({ now });
            expect(await findEscrowHoldById(started.holdId)).toMatchObject({
                enclaveCancelPendingAt: expect.any(Date),
                enclaveCancelAttempts: 2,
            });
            expect(
                (await findEscrowHoldById(started.holdId))?.enclaveCancelConfirmedAt
            ).toBeUndefined();
            expect(log).toHaveBeenCalledWith(
                '[escrow-cancellation]',
                'Escrow enclave cancellation unconfirmed within 24h of release or overdue'
            );
            expect(JSON.stringify(log.mock.calls)).not.toContain(authProvider.id);
            expect(JSON.stringify(log.mock.calls)).not.toContain(envelope.ciphertext);
        }
    );

    it('does not mistake a policy or terminal refusal for confirmed cancellation', async () => {
        await enroll();
        const started = await start();
        vi.spyOn(getEscrowEnclave(), 'cancelHold').mockRejectedValue(new EscrowPolicyError());
        await owner().escrow.cancelRecovery(auth);
        await runEscrowHoldReminders();
        expect(
            (await findEscrowHoldById(started.holdId))?.enclaveCancelConfirmedAt
        ).toBeUndefined();
        await expect(start()).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
    });

    it('refuses a replacement enclave hold when superseded cancellation is unavailable', async () => {
        await enroll();
        const started = await start();
        await getEscrowHoldsCollection().updateOne(
            { _id: started.holdId },
            {
                $set: { requestedAt: new Date(Date.now() - 2 * 24 * 60 * 60_000) },
            }
        );
        const create = vi.spyOn(getEscrowEnclave(), 'createHold');
        vi.spyOn(getEscrowEnclave(), 'cancelHold').mockRejectedValue(new EscrowUnavailableError());
        await expect(
            getClient().escrow.startRecovery({
                ...auth,
                clientEphemeralPublicKey: recipient.publicKey,
                restart: true,
            })
        ).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
        expect(create).not.toHaveBeenCalled();
        expect(await findEscrowHoldById(started.holdId)).toMatchObject({
            status: 'cancelled',
            cancelReason: 'superseded',
            enclaveCancelPendingAt: expect.any(Date),
        });
    });

    it('P4.2 rejects legacy release records but still permits cancelling them', async () => {
        setDuration(1);
        await enroll();
        const started = await start();
        await getEscrowHoldsCollection().updateOne(
            { _id: started.holdId },
            { $unset: { holdRecord: '' } }
        );
        const release = vi.spyOn(getEscrowEnclave(), 'releaseEscrow');
        const cancel = vi.spyOn(getEscrowEnclave(), 'cancelHold');
        await expect(getClient().escrow.completeRecovery(resume(started))).rejects.toMatchObject({
            code: 'FORBIDDEN',
            message: 'This recovery request is no longer valid.',
        });
        expect(release).not.toHaveBeenCalled();
        await owner().escrow.cancelRecovery(auth);
        expect(cancel).not.toHaveBeenCalled();
        expect((await findEscrowHoldById(started.holdId))?.status).toBe('cancelled');
    });
    it('1: exposes the configured software attestation and exact OpenAPI routes', async () => {
        const result = await getClient().escrow.getAttestation({});
        expect(result.attestation.mode).toBe('software');
        expect(result.attestation.publicKey === enclaveKeys.publicKey).toBe(true);
        expect(result.holdDurationMs).toBe(60_000);
        const document = generateOpenApiDocument(appRouter, {
            title: 'Test',
            version: '1',
            baseUrl: 'https://example.com',
        });
        for (const [path, method] of [
            ['/keys/escrow/attestation', 'get'],
            ['/keys/escrow', 'post'],
            ['/keys/escrow', 'delete'],
            ['/keys/escrow/opt-in', 'post'],
            ['/keys/escrow/recover', 'post'],
            ['/keys/escrow/status', 'get'],
            ['/keys/escrow/cancel', 'post'],
            ['/keys/escrow/cancel-link', 'post'],
            ['/keys/escrow/complete', 'post'],
        ] as const)
            expect(document.paths?.[path]?.[method]).toBeDefined();
    });

    it('passes a hex-decoded nonce through to the enclave', async () => {
        const spy = vi.spyOn(getEscrowEnclave(), 'getAttestation');
        const nonceHex = 'ab'.repeat(32);

        await getClient().escrow.getAttestation({ nonce: nonceHex });

        expect(spy).toHaveBeenCalledWith(Uint8Array.from(Buffer.from(nonceHex, 'hex')));
    });

    it('rejects attestation without a nonce when the mode is remote', async () => {
        process.env.ESCROW_ENCLAVE_MODE = 'remote';
        process.env.ESCROW_ENCLAVE_REMOTE_URL = 'http://localhost:5999';
        process.env.ESCROW_ENCLAVE_REMOTE_TOKEN = 'r'.repeat(32);
        __setEscrowEnclaveForTests(undefined);
        try {
            await expect(getClient().escrow.getAttestation({})).rejects.toMatchObject({
                code: 'BAD_REQUEST',
            });
        } finally {
            delete process.env.ESCROW_ENCLAVE_REMOTE_URL;
            delete process.env.ESCROW_ENCLAVE_REMOTE_TOKEN;
            process.env.ESCROW_ENCLAVE_MODE = 'software';
            __setEscrowEnclaveForTests(undefined);
        }
    });

    it('disables the escrow router when remote mode is missing its URL/token', async () => {
        process.env.ESCROW_ENCLAVE_MODE = 'remote';
        __setEscrowEnclaveForTests(undefined);
        try {
            await expect(getClient().escrow.getAttestation({})).rejects.toMatchObject({
                code: 'PRECONDITION_FAILED',
                message: 'Escrow recovery is not available.',
            });
        } finally {
            process.env.ESCROW_ENCLAVE_MODE = 'software';
            __setEscrowEnclaveForTests(undefined);
        }
    });

    it('2: stores the verified blob and a confirmed version-matched descriptor atomically', async () => {
        await expect(enroll()).resolves.toEqual({ success: true, shareVersion: 1 });
        const stored = await record();
        expect(stored?.recoveryMethods).toEqual([
            expect.objectContaining({
                type: 'escrow',
                confirmationStatus: 'confirmed',
                confirmedAt: expect.any(Date),
                shareVersion: 1,
            }),
        ]);
        expect(JSON.stringify(stored?.escrowBlob?.envelope) === JSON.stringify(envelope)).toBe(
            true
        );
        await expect(owner().keys.getRecoveryShare({ ...auth, type: 'escrow' })).resolves.toEqual({
            shareVersion: 1,
        });
    });

    it('3: rejects wrong owners, stale versions, embedded mismatches, key IDs, tampering and opt-out', async () => {
        const input = { ...auth, envelope, shareVersion: 1, enclaveKeyId: keyId };
        await expect(
            getClient({ did: 'did:key:other', isChallengeValid: true }).escrow.enroll(input)
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        await expect(owner().escrow.enroll({ ...input, shareVersion: 2 })).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        for (const overrides of [{ did: 'did:key:other' }, { shareVersion: 2 }]) {
            const bad = await encryptEscrowBlob(
                { did, shareVersion: 1, recoveryShare: shares.recoveryShare, ...overrides },
                enclaveKeys.publicKey,
                keyId
            );
            await expect(owner().escrow.enroll({ ...input, envelope: bad })).rejects.toMatchObject({
                code: 'BAD_REQUEST',
            });
        }
        await expect(
            owner().escrow.enroll({ ...input, enclaveKeyId: 'unknown' })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        await expect(
            owner().escrow.enroll({ ...input, envelope: { ...envelope, keyId: 'unknown' } })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        await expect(
            owner().escrow.enroll({ ...input, envelope: { ...envelope, ciphertext: 'invalid' } })
        ).rejects.toMatchObject({
            code: 'BAD_REQUEST',
            message: 'Invalid automatic recovery material.',
        });
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { escrowOptedOutAt: new Date() } }
        );
        expect((await owner().keys.getAuthShare(auth))?.escrowOptedOut).toBe(true);
        await expect(enroll()).rejects.toMatchObject({
            code: 'CONFLICT',
            message: 'Automatic recovery is turned off for this account.',
        });
        expect((await record())?.escrowBlob).toBeUndefined();
    });

    it('4: creates one pending hold and never resets its clock or replaces its recipient key', async () => {
        await enroll();
        const first = await start();
        const another = await generateEscrowKeyPair();
        const second = await getClient().escrow.startRecovery({
            ...auth,
            clientEphemeralPublicKey: another.publicKey,
        });
        expect(second).toEqual({ ...first, resumeToken: null });
        const stored = await findEscrowHoldById(first.holdId);
        expect(stored?.clientEphemeralPublicKey === recipient.publicKey).toBe(true);
        expect(stored?.resumeTokenHash === hashEscrowResumeToken(resume(first).resumeToken)).toBe(
            true
        );
        expect(stored?.cancelTokenHash).toMatch(/^[0-9a-f]{64}$/);
        expect(stored?.identityProofType).toBe('auth-token');
    });

    it('persists the caller-resolved tenant id on the hold startRecovery creates', async () => {
        await enroll();
        const vetpassClient = appRouter.createCaller({
            domain: 'example.com',
            tenant: { id: 'vetpass', emailBranding: {}, resolvedVia: 'header' as const },
        });
        const started = await vetpassClient.escrow.startRecovery({
            ...auth,
            clientEphemeralPublicKey: recipient.publicKey,
        });
        expect((await findEscrowHoldById(started.holdId))?.tenantId).toBe('vetpass');
        // The default caller (no X-Tenant-Id) resolves to 'learncard' (getClient's own default).
        await owner().escrow.cancelRecovery(auth);
        const second = await start();
        expect((await findEscrowHoldById(second.holdId))?.tenantId).toBe('learncard');
    });

    it('throttles a restart within 24 hours without changing the pending hold', async () => {
        await enroll();
        const first = await start();
        // The 'started' notification write is fire-and-forget; wait for it to
        // land so this snapshot is stable before comparing against it below.
        await vi.waitFor(async () => {
            expect((await findEscrowHoldById(first.holdId))?.notifications).toHaveLength(1);
        });
        const before = await findEscrowHoldById(first.holdId);
        await expect(
            getClient().escrow.startRecovery({
                ...auth,
                clientEphemeralPublicKey: recipient.publicKey,
                restart: true,
            })
        ).rejects.toMatchObject({
            code: 'TOO_MANY_REQUESTS',
            message: `A recovery request was started recently. Try again after ${new Date(Date.parse(first.requestedAt) + 86_400_000).toISOString()}.`,
        });
        expect(await findEscrowHoldById(first.holdId)).toEqual(before);
    });

    it('restarts after 24 hours with fresh secrets and a full waiting period', async () => {
        await enroll();
        const first = await start();
        const another = await generateEscrowKeyPair();
        const now = new Date(Date.parse(first.requestedAt) + 86_400_000);
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(now);
        const second = await getClient().escrow.startRecovery({
            ...auth,
            clientEphemeralPublicKey: another.publicKey,
            restart: true,
        });
        expect(second.holdId).not.toBe(first.holdId);
        expect(second.resumeToken).toBeTruthy();
        expect(second.resumeToken).not.toBe(first.resumeToken);
        expect(second.requestedAt).toBe(now.toISOString());
        expect(second.releaseAfter).toBe(new Date(now.getTime() + 120_000).toISOString());
        expect(await findEscrowHoldById(first.holdId)).toMatchObject({
            status: 'cancelled',
            cancelReason: 'superseded',
            cancelledBy: 'system',
        });
        expect(await findEscrowHoldById(second.holdId)).toMatchObject({
            status: 'pending',
            clientEphemeralPublicKey: another.publicKey,
            resumeTokenHash: hashEscrowResumeToken(resume(second).resumeToken),
        });
    });

    it('returns conflict rather than unusable resume secrets when a restart races', async () => {
        await enroll();
        vi.spyOn(models, 'createEscrowHold').mockRejectedValueOnce({ code: 11000 });
        await expect(
            getClient().escrow.startRecovery({
                ...auth,
                clientEphemeralPublicKey: recipient.publicKey,
                restart: true,
            })
        ).rejects.toMatchObject({
            code: 'CONFLICT',
            message: 'Recovery state changed; please retry.',
        });
    });

    it('4: handles simultaneous starts through the partial unique index', async () => {
        await enroll();
        const results = await Promise.all([start(), start(), start()]);
        expect(new Set(results.map(result => result.holdId)).size).toBe(1);
        expect(results.filter(result => result.resumeToken !== null)).toHaveLength(1);
    });

    it('supersedes a waiting hold after share rotation and escrow re-enrollment', async () => {
        await enroll();
        const first = await start();
        await owner().keys.storeAuthShare({
            ...auth,
            primaryDid: did,
            authShare: { encryptedData: shares.authShare, encryptedDek: '', iv: '' },
        });
        const replacement = await encryptEscrowBlob(
            { recoveryShare: shares.recoveryShare, did, shareVersion: 2 },
            enclaveKeys.publicKey,
            keyId
        );
        await owner().escrow.enroll({
            ...auth,
            envelope: replacement,
            shareVersion: 2,
            enclaveKeyId: keyId,
        });
        const second = await start();
        expect(second.holdId).not.toBe(first.holdId);
        expect(second.resumeToken).toBeTruthy();
        expect(await findEscrowHoldById(first.holdId)).toMatchObject({
            status: 'cancelled',
            cancelReason: 'superseded',
        });
        expect(await findEscrowHoldById(second.holdId)).toMatchObject({
            status: 'pending',
            shareVersion: 2,
        });
    });

    it.each(['version', 'rotation', 'ciphertext', 'removed'] as const)(
        'burns the claim without releasing material changed during claim: %s',
        async change => {
            setDuration(1);
            await enroll();
            const hold = await start();
            advanceToRelease(hold);
            const claim = models.completeEscrowHold;
            vi.spyOn(models, 'completeEscrowHold').mockImplementationOnce(async id => {
                await getUserKeysCollection().updateOne(
                    { 'authProviders.id': authProvider.id },
                    change === 'removed'
                        ? { $unset: { escrowBlob: '' } }
                        : change === 'version'
                          ? { $set: { 'escrowBlob.shareVersion': 2 } }
                          : change === 'rotation'
                            ? { $set: { shareVersion: 2 } }
                            : { $set: { 'escrowBlob.envelope.ciphertext': 'replacement' } }
                );
                return claim(id);
            });
            const release = vi.spyOn(getEscrowEnclave(), 'releaseEscrow');
            await expect(getClient().escrow.completeRecovery(resume(hold))).rejects.toMatchObject({
                code: 'FORBIDDEN',
                message: 'This recovery request is no longer valid.',
            });
            expect(release).not.toHaveBeenCalled();
            expect(await findEscrowHoldById(hold.holdId)).toMatchObject({
                status: 'cancelled',
                cancelReason: 'release-failed',
            });
        }
    );

    it('5: accepts one-use recover sessions and hides invalid or unavailable identities', async () => {
        await enroll();
        // Only an email-OTP proof (or none, for tokens minted before the field) is accepted.
        const forged = await createRecoverySession({
            scope: 'recover',
            authProvider,
            proof: 'passkey' as 'email-otp',
        });
        await expect(
            getClient().escrow.startRecovery({
                recoverySessionToken: forged,
                clientEphemeralPublicKey: recipient.publicKey,
            })
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
        const recoverySessionToken = await createRecoverySession({
            scope: 'recover',
            authProvider,
        });
        const started = await getClient().escrow.startRecovery({
            recoverySessionToken,
            clientEphemeralPublicKey: recipient.publicKey,
        });
        expect((await findEscrowHoldById(started.holdId))?.identityProofType).toBe(
            'recovery-session'
        );
        const unavailable = {
            code: 'NOT_FOUND',
            message: 'Automatic recovery is not available for this account.',
        };
        await expect(
            getClient().escrow.startRecovery({
                recoverySessionToken,
                clientEphemeralPublicKey: recipient.publicKey,
            })
        ).rejects.toMatchObject(unavailable);
        const missingSession = await createRecoverySession({
            scope: 'recover',
            authProvider: { type: 'firebase', id: randomUUID() },
        });
        await expect(
            getClient().escrow.startRecovery({
                recoverySessionToken: missingSession,
                clientEphemeralPublicKey: recipient.publicKey,
            })
        ).rejects.toMatchObject(unavailable);
        await owner().escrow.remove({ ...auth, optOut: false });
        await expect(start()).rejects.toMatchObject(unavailable);
    });

    it('6: supports header-based active-device status, token status, cancellation and idempotency', async () => {
        await enroll();
        const started = await start();
        const active = appRouter.createCaller({
            domain: 'example.com',
            providerToken: auth.authToken,
            tenant: { id: 'learncard', emailBranding: {}, resolvedVia: 'default' },
        });
        const status = await active.escrow.getStatus({ providerType: 'firebase' });
        expect(status.hold).toEqual({
            holdId: started.holdId,
            status: 'pending',
            requestedAt: started.requestedAt,
            releaseAfter: started.releaseAfter,
            releasePolicy: 'hold',
            // [D] Opaque signed hold record the client independently verifies;
            // software mode's placeholder is still returned, just unsigned.
            holdRecord: started.holdRecord,
        });
        await expect(getClient().escrow.getStatus(resume(started))).resolves.toEqual(status);
        const viaHeader = appRouter.createCaller({
            domain: 'example.com',
            providerToken: resume(started).resumeToken,
            tenant: { id: 'learncard', emailBranding: {}, resolvedVia: 'default' },
        });
        await expect(viaHeader.escrow.getStatus({ holdId: started.holdId })).resolves.toEqual(
            status
        );
        await expect(getClient().escrow.getStatus({ holdId: started.holdId })).resolves.toEqual({
            hold: null,
        });
        await expect(
            getClient().escrow.getStatus({ holdId: started.holdId, resumeToken: 'wrong' })
        ).resolves.toEqual({ hold: null });
        await expect(
            getClient().escrow.getStatus({ holdId: randomUUID(), resumeToken: 'wrong' })
        ).resolves.toEqual({ hold: null });
        await expect(
            getClient({ did: 'did:key:other', isChallengeValid: true }).escrow.cancelRecovery(auth)
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        await expect(owner().escrow.cancelRecovery(auth)).resolves.toEqual({
            success: true,
            cancelled: true,
        });
        await expect(owner().escrow.cancelRecovery(auth)).resolves.toEqual({
            success: true,
            cancelled: false,
        });
        await expect(getClient().escrow.completeRecovery(resume(started))).rejects.toMatchObject({
            code: 'FORBIDDEN',
            message: 'This recovery request was cancelled.',
        });
        expect(
            (await getClient().escrow.getStatus(resume(started))).hold?.cancelledAt
        ).toBeDefined();
    });

    describe('escrow.cancelRecoveryByLink', () => {
        // startRecovery never returns the plaintext cancelToken (it only ever
        // reaches the user via the P5.4 email), so these tests install a
        // known token's hash directly, exactly like a real cancelTokenHash
        // written by createEscrowHold — everything else about the hold comes
        // from the real startRecovery flow via start().
        const setCancelToken = async (holdId: string, token: string): Promise<void> => {
            await getEscrowHoldsCollection().updateOne(
                { _id: holdId },
                { $set: { cancelTokenHash: hashEscrowCancelToken(token) } }
            );
        };

        it('cancels a pending hold, burns the token, and leaves cancelReason unset', async () => {
            await enroll();
            const started = await start();
            const token = generateEscrowCancelToken();
            await setCancelToken(started.holdId, token);
            await expect(
                getClient().escrow.cancelRecoveryByLink({ holdId: started.holdId, token })
            ).resolves.toEqual({ cancelled: true });
            const hold = await findEscrowHoldById(started.holdId);
            expect(hold).toMatchObject({ status: 'cancelled', cancelledBy: 'link' });
            expect(hold?.cancelTokenUsedAt).toBeInstanceOf(Date);
            expect(hold?.cancelReason).toBeUndefined();
        });

        it('rejects reusing an already-used link', async () => {
            await enroll();
            const started = await start();
            const token = generateEscrowCancelToken();
            await setCancelToken(started.holdId, token);
            await getClient().escrow.cancelRecoveryByLink({ holdId: started.holdId, token });
            await expect(
                getClient().escrow.cancelRecoveryByLink({ holdId: started.holdId, token })
            ).resolves.toEqual({ cancelled: false });
        });

        it('rejects a wrong token without leaking which condition failed, and leaves the hold pending', async () => {
            await enroll();
            const started = await start();
            await setCancelToken(started.holdId, generateEscrowCancelToken());
            await expect(
                getClient().escrow.cancelRecoveryByLink({
                    holdId: started.holdId,
                    token: generateEscrowCancelToken(),
                })
            ).resolves.toEqual({ cancelled: false });
            expect((await findEscrowHoldById(started.holdId))?.status).toBe('pending');
        });

        it('rejects a non-pending (already completed) hold', async () => {
            setDuration(1);
            await enroll();
            const started = await start();
            const token = generateEscrowCancelToken();
            await setCancelToken(started.holdId, token);
            advanceToRelease(started);
            await getClient().escrow.completeRecovery(resume(started));
            await expect(
                getClient().escrow.cancelRecoveryByLink({ holdId: started.holdId, token })
            ).resolves.toEqual({ cancelled: false });
        });

        it('rejects an unknown holdId', async () => {
            await expect(
                getClient().escrow.cancelRecoveryByLink({
                    holdId: randomUUID(),
                    token: generateEscrowCancelToken(),
                })
            ).resolves.toEqual({ cancelled: false });
        });

        it('allows exactly one of two concurrent calls with the same link to succeed', async () => {
            await enroll();
            const started = await start();
            const token = generateEscrowCancelToken();
            await setCancelToken(started.holdId, token);
            const results = await Promise.all([
                getClient().escrow.cancelRecoveryByLink({ holdId: started.holdId, token }),
                getClient().escrow.cancelRecoveryByLink({ holdId: started.holdId, token }),
            ]);
            expect(results.filter(result => result.cancelled)).toHaveLength(1);
            expect(results.filter(result => !result.cancelled)).toHaveLength(1);
        });

        it('refuses completeRecovery for a hold cancelled via link', async () => {
            await enroll();
            const started = await start();
            const token = generateEscrowCancelToken();
            await setCancelToken(started.holdId, token);
            await getClient().escrow.cancelRecoveryByLink({ holdId: started.holdId, token });
            await expect(
                getClient().escrow.completeRecovery(resume(started))
            ).rejects.toMatchObject({
                code: 'FORBIDDEN',
                message: 'This recovery request was cancelled.',
            });
        });
    });

    it('7: independently enforces waiting periods in the route and the software enclave', async () => {
        await enroll();
        const started = await start();
        const enclave = getEscrowEnclave();
        const release = vi.spyOn(enclave, 'releaseEscrow');
        await expect(getClient().escrow.completeRecovery(resume(started))).rejects.toMatchObject({
            code: 'FORBIDDEN',
            message: 'This recovery request is still in its waiting period.',
        });
        expect(release).not.toHaveBeenCalled();
        const hold = await findEscrowHoldById(started.holdId);
        if (!hold) throw new Error('Missing test hold');
        await expect(
            enclave.releaseEscrow({
                envelope,
                hold: hold.holdRecord,
                expectedDid: did,
                clientEphemeralPublicKey: recipient.publicKey,
                now: new Date(hold.holdRecord.hold.createdHi + hold.holdRecord.holdDurationMs - 1),
            })
        ).rejects.toBeInstanceOf(EscrowPolicyError);
        await expect(
            enclave.releaseEscrow({
                envelope,
                hold: hold.holdRecord,
                expectedDid: did,
                clientEphemeralPublicKey: enclaveKeys.publicKey,
                now: hold.releaseAfter,
            })
        ).rejects.toBeInstanceOf(EscrowPolicyError);
    });

    it('8: releases once after the hold, reconstructs the original private key and issues a rebind session', async () => {
        setDuration(1);
        await enroll();
        const started = await start();
        advanceToRelease(started);
        const recovered = await getClient().escrow.completeRecovery(resume(started));
        const opened = await openEscrowRelease(recovered.sealedShare, recipient.privateKey);
        expect(opened.did).toBe(did);
        expect(opened.holdId).toBe(started.holdId);
        expect(opened.shareVersion).toBe(1);
        expect(
            (await reconstructFromShares([
                opened.recoveryShare,
                recovered.authShare.encryptedData,
            ])) === pk
        ).toBe(true);
        expect((await findEscrowHoldById(started.holdId))?.status).toBe('completed');
        expect(await consumeRecoverySession(recovered.rebindSessionToken, 'rebind')).toMatchObject({
            authProvider,
        });
        await expect(getClient().escrow.completeRecovery(resume(started))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
    });

    it('8: concurrent completions invoke the enclave once and only terminal failures burn the hold', async () => {
        setDuration(1);
        await enroll();
        const started = await start();
        advanceToRelease(started);
        const release = vi.spyOn(getEscrowEnclave(), 'releaseEscrow');
        const results = await Promise.allSettled([
            getClient().escrow.completeRecovery(resume(started)),
            getClient().escrow.completeRecovery(resume(started)),
        ]);
        expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
        expect(release).toHaveBeenCalledTimes(1);
        for (const error of [
            new EscrowBlobError(),
            new EscrowPolicyError(),
            new EscrowUnavailableError(),
        ]) {
            const next = await start();
            advanceToRelease(next);
            release.mockRejectedValueOnce(error);
            await expect(getClient().escrow.completeRecovery(resume(next))).rejects.toMatchObject({
                code:
                    error instanceof EscrowBlobError
                        ? 'INTERNAL_SERVER_ERROR'
                        : error instanceof EscrowPolicyError
                          ? 'FORBIDDEN'
                          : 'PRECONDITION_FAILED',
            });
            if (error instanceof EscrowBlobError) {
                expect(await findEscrowHoldById(next.holdId)).toMatchObject({
                    status: 'cancelled',
                    cancelReason: 'release-failed',
                });
            } else {
                expect(await findEscrowHoldById(next.holdId)).toMatchObject({ status: 'pending' });
                await expect(
                    getClient().escrow.completeRecovery(resume(next))
                ).resolves.toHaveProperty('sealedShare');
            }
        }
    });

    it('9: requires another current confirmed method to opt out, cancels holds, and allows explicit opt-in', async () => {
        await enroll();
        const started = await start();
        for (const method of [
            undefined,
            { shareVersion: 1, confirmationStatus: 'pending' as const },
            { shareVersion: 2, confirmedAt: new Date() },
        ]) {
            if (method)
                await addRecoveryMethodToUserKeyByAuthProvider(authProvider, {
                    type: 'backup',
                    createdAt: new Date(),
                    ...method,
                });
            await expect(owner().escrow.remove({ ...auth, optOut: true })).rejects.toMatchObject({
                code: 'PRECONDITION_FAILED',
                message: 'Set up another recovery method before turning off automatic recovery.',
            });
        }
        await addRecoveryMethodToUserKeyByAuthProvider(authProvider, {
            type: 'backup',
            createdAt: new Date(),
            confirmedAt: new Date(),
            shareVersion: 1,
        });
        await expect(owner().escrow.remove({ ...auth, optOut: true })).resolves.toEqual({
            success: true,
        });
        expect((await record())?.escrowOptedOutAt).toBeInstanceOf(Date);
        expect((await record())?.escrowBlob).toBeUndefined();
        expect((await findEscrowHoldById(started.holdId))?.status).toBe('cancelled');
        await expect(enroll()).rejects.toMatchObject({ code: 'CONFLICT' });
        await expect(start()).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await owner().escrow.optIn(auth);
        await expect(enroll()).resolves.toEqual({ success: true, shareVersion: 1 });
    });

    it('10: blocks bypassing escrow enrollment, confirmation, deletion and recovery', async () => {
        await expect(
            owner().keys.addRecoveryMethod({ ...auth, type: 'escrow' })
        ).rejects.toMatchObject({
            code: 'BAD_REQUEST',
            message: 'Use the automatic recovery enrollment endpoint.',
        });
        await expect(
            owner().keys.confirmRecoveryMethod({ ...auth, type: 'escrow' })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        await expect(
            owner().keys.deleteRecoveryMethod({ ...auth, type: 'escrow' })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        const recoverySessionToken = await createRecoverySession({
            scope: 'recover',
            authProvider,
        });
        await expect(
            getClient().keys.useRecoverySession({ recoverySessionToken, type: 'escrow' })
        ).rejects.toMatchObject({
            code: 'BAD_REQUEST',
            message: 'Use /keys/escrow/recover for automatic recovery.',
        });
    });

    it('11: disables every procedure before DID authorization when the mode is unset', async () => {
        delete process.env.ESCROW_ENCLAVE_MODE;
        __setEscrowEnclaveForTests(undefined);
        try {
            const caller = getClient().escrow;
            const actions = [
                () => caller.getAttestation({}),
                () => caller.enroll({ ...auth, envelope, shareVersion: 1, enclaveKeyId: keyId }),
                () => caller.remove({ ...auth, optOut: false }),
                () => caller.optIn(auth),
                () =>
                    caller.startRecovery({
                        ...auth,
                        clientEphemeralPublicKey: recipient.publicKey,
                    }),
                () => caller.getStatus(auth),
                () => caller.cancelRecovery(auth),
                () => caller.completeRecovery({ holdId: randomUUID(), resumeToken: 'invalid' }),
            ];
            for (const action of actions)
                await expect(action()).rejects.toMatchObject({
                    code: 'PRECONDITION_FAILED',
                    message: 'Escrow recovery is not available.',
                });
        } finally {
            process.env.ESCROW_ENCLAVE_MODE = 'software';
            __setEscrowEnclaveForTests(undefined);
        }
    });

    it('authenticates completion before migration and fails closed before claiming a valid hold', async () => {
        setDuration(1);
        await enroll();
        const started = await start();
        advanceToRelease(started);
        const ready = vi.spyOn(models, 'ensureEscrowHoldsIndexes').mockRejectedValue(
            new Error('Escrow hold index initialization failed', {
                cause: { code: 11000, codeName: 'DuplicateKey' },
            })
        );
        await expect(
            getClient().escrow.completeRecovery({ holdId: started.holdId, resumeToken: 'wrong' })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(ready).not.toHaveBeenCalled();
        await expect(getClient().escrow.completeRecovery(resume(started))).rejects.toMatchObject({
            code: 'INTERNAL_SERVER_ERROR',
        });
        expect(ready).toHaveBeenCalledOnce();
        expect((await findEscrowHoldById(started.holdId))?.status).toBe('pending');
    });

    it('rejects invalid tokens and removed, unconfirmed, replaced or expired recovery material', async () => {
        setDuration(1);
        await enroll();
        const started = await start();
        advanceToRelease(started);
        for (const holdId of [started.holdId, randomUUID()]) {
            await expect(
                getClient().escrow.completeRecovery({ holdId, resumeToken: 'wrong' })
            ).rejects.toMatchObject({
                code: 'FORBIDDEN',
                message: 'This recovery request is invalid.',
            });
        }
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            {
                $set: { 'escrowBlob.shareVersion': 2 },
            }
        );
        await expect(getClient().escrow.completeRecovery(resume(started))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        await enroll();
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { recoveryMethods: [] } }
        );
        await expect(start()).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(getClient().escrow.completeRecovery(resume(started))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        await enroll();
        await getEscrowHoldsCollection().updateOne(
            { _id: started.holdId },
            {
                $set: { releaseAfter: new Date(Date.now() - 31 * 86_400_000) },
            }
        );
        expect((await getClient().escrow.getStatus(resume(started))).hold?.status).toBe('expired');
        await expect(getClient().escrow.completeRecovery(resume(started))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
    });
});

describe('P2-c confirmRecovery reconciliation', () => {
    // A hold the route can confirm, bypassing startRecovery (software mode
    // never sets requiresConfirmation) so these tests can drive confirmHold
    // directly against a mocked authority-mode enclave.
    const createConfirmableHold = async () => {
        const resumeToken = randomUUID().replace(/-/g, '').padEnd(64, 'a');
        const hold = await models.createEscrowHold({
            holdRecord: {
                hold: {
                    holdId: randomUUID(),
                    did,
                    shareVersion: 1,
                    blobHash: 'ab'.repeat(32),
                    enrollmentEpoch: 1,
                    releasePolicy: 'hold',
                    clientEphemeralPublicKey: recipient.publicKey,
                    createdLo: 0,
                    createdHi: 0,
                    policyVersion: 2,
                    signature: 'test-signature',
                },
                holdDurationMs: 60_000,
                ledgerSeq: 0,
            },
            authProvider,
            enclaveEnvelope: envelope,
            primaryDid: did,
            shareVersion: 1,
            identityProofType: 'auth-token',
            requestedAt: new Date(),
            releaseAfter: new Date(Date.now() + 60_000),
            releasePolicy: 'hold',
            clientEphemeralPublicKey: recipient.publicKey,
            resumeTokenHash: models.hashEscrowResumeToken(resumeToken),
            requiresConfirmation: true,
        });
        return { hold, resumeToken };
    };
    // [A2] fixed, in-the-past value standing in for the enclave's
    // authoritative `confirmed_hi_ms` — every call (fresh or idempotent
    // retry) returns the SAME value, exactly like the real enclave's
    // confirmed-once hold state, regardless of when the call actually reaches
    // Mongo.
    const FIXED_CONFIRMED_AT_MS = Date.now() - 7 * 86_400_000;
    const fixedReceipt = {
        version: 1 as const,
        kind: 'commit' as const,
        keyId,
        measurement: Array.from({ length: 32 }, () => 0),
        payload: 'AQ==',
        signature: Buffer.alloc(64).toString('base64'),
    };
    // Mirrors the Rust fix: a repeat confirmHold call against an
    // already-confirmed hold succeeds without re-checking the code.
    const idempotentConfirmHold = vi.fn(async () => ({
        receipt: fixedReceipt,
        confirmedAtMs: FIXED_CONFIRMED_AT_MS,
    }));
    beforeEach(() => idempotentConfirmHold.mockClear());

    it.each(['codeMismatch', 'codeExpired', 'codeLocked'] as const)(
        'returns sanitized confirmation reason %s without confirming',
        async reason => {
            const { hold, resumeToken } = await createConfirmableHold();
            const enclave = getEscrowEnclave();
            enclave.confirmHold = vi.fn().mockRejectedValue(new EscrowCodeError(reason));
            try {
                await expect(
                    getClient().escrow.confirmRecovery({
                        holdId: hold._id,
                        resumeToken,
                        code: '12345678',
                    })
                ).rejects.toMatchObject({ code: 'FORBIDDEN', message: reason });
                expect((await findEscrowHoldById(hold._id))?.confirmedAt).toBeUndefined();
            } finally {
                delete enclave.confirmHold;
            }
        }
    );

    it('allows the SDK commit-to-v2-snapshot readback without a second persistence or deadline shift', async () => {
        const { hold, resumeToken } = await createConfirmableHold();
        const snapshotReceipt = {
            ...fixedReceipt,
            kind: 'snapshot' as const,
            payload: Buffer.from(
                JSON.stringify([
                    'learncard-authority-hold-snapshot-v2',
                    hold.holdRecord.hold.holdId,
                    Array.from({ length: 32 }, () => 7),
                    'pending',
                    FIXED_CONFIRMED_AT_MS,
                    null,
                    'g1',
                ])
            ).toString('base64'),
        };
        const confirmHold = vi
            .fn()
            .mockResolvedValueOnce({ receipt: fixedReceipt, confirmedAtMs: FIXED_CONFIRMED_AT_MS })
            .mockResolvedValueOnce({
                receipt: snapshotReceipt,
                confirmedAtMs: FIXED_CONFIRMED_AT_MS,
            });
        const software = getEscrowEnclave() as unknown as Record<string, unknown>;
        software.confirmHold = confirmHold;
        const recordSpy = vi.spyOn(models, 'recordEscrowHoldConfirmation');
        try {
            const request = { holdId: hold._id, resumeToken, code: '12345678' };
            await expect(getClient().escrow.confirmRecovery(request)).resolves.toEqual({
                success: true,
                receipt: fixedReceipt,
            });
            const first = await findEscrowHoldById(hold._id);
            await expect(getClient().escrow.confirmRecovery(request)).resolves.toEqual({
                success: true,
                receipt: snapshotReceipt,
            });
            expect(confirmHold).toHaveBeenCalledTimes(2);
            expect(recordSpy).toHaveBeenCalledTimes(2);
            expect(await recordSpy.mock.results[0]!.value).not.toBeNull();
            // The conditional Mongo update is attempted but matches no row:
            // confirmation, updatedAt and releaseAfter are all unchanged.
            expect(await recordSpy.mock.results[1]!.value).toBeNull();
            expect(await findEscrowHoldById(hold._id)).toEqual(first);
        } finally {
            recordSpy.mockRestore();
            delete software.confirmHold;
        }
    });

    it('a lost response is safe to retry: the hold is confirmed exactly once, with the first confirmation time kept', async () => {
        const { hold, resumeToken } = await createConfirmableHold();
        const software = getEscrowEnclave() as unknown as Record<string, unknown>;
        software.confirmHold = idempotentConfirmHold;
        try {
            const request = { holdId: hold._id, resumeToken, code: '12345678' };
            await expect(getClient().escrow.confirmRecovery(request)).resolves.toEqual({
                success: true,
                receipt: fixedReceipt,
            });
            const first = await findEscrowHoldById(hold._id);
            expect(first?.confirmedAt).toBeInstanceOf(Date);
            const firstConfirmedAt = first!.confirmedAt!.getTime();
            const firstReleaseAfter = first!.releaseAfter.getTime();
            // The client never received the first response and retries with a
            // fresh request (a new guess, exactly as a real enclave allows).
            await expect(
                getClient().escrow.confirmRecovery({ ...request, code: '87654321' })
            ).resolves.toEqual({ success: true, receipt: fixedReceipt });
            expect(idempotentConfirmHold).toHaveBeenCalledTimes(2);
            const second = await findEscrowHoldById(hold._id);
            expect(second?.confirmedAt?.getTime()).toBe(firstConfirmedAt);
            expect(second?.releaseAfter.getTime()).toBe(firstReleaseAfter);
            // A third call, well after confirmation (process-restart-equivalent:
            // no in-memory state from the earlier calls is relied upon), still
            // succeeds rather than getting the hold permanently stuck.
            await expect(getClient().escrow.confirmRecovery(request)).resolves.toEqual({
                success: true,
                receipt: fixedReceipt,
            });
            const third = await findEscrowHoldById(hold._id);
            expect(third?.confirmedAt?.getTime()).toBe(firstConfirmedAt);
        } finally {
            delete software.confirmHold;
        }
    });

    it('a Mongo failure after enclave success surfaces an error, but the retry reconciles instead of double-confirming', async () => {
        const { hold, resumeToken } = await createConfirmableHold();
        const software = getEscrowEnclave() as unknown as Record<string, unknown>;
        software.confirmHold = idempotentConfirmHold;
        const recordSpy = vi
            .spyOn(models, 'recordEscrowHoldConfirmation')
            .mockRejectedValueOnce(new Error('Mongo unavailable'));
        try {
            const request = { holdId: hold._id, resumeToken, code: '12345678' };
            // Enclave confirms (idempotent, so this is never wasted), but the
            // Mongo acknowledgment write fails: the caller must see a failure,
            // not a false success, and Mongo must record nothing yet.
            await expect(getClient().escrow.confirmRecovery(request)).rejects.toThrow();
            expect(idempotentConfirmHold).toHaveBeenCalledTimes(1);
            expect((await findEscrowHoldById(hold._id))?.confirmedAt).toBeUndefined();
            // Retry: the enclave call is idempotent (no resend/guess consumed —
            // covered by the Rust-side test), and this time Mongo succeeds.
            await expect(getClient().escrow.confirmRecovery(request)).resolves.toEqual({
                success: true,
                receipt: fixedReceipt,
            });
            expect(idempotentConfirmHold).toHaveBeenCalledTimes(2);
            expect((await findEscrowHoldById(hold._id))?.confirmedAt).toBeInstanceOf(Date);
        } finally {
            recordSpy.mockRestore();
            delete software.confirmHold;
        }
    });

    // [A2] Previously this computed releaseAfter from `new Date()` at the
    // time of whichever call actually reached Mongo — a retry long after the
    // enclave's real confirmation (lost response, queued retry) pushed the
    // release deadline into the future by roughly the retry delay. It must
    // instead come from the enclave's own confirmed_hi_ms, which the fixture
    // above holds fixed across every call.
    it('[A2] releaseAfter is computed from the enclave confirmation time, not a later retry wall clock', async () => {
        const { hold, resumeToken } = await createConfirmableHold();
        const software = getEscrowEnclave() as unknown as Record<string, unknown>;
        software.confirmHold = idempotentConfirmHold;
        const recordSpy = vi
            .spyOn(models, 'recordEscrowHoldConfirmation')
            .mockRejectedValueOnce(new Error('Mongo unavailable'));
        try {
            const request = { holdId: hold._id, resumeToken, code: '12345678' };
            await expect(getClient().escrow.confirmRecovery(request)).rejects.toThrow();
            // The retry reaches Mongo "now" (days after FIXED_CONFIRMED_AT_MS),
            // mirroring a slow client retry or a requeued Lambda invocation.
            await expect(getClient().escrow.confirmRecovery(request)).resolves.toEqual({
                success: true,
                receipt: fixedReceipt,
            });
            const confirmed = await findEscrowHoldById(hold._id);
            expect(confirmed?.confirmedAt?.getTime()).toBe(FIXED_CONFIRMED_AT_MS);
            expect(confirmed?.releaseAfter.getTime()).toBe(
                FIXED_CONFIRMED_AT_MS +
                    hold.holdRecord.holdDurationMs +
                    models.ESCROW_RELEASE_TIME_MARGIN_MS
            );
            // The bug this guards: a buggy `new Date()`-based computation
            // would land in the future (retry time + holdDuration + margin).
            expect(confirmed!.releaseAfter.getTime()).toBeLessThan(Date.now());
        } finally {
            recordSpy.mockRestore();
            delete software.confirmHold;
        }
    });
});

describe('escrow PIN release', () => {
    const pinProof = 'ab'.repeat(32);
    const wrongProof = 'cd'.repeat(32);
    const pinSalt = Buffer.alloc(16, 7).toString('base64');
    const enrollPin = async () => {
        envelope = await encryptEscrowBlob(
            { recoveryShare: shares.recoveryShare, did, shareVersion: 1, pinVerifier: pinProof },
            enclaveKeys.publicKey,
            keyId
        );
        return owner().escrow.enroll({
            ...auth,
            envelope,
            shareVersion: 1,
            enclaveKeyId: keyId,
            pinSalt,
        });
    };
    const startPin = () =>
        getClient().escrow.startRecovery({
            ...auth,
            clientEphemeralPublicKey: recipient.publicKey,
            releasePolicy: 'pin',
        });
    const completePin = (hold: Parameters<typeof resume>[0], proof = pinProof) =>
        getClient().escrow.completeRecovery({ ...resume(hold), pinProof: proof });

    it('durably revokes a PIN-locked hold before allowing another recovery hold', async () => {
        await enrollPin();
        const started = await startPin();
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            {
                $set: { 'escrowPin.failedAttempts': 9, 'escrowPin.verifiedFailedAttempts': 9 },
            }
        );
        vi.spyOn(getEscrowEnclave(), 'cancelHold').mockRejectedValueOnce(
            new EscrowUnavailableError()
        );
        await expect(completePin(started, wrongProof)).rejects.toMatchObject({
            code: 'TOO_MANY_REQUESTS',
        });
        expect(await findEscrowHoldById(started.holdId)).toMatchObject({
            status: 'cancelled',
            cancelReason: 'pin-locked',
            enclaveCancelPendingAt: expect.any(Date),
            enclaveCancelAttempts: 1,
        });
        await expect(start()).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
        await runEscrowHoldReminders();
        expect((await findEscrowHoldById(started.holdId))?.enclaveCancelConfirmedAt).toBeInstanceOf(
            Date
        );
        await expect(start()).resolves.toMatchObject({ status: 'pending' });
    });

    it.each([
        'success',
        'locked',
        'key mismatch',
        'carry failure',
        'concurrent counter',
        'concurrent lock',
        'concurrent blob',
        'clear',
        'released',
    ])('enrolls after rotation with safe PIN carry: %s', async scenario => {
        await enrollPin();
        if (scenario === 'released') await completePin(await startPin());
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            {
                $set: {
                    'escrowPin.failedAttempts': 3,
                    'escrowPin.verifiedFailedAttempts': 2,
                    ...(scenario === 'locked' ? { 'escrowPin.disabledAt': new Date() } : {}),
                    ...(scenario === 'key mismatch'
                        ? { 'escrowBlob.enclaveKeyId': 'old-key' }
                        : {}),
                },
            }
        );
        await owner().keys.storeAuthShare({
            ...auth,
            primaryDid: did,
            authShare: { encryptedData: shares.authShare, encryptedDek: '', iv: '' },
        });
        const replacement = await encryptEscrowBlob(
            { recoveryShare: shares.recoveryShare, did, shareVersion: 2 },
            enclaveKeys.publicKey,
            keyId
        );
        const enclave = getEscrowEnclave();
        const carry = enclave.carryPinVerifier.bind(enclave);
        const spy = vi.spyOn(enclave, 'carryPinVerifier');
        if (scenario === 'carry failure') spy.mockRejectedValueOnce(new EscrowBlobError());
        if (scenario.startsWith('concurrent'))
            spy.mockImplementationOnce(async input => {
                await getUserKeysCollection().updateOne(
                    { 'authProviders.id': authProvider.id },
                    {
                        $set:
                            scenario === 'concurrent counter'
                                ? { 'escrowPin.failedAttempts': 4 }
                                : scenario === 'concurrent lock'
                                  ? { 'escrowPin.disabledAt': new Date() }
                                  : { 'escrowBlob.envelope.ciphertext': 'changed' },
                    }
                );
                return carry(input);
            });
        await expect(
            owner().escrow.enroll({
                ...auth,
                envelope: replacement,
                shareVersion: 2,
                enclaveKeyId: keyId,
                ...(scenario === 'clear' ? { clearPin: true } : {}),
            })
        ).resolves.toEqual({ success: true, shareVersion: 2 });
        const stored = await record();
        if (scenario === 'success') {
            expect(stored?.escrowPin).toMatchObject({
                salt: pinSalt,
                shareVersion: 2,
                failedAttempts: 3,
                verifiedFailedAttempts: 2,
            });
            expect((await owner().keys.getAuthShare(auth))?.escrowPin?.enabled).toBe(true);
            const hold = await startPin();
            expect(hold.pinSalt).toBe(pinSalt);
            const released = await completePin(hold);
            expect(
                await openEscrowRelease(released.sealedShare, recipient.privateKey)
            ).toMatchObject({ recoveryShare: shares.recoveryShare, shareVersion: 2 });
        } else {
            expect(stored?.escrowPin).toBeUndefined();
            expect(
                await enclave.verifyEscrowBlob({
                    envelope: stored!.escrowBlob!.envelope,
                    expectedDid: did,
                    expectedShareVersion: 2,
                })
            ).toEqual({ ok: true, hasPin: false });
            if (['locked', 'key mismatch', 'clear', 'released'].includes(scenario))
                expect(spy).not.toHaveBeenCalled();
        }
    });

    // P9.2: the enroll route's carry gate accepts the CURRENT keyId OR any of
    // the attested previousKeyIds (deliberate rotation / lost-sealed-key
    // recovery) — "key mismatch" above already proves a truly UNRECOGNISED
    // keyId still drops the PIN; this proves a RECOGNISED previous keyId
    // carries it, preserving the exact host-owned attempt counters, and that
    // the carried PIN still releases with the ORIGINAL proof afterward.
    it('carries the PIN from a still-accepted previous key and preserves its attempt counters', async () => {
        const previousKeyId = 'retired-key';
        const previousKeys = await generateEscrowKeyPair();
        const bothKeys = JSON.stringify({
            [keyId]: enclaveKeys.privateKey,
            [previousKeyId]: previousKeys.privateKey,
        });
        // Enroll while `previousKeyId` is still the ACTIVE key (as it genuinely
        // would have been before a rotation) — the route always requires a
        // freshly-enrolled envelope to match the CURRENT attestation key; only
        // an already-stored blob may later be carried from a previous one.
        process.env.ESCROW_ENCLAVE_SOFTWARE_PRIVATE_KEYS_JSON = bothKeys;
        process.env.ESCROW_ENCLAVE_ACTIVE_KEY_ID = previousKeyId;
        __setEscrowEnclaveForTests(undefined);
        try {
            const oldEnvelope = await encryptEscrowBlob(
                {
                    recoveryShare: shares.recoveryShare,
                    did,
                    shareVersion: 1,
                    pinVerifier: pinProof,
                },
                previousKeys.publicKey,
                previousKeyId
            );
            await owner().escrow.enroll({
                ...auth,
                envelope: oldEnvelope,
                shareVersion: 1,
                enclaveKeyId: previousKeyId,
                pinSalt,
            });
            // Rotate: `keyId` becomes the current key, `previousKeyId` becomes a
            // recognised-but-retired previous key (P9.1).
            process.env.ESCROW_ENCLAVE_ACTIVE_KEY_ID = keyId;
            __setEscrowEnclaveForTests(undefined);
            await getUserKeysCollection().updateOne(
                { 'authProviders.id': authProvider.id },
                { $set: { 'escrowPin.failedAttempts': 3, 'escrowPin.verifiedFailedAttempts': 2 } }
            );
            await owner().keys.storeAuthShare({
                ...auth,
                primaryDid: did,
                authShare: { encryptedData: shares.authShare, encryptedDek: '', iv: '' },
            });
            const replacement = await encryptEscrowBlob(
                { recoveryShare: shares.recoveryShare, did, shareVersion: 2 },
                enclaveKeys.publicKey,
                keyId
            );
            await expect(
                owner().escrow.enroll({
                    ...auth,
                    envelope: replacement,
                    shareVersion: 2,
                    enclaveKeyId: keyId,
                })
            ).resolves.toEqual({ success: true, shareVersion: 2 });
            const stored = await record();
            expect(stored?.escrowPin).toMatchObject({
                shareVersion: 2,
                failedAttempts: 3,
                verifiedFailedAttempts: 2,
            });
            const hold = await startPin();
            expect(hold.pinSalt).toBe(pinSalt);
            const released = await completePin(hold);
            expect(
                await openEscrowRelease(released.sealedShare, recipient.privateKey)
            ).toMatchObject({ recoveryShare: shares.recoveryShare, shareVersion: 2 });
        } finally {
            process.env.ESCROW_ENCLAVE_SOFTWARE_PRIVATE_KEYS_JSON = JSON.stringify({
                [keyId]: enclaveKeys.privateKey,
            });
            process.env.ESCROW_ENCLAVE_ACTIVE_KEY_ID = keyId;
            __setEscrowEnclaveForTests(undefined);
        }
    });

    it('rejects mismatched verifier/salt enrollment and invalid salts', async () => {
        await expect(
            owner().escrow.enroll({
                ...auth,
                envelope,
                shareVersion: 1,
                enclaveKeyId: keyId,
                pinSalt,
            })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        await enrollPin();
        await expect(enroll()).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        for (const salt of ['invalid', Buffer.alloc(15).toString('base64'), '!'.repeat(24)]) {
            await expect(
                owner().escrow.enroll({
                    ...auth,
                    envelope,
                    shareVersion: 1,
                    enclaveKeyId: keyId,
                    pinSalt: salt,
                })
            ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        }
        expect((await record())?.escrowPin).toMatchObject({
            salt: pinSalt,
            failedAttempts: 0,
            shareVersion: 1,
        });
    });

    it('releases immediately with the correct PIN without replenishing the lifetime budget', async () => {
        await enrollPin();
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { 'escrowPin.failedAttempts': 3 } }
        );
        const before = Date.now();
        const hold = await startPin();
        expect(hold.releasePolicy).toBe('pin');
        expect(hold.pinSalt).toBe(pinSalt);
        expect(Date.parse(hold.releaseAfter)).toBeGreaterThanOrEqual(before);
        expect(Date.parse(hold.releaseAfter)).toBeLessThanOrEqual(Date.now());
        expect((await getClient().escrow.getStatus(resume(hold))).hold?.releasePolicy).toBe('pin');
        const result = await completePin(hold);
        const opened = await openEscrowRelease(result.sealedShare, recipient.privateKey);
        expect(opened.holdId).toBe(hold.holdId);
        expect(opened.pinVerifier).toBeUndefined();
        expect((await record())?.escrowPin?.failedAttempts).toBe(4);
        expect((await findEscrowHoldById(hold.holdId))?.status).toBe('completed');
    });

    it('burns a mismatched hold; a new hold with the correct PIN succeeds', async () => {
        await enrollPin();
        const first = await startPin();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await expect(completePin(first, wrongProof)).rejects.toMatchObject({
            code: 'FORBIDDEN',
            message: 'Incorrect PIN. 9 attempts left.',
        });
        expect(warn).toHaveBeenCalledExactlyOnceWith('[LCA escrow] enclave operation failed', {
            reason: 'pin_mismatch',
        });
        expect(await findEscrowHoldById(first.holdId)).toMatchObject({
            status: 'cancelled',
            cancelledBy: 'system',
            cancelReason: 'pin-mismatch',
        });
        await expect(completePin(first)).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect((await record())?.escrowPin?.failedAttempts).toBe(1);
        const second = await startPin();
        expect(second.holdId).not.toBe(first.holdId);
        await completePin(second);
        expect((await record())?.escrowPin?.failedAttempts).toBe(2);
    });

    it('never reports "Incorrect PIN." for a mismatch whose wrong entry was not recorded', async () => {
        // The record changed under the compare (re-enrolled/rotated elsewhere): clients
        // count every "Incorrect PIN." as their own recorded entry (own-typos rule).
        await enrollPin();
        const hold = await startPin();
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(models, 'recordEscrowPinFailure').mockResolvedValueOnce(null);
        await expect(completePin(hold, wrongProof)).rejects.toMatchObject({
            code: 'CONFLICT',
            message: 'Automatic recovery changed; please refresh.',
        });
        expect(await findEscrowHoldById(hold.holdId)).toMatchObject({
            status: 'cancelled',
            cancelReason: 'pin-mismatch',
        });
        expect((await record())?.escrowPin?.verifiedFailedAttempts ?? 0).toBe(0);
    });

    it('locks after ten mismatches and still permits delayed recovery', async () => {
        await enrollPin();
        let lockingHoldId = '';
        for (let attempt = 1; attempt <= 10; attempt++) {
            const hold = await startPin();
            lockingHoldId = hold.holdId;
            await expect(completePin(hold, wrongProof)).rejects.toMatchObject({
                code: attempt === 10 ? 'TOO_MANY_REQUESTS' : 'FORBIDDEN',
                message:
                    attempt === 10
                        ? 'Too many incorrect PIN attempts. You can still recover by waiting.'
                        : `Incorrect PIN. ${10 - attempt} attempts left.`,
            });
            expect(await findEscrowHoldById(hold.holdId)).toMatchObject({
                status: 'cancelled',
                cancelledBy: 'system',
                cancelReason: attempt === 10 ? 'pin-locked' : 'pin-mismatch',
            });
        }
        expect((await record())?.escrowPin).toMatchObject({
            failedAttempts: 10,
            disabledAt: expect.any(Date),
        });
        // notifyEscrowHoldEvent is fired-and-forgotten (`void`) so the lockout's
        // own request can't be blocked/failed by notification delivery; poll
        // until its background Mongo write of the 'pin-locked' record lands.
        await vi.waitFor(async () => {
            expect(await findEscrowHoldById(lockingHoldId)).toMatchObject({
                notifications: expect.arrayContaining([
                    expect.objectContaining({ kind: 'pin-locked' }),
                ]),
            });
        });
        await expect(startPin()).rejects.toMatchObject({ code: 'FORBIDDEN' });
        const fallback = await start();
        expect(fallback.releasePolicy).toBe('hold');
        expect(fallback).not.toHaveProperty('pinSalt');
    });

    it('links a PIN lockout to a concurrent waiting-period hold, and its rotated link actually cancels that hold', async () => {
        await enrollPin();
        // A delayed-recovery hold started alongside the PIN one — the path
        // that's still available once the PIN gets locked.
        const activeHold = await start();
        let capturedToken: string | null = null;
        const originalRotate = models.rotateEscrowCancelToken;
        vi.spyOn(models, 'rotateEscrowCancelToken').mockImplementation(async holdId => {
            const token = await originalRotate(holdId);
            if (holdId === activeHold.holdId) capturedToken = token;
            return token;
        });

        let lockingHoldId = '';
        for (let attempt = 1; attempt <= 10; attempt++) {
            const hold = await startPin();
            lockingHoldId = hold.holdId;
            await expect(completePin(hold, wrongProof)).rejects.toMatchObject({
                code: attempt === 10 ? 'TOO_MANY_REQUESTS' : 'FORBIDDEN',
            });
        }

        await vi.waitFor(async () => {
            expect(capturedToken).toMatch(/^[0-9a-f]{64}$/);
            // The lockout notice is still recorded on the (now dead) PIN hold, not activeHold.
            expect(await findEscrowHoldById(lockingHoldId)).toMatchObject({
                notifications: expect.arrayContaining([
                    expect.objectContaining({ kind: 'pin-locked' }),
                ]),
            });
        });
        expect((await findEscrowHoldById(activeHold.holdId))?.notifications ?? []).not.toEqual(
            expect.arrayContaining([expect.objectContaining({ kind: 'pin-locked' })])
        );

        // The token rotated for the pin-locked email is the one that actually
        // cancels the waiting-period hold via the public cancel-link route.
        expect(
            await getClient().escrow.cancelRecoveryByLink({
                holdId: activeHold.holdId,
                token: capturedToken!,
            })
        ).toEqual({ cancelled: true });
        expect((await findEscrowHoldById(activeHold.holdId))?.status).toBe('cancelled');
    });

    it('uses a distinct IP throttle message without consuming a PIN attempt', async () => {
        await enrollPin();
        const hold = await startPin();
        const redis = cache.redis ?? cache.node;
        await redis.set('escrow:pin-complete:unknown', '20');
        await expect(completePin(hold)).rejects.toMatchObject({
            code: 'TOO_MANY_REQUESTS',
            message: 'Please wait before trying again.',
        });
        expect((await record())?.escrowPin?.failedAttempts).toBe(0);
        expect((await findEscrowHoldById(hold.holdId))?.status).toBe('pending');
    });

    it('refunds the tenth reservation when proof is missing without locking the PIN', async () => {
        await enrollPin();
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { 'escrowPin.failedAttempts': 9 } }
        );
        const hold = await startPin();
        await expect(getClient().escrow.completeRecovery(resume(hold))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect(await findEscrowHoldById(hold.holdId)).toMatchObject({
            status: 'pending',
        });
        expect((await record())?.escrowPin?.disabledAt).toBeUndefined();
        expect((await record())?.escrowPin?.failedAttempts).toBe(9);
    });

    it('throttles without disabling or cancelling when no reservation remains', async () => {
        await enrollPin();
        const hold = await startPin();
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { 'escrowPin.failedAttempts': 10 } }
        );
        const release = vi.spyOn(getEscrowEnclave(), 'releaseEscrow');
        await expect(completePin(hold)).rejects.toMatchObject({
            code: 'TOO_MANY_REQUESTS',
            message: 'Please wait before trying again.',
        });
        expect(release).not.toHaveBeenCalled();
        expect(await findEscrowHoldById(hold.holdId)).toMatchObject({
            status: 'pending',
        });
        expect((await record())?.escrowPin?.disabledAt).toBeUndefined();
    });

    it('lets a correct tenth reservation finish while a competing completion is throttled', async () => {
        await enrollPin();
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { 'escrowPin.failedAttempts': 9, 'escrowPin.verifiedFailedAttempts': 9 } }
        );
        const waiting = await start();
        const hold = await startPin();
        const reserve = models.reserveEscrowPinAttempt;
        const release = vi.spyOn(getEscrowEnclave(), 'releaseEscrow');
        vi.spyOn(models, 'reserveEscrowPinAttempt').mockImplementationOnce(async (...args) => {
            const reserved = await reserve(...args);
            expect(reserved?.escrowPin?.failedAttempts).toBe(10);
            await expect(completePin(hold)).rejects.toMatchObject({
                code: 'TOO_MANY_REQUESTS',
                message: 'Please wait before trying again.',
            });
            expect((await record())?.escrowPin?.disabledAt).toBeUndefined();
            expect((await findEscrowHoldById(hold.holdId))?.status).toBe('pending');
            return reserved;
        });
        await expect(completePin(hold)).resolves.toHaveProperty('sealedShare');
        expect(release).toHaveBeenCalledTimes(1);
        expect((await record())?.escrowPin).toMatchObject({
            failedAttempts: 10,
            verifiedFailedAttempts: 9,
        });
        expect((await record())?.escrowPin?.disabledAt).toBeUndefined();
        expect((await findEscrowHoldById(waiting.holdId))?.status).toBe('pending');
        await expect(completePin(await startPin())).rejects.toMatchObject({
            message: 'Please wait before trying again.',
        });
        expect(release).toHaveBeenCalledTimes(1);
    });

    it('does not lock on the tenth reservation mismatch while an earlier reservation is unresolved', async () => {
        await enrollPin();
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { 'escrowPin.failedAttempts': 8, 'escrowPin.verifiedFailedAttempts': 8 } }
        );
        const hold = await startPin();
        const ciphertext = (await record())!.escrowBlob!.envelope.ciphertext;
        await models.reserveEscrowPinAttempt(authProvider, 1, ciphertext);
        await expect(completePin(hold, wrongProof)).rejects.toMatchObject({
            message: 'Incorrect PIN. 0 attempts left.',
        });
        expect((await record())?.escrowPin?.disabledAt).toBeUndefined();
        await models.refundEscrowPinAttempt(authProvider, 1, ciphertext);
        expect((await record())?.escrowPin?.failedAttempts).toBe(9);
        await expect(completePin(await startPin(), wrongProof)).rejects.toMatchObject({
            message: 'Too many incorrect PIN attempts. You can still recover by waiting.',
        });
        expect((await record())?.escrowPin?.verifiedFailedAttempts).toBe(10);
        expect((await record())?.escrowPin?.disabledAt).toBeInstanceOf(Date);
    });

    it('keeps legacy charged history without treating unresolved attempts as verified failures', async () => {
        await enrollPin();
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { 'escrowPin.failedAttempts': 9 } }
        );
        const hold = await startPin();
        await expect(completePin(hold, wrongProof)).rejects.toMatchObject({
            message: 'Incorrect PIN. 0 attempts left.',
        });
        expect((await record())?.escrowPin).toMatchObject({
            failedAttempts: 10,
            verifiedFailedAttempts: 1,
        });
        expect((await record())?.escrowPin?.disabledAt).toBeUndefined();
        await expect(completePin(await startPin())).rejects.toMatchObject({
            message: 'Please wait before trying again.',
        });
    });

    it('reports the charged budget after successful evaluations followed by a mismatch', async () => {
        await enrollPin();
        for (let attempt = 0; attempt < 9; attempt++) await completePin(await startPin());
        await expect(completePin(await startPin(), wrongProof)).rejects.toMatchObject({
            message: 'Incorrect PIN. 0 attempts left.',
        });
        expect((await record())?.escrowPin?.disabledAt).toBeUndefined();
        expect((await owner().keys.getAuthShare(auth))?.escrowPin?.attemptsRemaining).toBe(0);
        await expect(completePin(await startPin())).rejects.toMatchObject({
            message: 'Please wait before trying again.',
        });
    });

    it('P4.2 cancels the old signed record when superseding a PIN hold', async () => {
        await enrollPin();
        const first = await startPin();
        const stored = await findEscrowHoldById(first.holdId);
        const cancel = vi.spyOn(getEscrowEnclave(), 'cancelHold');
        await startPin();
        expect(cancel).toHaveBeenCalledExactlyOnceWith({
            envelope,
            hold: stored?.holdRecord,
            clientEphemeralPublicKey: recipient.publicKey,
            expectedDid: did,
        });
        expect((await findEscrowHoldById(first.holdId))?.status).toBe('cancelled');
    });
    it('P4.2 lockout cancels pending linked-identity holds in the enclave', async () => {
        await enrollPin();
        const alias = { type: 'firebase' as const, id: randomUUID() };
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            {
                $push: { authProviders: alias },
                $set: { 'escrowPin.failedAttempts': 9, 'escrowPin.verifiedFailedAttempts': 9 },
            }
        );
        try {
            const sibling = await getClient().escrow.startRecovery({
                authToken: makeMockToken(`${alias.id}@example.com`, alias.id),
                providerType: 'firebase',
                releasePolicy: 'pin',
                clientEphemeralPublicKey: recipient.publicKey,
            });
            const siblingDoc = await findEscrowHoldById(sibling.holdId);
            const current = await startPin();
            const cancel = vi
                .spyOn(getEscrowEnclave(), 'cancelHold')
                .mockRejectedValueOnce(new EscrowUnavailableError());
            await expect(completePin(current, wrongProof)).rejects.toMatchObject({
                code: 'TOO_MANY_REQUESTS',
            });
            expect(cancel).toHaveBeenCalledWith({
                envelope,
                hold: siblingDoc?.holdRecord,
                clientEphemeralPublicKey: recipient.publicKey,
                expectedDid: did,
            });
            expect(await findEscrowHoldById(sibling.holdId)).toMatchObject({
                status: 'cancelled',
                cancelReason: 'pin-locked',
            });
        } finally {
            await getEscrowHoldsCollection().deleteMany({ 'authProvider.id': alias.id });
        }
    });
    it('ignores the restart flag for PIN policy and supersedes immediately', async () => {
        await enrollPin();
        const first = await startPin();
        const second = await getClient().escrow.startRecovery({
            ...auth,
            clientEphemeralPublicKey: recipient.publicKey,
            releasePolicy: 'pin',
            restart: true,
        });
        expect(second.holdId).not.toBe(first.holdId);
        expect(second.resumeToken).toBeTruthy();
        expect(second.releaseAfter).toBe(second.requestedAt);
        expect(await findEscrowHoldById(first.holdId)).toMatchObject({
            status: 'cancelled',
            cancelReason: 'superseded',
        });
    });

    it('preserves the waiting hold while superseding only pending PIN requests', async () => {
        await enrollPin();
        const first = await start();
        const second = await startPin();
        const third = await startPin();
        const fourth = await start();
        expect(fourth).toEqual({ ...first, resumeToken: null });
        expect(await findEscrowHoldById(second.holdId)).toMatchObject({
            status: 'cancelled',
            cancelReason: 'superseded',
            cancelledBy: 'system',
        });
        expect(second.resumeToken).toBeTruthy();
        expect(third.resumeToken).toBeTruthy();
        expect(await findEscrowHoldById(first.holdId)).toMatchObject({
            status: 'pending',
            releaseAfter: new Date(first.releaseAfter),
        });
        expect(await findEscrowHoldById(third.holdId)).toMatchObject({ status: 'pending' });
        expect((await getClient().escrow.getStatus(auth)).hold?.holdId).toBe(first.holdId);
        await expect(getClient().escrow.cancelRecovery(auth)).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        expect(await start()).toEqual({ ...fourth, resumeToken: null });
        await owner().escrow.cancelRecovery(auth);
        expect((await findEscrowHoldById(first.holdId))?.status).toBe('cancelled');
        expect((await findEscrowHoldById(third.holdId))?.status).toBe('pending');
    });

    it('starts a waiting hold alongside a stale pending PIN hold', async () => {
        await enrollPin();
        const pin = await startPin();
        const hold = await start();
        expect(hold.releasePolicy).toBe('hold');
        expect(hold.resumeToken).toBeTruthy();
        expect((await findEscrowHoldById(pin.holdId))?.status).toBe('pending');
        expect((await getClient().escrow.getStatus(auth)).hold?.holdId).toBe(hold.holdId);
    });

    it('logs an unexpected non-PIN mismatch once without refunding a PIN attempt', async () => {
        await enroll();
        const hold = await start();
        advanceToRelease(hold);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const refund = vi.spyOn(models, 'refundEscrowPinAttempt');
        vi.spyOn(getEscrowEnclave(), 'releaseEscrow').mockRejectedValueOnce(
            new EscrowPinMismatchError()
        );
        await expect(getClient().escrow.completeRecovery(resume(hold))).rejects.toMatchObject({
            code: 'INTERNAL_SERVER_ERROR',
        });
        expect(warn).toHaveBeenCalledExactlyOnceWith('[LCA escrow] enclave operation failed', {
            reason: 'pin_mismatch',
        });
        expect(refund).not.toHaveBeenCalled();
        expect(await findEscrowHoldById(hold.holdId)).toMatchObject({ status: 'pending' });
    });

    it.each([new EscrowUnavailableError(), new EscrowBlobError()])(
        'refunds non-mismatch enclave failures: %s',
        async error => {
            await enrollPin();
            await getUserKeysCollection().updateOne(
                { 'authProviders.id': authProvider.id },
                { $set: { 'escrowPin.failedAttempts': 9 } }
            );
            const hold = await startPin();
            vi.spyOn(getEscrowEnclave(), 'releaseEscrow').mockRejectedValueOnce(error);
            await expect(completePin(hold)).rejects.toMatchObject({
                code:
                    error instanceof EscrowUnavailableError
                        ? 'PRECONDITION_FAILED'
                        : 'INTERNAL_SERVER_ERROR',
            });
            expect((await record())?.escrowPin).toMatchObject({ failedAttempts: 9 });
            expect((await record())?.escrowPin?.disabledAt).toBeUndefined();
            expect(await findEscrowHoldById(hold.holdId)).toMatchObject({
                ...(error instanceof EscrowBlobError
                    ? { status: 'cancelled', cancelReason: 'release-failed' }
                    : { status: 'pending' }),
            });
        }
    );

    it('refunds a reservation when the hold claim loses a race', async () => {
        await enrollPin();
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { 'escrowPin.failedAttempts': 9 } }
        );
        const hold = await startPin();
        vi.spyOn(models, 'completeEscrowHold').mockImplementationOnce(async id => {
            await models.cancelEscrowHold(id, 'did');
            return null;
        });
        const release = vi.spyOn(getEscrowEnclave(), 'releaseEscrow');
        await expect(completePin(hold)).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(release).not.toHaveBeenCalled();
        expect((await record())?.escrowPin?.failedAttempts).toBe(9);
        expect((await record())?.escrowPin?.disabledAt).toBeUndefined();
    });

    it.each(['claim', 'revalidation', 'cleanup'] as const)(
        'refunds pre-enclave reservations when %s throws',
        async failure => {
            await enrollPin();
            await getUserKeysCollection().updateOne(
                { 'authProviders.id': authProvider.id },
                { $set: { 'escrowPin.failedAttempts': 9, 'escrowPin.verifiedFailedAttempts': 9 } }
            );
            const hold = await startPin();
            const claim = models.completeEscrowHold;
            vi.spyOn(models, 'completeEscrowHold').mockImplementationOnce(async id => {
                if (failure === 'claim') throw new Error('claim unavailable');
                const completed = await claim(id);
                if (failure === 'revalidation') {
                    vi.spyOn(models, 'findUserKeyByAuthProvider').mockRejectedValueOnce(
                        new Error('lookup unavailable')
                    );
                } else {
                    vi.spyOn(models, 'findUserKeyByAuthProvider').mockResolvedValueOnce(null);
                    vi.spyOn(models, 'markClaimedEscrowHoldFailed').mockRejectedValueOnce(
                        new Error('cleanup unavailable')
                    );
                }
                return completed;
            });
            const release = vi.spyOn(getEscrowEnclave(), 'releaseEscrow');
            await expect(completePin(hold)).rejects.toBeDefined();
            expect(release).not.toHaveBeenCalled();
            expect((await record())?.escrowPin).toMatchObject({
                failedAttempts: 9,
                verifiedFailedAttempts: 9,
            });
            expect((await record())?.escrowPin?.disabledAt).toBeUndefined();
        }
    );

    it.each(['disabled', 'cleared', 'version', 'ciphertext'] as const)(
        'returns unavailable rather than lockout for concurrent PIN changes: %s',
        async change => {
            await enrollPin();
            const hold = await startPin();
            const reserve = models.reserveEscrowPinAttempt;
            vi.spyOn(models, 'reserveEscrowPinAttempt').mockImplementationOnce(async (...args) => {
                await getUserKeysCollection().updateOne(
                    { 'authProviders.id': authProvider.id },
                    change === 'cleared'
                        ? { $unset: { escrowPin: '' } }
                        : change === 'disabled'
                          ? { $set: { 'escrowPin.disabledAt': new Date() } }
                          : change === 'version'
                            ? { $set: { shareVersion: 2 } }
                            : { $set: { 'escrowBlob.envelope.ciphertext': 'replacement' } }
                );
                return reserve(...args);
            });
            const disable = vi.spyOn(models, 'disableEscrowPin');
            await expect(completePin(hold)).rejects.toMatchObject({
                code: 'FORBIDDEN',
                message: ESCROW_PIN_UNAVAILABLE_MESSAGE,
            });
            expect(disable).not.toHaveBeenCalled();
            expect((await findEscrowHoldById(hold.holdId))?.status).toBe('pending');
        }
    );

    it('throttles PIN starts by IP without superseding holds or consuming attempts', async () => {
        await enrollPin();
        const hold = await startPin();
        const redis = cache.redis ?? cache.node;
        await redis.set('escrow:pin-start:unknown', '20', 'EX', 60);
        await expect(startPin()).rejects.toMatchObject({
            code: 'TOO_MANY_REQUESTS',
            message: 'Please wait before trying again.',
        });
        expect((await record())?.escrowPin?.failedAttempts).toBe(0);
        expect((await findEscrowHoldById(hold.holdId))?.status).toBe('pending');
        await expect(start()).resolves.toMatchObject({ releasePolicy: 'hold' });
        const otherIp = appRouter.createCaller({
            domain: 'example.com',
            clientIp: '192.0.2.1',
            tenant: { id: 'learncard', emailBranding: {}, resolvedVia: 'default' },
        });
        await redis.del('escrow:pin-start:192.0.2.1');
        await expect(
            otherIp.escrow.startRecovery({
                ...auth,
                clientEphemeralPublicKey: recipient.publicKey,
                releasePolicy: 'pin',
            })
        ).resolves.toMatchObject({ releasePolicy: 'pin' });
    });

    it('keeps the shared mismatch formatter compatible with the client pattern', () => {
        expect(ESCROW_PIN_MISMATCH_PATTERN.exec(escrowPinMismatchMessage(9))?.[1]).toBe('9');
    });

    it('clears PIN metadata when re-enrolled without a PIN or rotated', async () => {
        await enrollPin();
        envelope = await encryptEscrowBlob(
            { recoveryShare: shares.recoveryShare, did, shareVersion: 1 },
            enclaveKeys.publicKey,
            keyId
        );
        await enroll();
        expect((await record())?.escrowPin).toBeUndefined();
        await enrollPin();
        // Rotation retains recovery methods while their auth share is in the
        // five-entry history. Exercise the rotation that actually prunes escrow.
        for (let rotation = 0; rotation < 6; rotation++) {
            await owner().keys.storeAuthShare({
                ...auth,
                primaryDid: did,
                authShare: { encryptedData: shares.authShare, encryptedDek: '', iv: '' },
            });
        }
        expect((await record())?.escrowBlob).toBeUndefined();
        expect((await record())?.escrowPin).toBeUndefined();
    });

    it('reports enabled, disabled, absent and stale PIN metadata without leaking salt when disabled', async () => {
        expect((await owner().keys.getAuthShare(auth))?.escrowPin).toEqual({
            state: 'none',
            enabled: false,
            attemptsRemaining: 0,
        });
        await enrollPin();
        expect((await owner().keys.getAuthShare(auth))?.escrowPin).toEqual({
            state: 'enabled',
            enabled: true,
            attemptsRemaining: 10,
            salt: pinSalt,
            wrongAttempts: 0,
        });
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { 'escrowPin.failedAttempts': 10, 'escrowPin.disabledAt': new Date() } }
        );
        // Legacy charged history without the verified counter: no wrong-entry count.
        expect((await owner().keys.getAuthShare(auth))?.escrowPin).toEqual({
            state: 'locked',
            enabled: false,
            attemptsRemaining: 0,
        });
        await enrollPin();
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { 'escrowPin.shareVersion': 2 } }
        );
        expect((await owner().keys.getAuthShare(auth))?.escrowPin).toEqual({
            state: 'stale',
            enabled: false,
            attemptsRemaining: 10,
            wrongAttempts: 0,
        });
        await expect(startPin()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('atomically admits at most ten of fifteen concurrent wrong-PIN completions', async () => {
        await enrollPin();
        // Distinct linked identities allow 15 fresh pending holds while preserving the
        // unique pending-per-identity index. All aliases share ONE UserKey/counter.
        const aliases = Array.from({ length: 14 }, () => ({
            type: 'firebase' as const,
            id: randomUUID(),
        }));
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $push: { authProviders: { $each: aliases } } }
        );
        try {
            const holds = await Promise.all(
                [authProvider, ...aliases].map(provider =>
                    getClient().escrow.startRecovery({
                        authToken: makeMockToken(`${provider.id}@example.com`, provider.id),
                        providerType: 'firebase',
                        releasePolicy: 'pin',
                        clientEphemeralPublicKey: recipient.publicKey,
                    })
                )
            );
            const release = vi
                .spyOn(getEscrowEnclave(), 'releaseEscrow')
                .mockRejectedValue(new EscrowPinMismatchError());
            const results = await Promise.allSettled(
                holds.map(hold => completePin(hold, wrongProof))
            );
            expect(results.every(result => result.status === 'rejected')).toBe(true);
            // Lockout may cancel other pending holds before their CAS; never more
            // than ten reservations can reach the enclave across linked identities.
            expect(release.mock.calls.length).toBeGreaterThan(0);
            expect(release.mock.calls.length).toBeLessThanOrEqual(10);
            expect((await record())?.escrowPin).toMatchObject({
                failedAttempts: 10,
                disabledAt: expect.any(Date),
            });
        } finally {
            await getEscrowHoldsCollection().deleteMany({
                'authProvider.id': { $in: aliases.map(alias => alias.id) },
            });
        }
    });

    it('returns PIN status with recovery-session verification', async () => {
        await enrollPin();
        const email = `${authProvider.id}@example.com`;
        await storeRecoveryOtp(email, {
            authProvider,
            codeHash: createHmac('sha256', environment.SEED).update('123456').digest('hex'),
        });
        const result = await getClient().keys.verifyRecoverySession({ email, code: '123456' });
        expect(result.escrowPin).toEqual({
            state: 'enabled',
            enabled: true,
            attemptsRemaining: 10,
            salt: pinSalt,
            wrongAttempts: 0,
        });
        // Required for a no-provider Nitro escrow start/restart to bind to this account.
        expect(result.primaryDid).toBe(did);
    });

    it('does not reserve on invalid tokens, and permits retrying missing-proof refusals', async () => {
        await enrollPin();
        const hold = await startPin();
        await expect(
            getClient().escrow.completeRecovery({
                holdId: hold.holdId,
                resumeToken: 'wrong',
                pinProof,
            })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect((await record())?.escrowPin?.failedAttempts).toBe(0);
        await expect(getClient().escrow.completeRecovery(resume(hold))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect((await record())?.escrowPin?.failedAttempts).toBe(0);
        expect(await findEscrowHoldById(hold.holdId)).toMatchObject({
            status: 'pending',
        });
    });

    it('limits PIN completions by IP before reserving or releasing and redacts PIN secrets', async () => {
        await enrollPin();
        const hold = await startPin();
        const redis = cache.redis ?? cache.node;
        await redis.set('escrow:pin-complete:unknown', '20', 'EX', 60);
        const release = vi.spyOn(getEscrowEnclave(), 'releaseEscrow');
        await expect(completePin(hold)).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
        expect(release).not.toHaveBeenCalled();
        expect((await record())?.escrowPin?.failedAttempts).toBe(0);
        expect(redactSecretFields({ pinProof, nested: { pinVerifier: pinProof } })).toEqual({
            pinProof: '[Redacted]',
            nested: { pinVerifier: '[Redacted]' },
        });
    });
});

describe('P7.1 ESCROW_RELEASE_KILL_SWITCH', () => {
    afterEach(() => {
        delete process.env.ESCROW_RELEASE_KILL_SWITCH;
    });

    it('refuses startRecovery with a friendly message and creates no hold', async () => {
        await enroll();
        process.env.ESCROW_RELEASE_KILL_SWITCH = 'true';
        await expect(start()).rejects.toMatchObject({
            code: 'PRECONDITION_FAILED',
            message: 'Automatic recovery is temporarily unavailable. Please try again later.',
        });
        expect(
            await getEscrowHoldsCollection().countDocuments({ 'authProvider.id': authProvider.id })
        ).toBe(0);
    });

    it('refuses completeRecovery on an existing pending hold, which stays pending', async () => {
        setDuration(1);
        await enroll();
        const started = await start();
        advanceToRelease(started);
        process.env.ESCROW_RELEASE_KILL_SWITCH = 'true';
        await expect(getClient().escrow.completeRecovery(resume(started))).rejects.toMatchObject({
            code: 'PRECONDITION_FAILED',
            message: 'Automatic recovery is temporarily unavailable. Please try again later.',
        });
        expect(await findEscrowHoldById(started.holdId)).toMatchObject({ status: 'pending' });
    });

    it('still allows cancelRecoveryByLink while the kill switch is on', async () => {
        await enroll();
        const started = await start();
        const stored = await findEscrowHoldById(started.holdId);
        const token = generateEscrowCancelToken();
        await getEscrowHoldsCollection().updateOne(
            { _id: started.holdId },
            { $set: { cancelTokenHash: hashEscrowCancelToken(token) } }
        );
        process.env.ESCROW_RELEASE_KILL_SWITCH = 'true';
        await expect(
            getClient().escrow.cancelRecoveryByLink({ holdId: started.holdId, token })
        ).resolves.toEqual({ cancelled: true });
        expect(await findEscrowHoldById(stored!._id)).toMatchObject({ status: 'cancelled' });
    });
});

describe('P6.1 escrow enclave-mode staleness', () => {
    const staleMessage = 'Automatic recovery needs to be set up again on a signed-in device.';

    // Delegates every real crypto operation to the currently-active (real)
    // enclave, only relabeling the attestation fields under test — lets these
    // tests exercise the mode/keyId comparison without a real remote backend.
    const withAttestationOverrides = (
        base: EscrowEnclave,
        overrides: Partial<EnclaveAttestation>
    ): EscrowEnclave => ({
        getAttestation: async nonce => ({ ...(await base.getAttestation(nonce)), ...overrides }),
        verifyEscrowBlob: input => base.verifyEscrowBlob(input),
        releaseEscrow: input => base.releaseEscrow(input),
        createHold: input => base.createHold(input),
        cancelHold: input => base.cancelHold(input),
        carryPinVerifier: input => base.carryPinVerifier(input),
        rewrapEscrowBlob: input => base.rewrapEscrowBlob(input),
    });

    afterEach(() => {
        delete process.env.ESCROW_ENCLAVE_REMOTE_URL;
        delete process.env.ESCROW_ENCLAVE_REMOTE_TOKEN;
        process.env.ESCROW_ENCLAVE_MODE = 'software';
        __setEscrowEnclaveForTests(undefined);
    });

    it('startRecovery refuses a software blob once the server is in remote (nitro) mode, and status reports it', async () => {
        await enroll();
        const base = getEscrowEnclave();
        process.env.ESCROW_ENCLAVE_MODE = 'remote';
        process.env.ESCROW_ENCLAVE_REMOTE_URL = 'http://localhost:5999';
        process.env.ESCROW_ENCLAVE_REMOTE_TOKEN = 'r'.repeat(32);
        __setEscrowEnclaveForTests(withAttestationOverrides(base, { mode: 'nitro' }));
        await expect(start()).rejects.toMatchObject({ code: 'FORBIDDEN', message: staleMessage });
        expect(
            await getEscrowHoldsCollection().countDocuments({ 'authProvider.id': authProvider.id })
        ).toBe(0);
        expect((await owner().keys.getAuthShare(auth))?.escrowStale).toBe('mode-mismatch');
    });

    it('completeRecovery refuses a software blob once the server is in remote (nitro) mode', async () => {
        setDuration(1);
        await enroll();
        const started = await start();
        advanceToRelease(started);
        const base = getEscrowEnclave();
        process.env.ESCROW_ENCLAVE_MODE = 'remote';
        process.env.ESCROW_ENCLAVE_REMOTE_URL = 'http://localhost:5999';
        process.env.ESCROW_ENCLAVE_REMOTE_TOKEN = 'r'.repeat(32);
        __setEscrowEnclaveForTests(withAttestationOverrides(base, { mode: 'nitro' }));
        await expect(getClient().escrow.completeRecovery(resume(started))).rejects.toMatchObject({
            code: 'FORBIDDEN',
            message: staleMessage,
        });
        expect(await findEscrowHoldById(started.holdId)).toMatchObject({ status: 'pending' });
    });

    it('refuses recovery for a nitro blob if the server rolls back to software mode', async () => {
        await enroll();
        // Seed the cached mode directly: unsigned remote enrollment is now refused.
        await getUserKeysCollection().updateOne(
            { 'authProviders.id': authProvider.id },
            { $set: { 'escrowBlob.enclaveMode': 'nitro' } }
        );
        await expect(start()).rejects.toMatchObject({ code: 'FORBIDDEN', message: staleMessage });
        expect((await owner().keys.getAuthShare(auth))?.escrowStale).toBe('mode-mismatch');
    });

    it('reports key-rotated and refuses recovery when the enclave key id changes within the same mode', async () => {
        setDuration(1);
        await enroll();
        const started = await start();
        advanceToRelease(started);
        const base = getEscrowEnclave();
        __setEscrowEnclaveForTests(
            withAttestationOverrides(base, { keyId: 'rotated-software-key' })
        );
        // First check after the swap is the only one that should ever reach the
        // enclave — startRecovery's fetch warms the cache; completeRecovery and
        // getAuthShare below must reuse it (see the getAttestation call-count
        // assertion at the end).
        const spy = vi.spyOn(getEscrowEnclave(), 'getAttestation');
        await expect(
            getClient().escrow.startRecovery({
                ...auth,
                clientEphemeralPublicKey: recipient.publicKey,
            })
        ).rejects.toMatchObject({ code: 'FORBIDDEN', message: staleMessage });
        await expect(getClient().escrow.completeRecovery(resume(started))).rejects.toMatchObject({
            code: 'FORBIDDEN',
            message: staleMessage,
        });
        expect((await owner().keys.getAuthShare(auth))?.escrowStale).toBe('key-rotated');
        expect(spy).toHaveBeenCalledTimes(1);
    });

    // P9.2: unlike a fully unknown/retired key (above), a blob sealed under a
    // keyId the attestation still lists in `previousKeyIds` stays STALE
    // (prompts re-enrollment) but remains USABLE — completeRecovery must not
    // refuse it, since the enclave itself can still decrypt/release it (P9.1).
    it('reports key-rotated but still permits releasing a blob sealed under a recognised previous key', async () => {
        setDuration(1);
        await enroll();
        const started = await start();
        advanceToRelease(started);
        const base = getEscrowEnclave();
        __setEscrowEnclaveForTests(
            withAttestationOverrides(base, {
                keyId: 'rotated-software-key',
                previousKeyIds: [keyId],
            })
        );
        expect((await owner().keys.getAuthShare(auth))?.escrowStale).toBe('key-rotated');
        const released = await getClient().escrow.completeRecovery(resume(started));
        expect(await openEscrowRelease(released.sealedShare, recipient.privateKey)).toMatchObject({
            recoveryShare: shares.recoveryShare,
        });
    });

    it('reports no staleness and completes recovery normally for a blob matching the active enclave', async () => {
        setDuration(1);
        await enroll();
        expect((await owner().keys.getAuthShare(auth))?.escrowStale).toBeUndefined();
        const started = await start();
        advanceToRelease(started);
        await expect(getClient().escrow.completeRecovery(resume(started))).resolves.toBeDefined();
    });

    describe('attestation cache (P6.1 fix round 1 — login must never wait on the enclave)', () => {
        const hangingEnclave: EscrowEnclave = {
            getAttestation: () => new Promise(() => {}),
            carryPinVerifier: () => {
                throw new Error('not used in this test');
            },
            rewrapEscrowBlob: () => {
                throw new Error('not used in this test');
            },
            verifyEscrowBlob: () => {
                throw new Error('not used in this test');
            },
            releaseEscrow: () => {
                throw new Error('not used in this test');
            },
            createHold: () => {
                throw new Error('not used in this test');
            },
            cancelHold: () => {
                throw new Error('not used in this test');
            },
        };

        it('mode-mismatch never touches the enclave, even with a permanently-hanging attestation call', async () => {
            __setEscrowEnclaveForTests(hangingEnclave); // clears the cache too
            const startedAt = Date.now();
            const reason = await getEscrowBlobStaleReason({
                enclaveMode: 'nitro',
                enclaveKeyId: 'whatever',
            });
            expect(Date.now() - startedAt).toBeLessThan(100);
            expect(reason).toBe('mode-mismatch');
        });

        it('returns within the status budget instead of waiting on a hanging enclave when the mode matches', async () => {
            __setEscrowEnclaveForTests(hangingEnclave); // clears the cache too
            const startedAt = Date.now();
            const reason = await getEscrowBlobStaleReason({
                enclaveMode: 'software',
                enclaveKeyId: 'whatever',
            });
            // Comfortably under ESCROW_ENCLAVE_REMOTE_TIMEOUT_MS's 15s default —
            // proves the status path never awaits the hanging call directly.
            expect(Date.now() - startedAt).toBeLessThan(1000);
            expect(reason).toBeUndefined();
        });

        it('detects key-rotated purely from a warm cache, with no second attestation fetch', async () => {
            await enroll();
            const base = getEscrowEnclave();
            __setEscrowEnclaveForTests(withAttestationOverrides(base, { keyId: 'rotated' })); // clears the cache too
            const blob = { enclaveMode: 'software' as const, enclaveKeyId: keyId };
            // Cold cache: fetches once and warms it with the rotated identity.
            expect(await getEscrowBlobStaleReason(blob)).toBe('key-rotated');
            const spy = vi.spyOn(getEscrowEnclave(), 'getAttestation');
            // Warm cache: must answer from memory, no second fetch.
            expect(await getEscrowBlobStaleReason(blob)).toBe('key-rotated');
            expect(spy).not.toHaveBeenCalled();
        });

        it('single-flights concurrent cold-cache status checks into exactly one attestation fetch', async () => {
            await enroll();
            __resetEscrowAttestationCacheForTests();
            const spy = vi.spyOn(getEscrowEnclave(), 'getAttestation');
            const blob = { enclaveMode: 'software' as const, enclaveKeyId: keyId };
            const results = await Promise.all(
                Array.from({ length: 5 }, () => getEscrowBlobStaleReason(blob))
            );
            expect(spy).toHaveBeenCalledTimes(1);
            expect(results.every(reason => reason === undefined)).toBe(true);
        });

        it('enforcement still refuses when the enclave is unreachable against a cold cache (never treats failure as fresh)', async () => {
            await enroll();
            __setEscrowEnclaveForTests({
                carryPinVerifier: () => {
                    throw new Error('not used in this test');
                },
                rewrapEscrowBlob: () => {
                    throw new Error('not used in this test');
                },
                getAttestation: async () => {
                    throw new EscrowUnavailableError();
                },
                verifyEscrowBlob: () => {
                    throw new Error('not used in this test');
                },
                releaseEscrow: () => {
                    throw new Error('not used in this test');
                },
                createHold: () => {
                    throw new Error('not used in this test');
                },
                cancelHold: () => {
                    throw new Error('not used in this test');
                },
            }); // clears the cache too
            await expect(start()).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
            expect(
                await getEscrowHoldsCollection().countDocuments({
                    'authProvider.id': authProvider.id,
                })
            ).toBe(0);
        });
    });
});
