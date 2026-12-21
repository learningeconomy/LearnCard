import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { LCNNotificationTypeEnumValidator } from '@learncard/types';
import type { VC } from '@learncard/types';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';

// `learn-card-base` cannot load under jsdom in this app's vitest config (it pulls
// the web3auth/ethereum stack), so every hook/helper it exports is stubbed —
// matching the established pattern in `useFeedbackBusyState.test.tsx`.
const mocks = vi.hoisted(() => ({
    wallet: {
        id: { did: () => 'did:user' },
        read: { get: vi.fn() },
        index: { LearnCloud: { get: vi.fn() } },
        invoke: {
            verifyCredential: vi.fn(),
            transcriptsMarkReceived: vi.fn().mockResolvedValue(undefined),
            getReceivedCredentials: vi.fn().mockResolvedValue([]),
            // Must never be needed: the sender is matched by profileId, not looked up.
            getProfile: vi.fn(),
        },
    },
    initWallet: vi.fn(),
    addVCtoWallet: vi.fn().mockResolvedValue(true),
    /** Real useWallet returns new function identities on every render. */
    unstableWalletFns: false,
    claimIncomingCredential: vi.fn().mockResolvedValue({ added: true, accepted: true }),
    completeCredentialNotification: vi.fn().mockResolvedValue(true),
    incomingCredentials: {
        data: undefined as Array<{ uri: string; from: string; sent?: string }> | undefined,
        refetch: vi.fn(),
    },
    track: vi.fn(),
    invalidateQueries: vi.fn(),
    appStateHandler: undefined as ((state: { isActive: boolean }) => void) | undefined,
    pushHandler: undefined as ((payload: unknown) => void) | undefined,
}));

// Like react-query's refetch: resolves with the query result (here, the current list).
beforeEach(() => {
    mocks.incomingCredentials.refetch.mockImplementation(async () => ({
        data: mocks.incomingCredentials.data,
        isError: false,
    }));
});

/**
 * In-memory Storage: Node 25 ships an experimental global `localStorage` that
 * shadows jsdom's and lacks `clear()`, so the hook's persistence is exercised
 * against this deterministic stand-in instead.
 */
const createMemoryStorage = (): Storage => {
    const store = new Map<string, string>();
    return {
        get length() {
            return store.size;
        },
        clear: () => store.clear(),
        getItem: (key: string) => store.get(key) ?? null,
        key: (index: number) => [...store.keys()][index] ?? null,
        removeItem: (key: string) => void store.delete(key),
        setItem: (key: string, value: string) => void store.set(key, String(value)),
    };
};
vi.stubGlobal('localStorage', createMemoryStorage());

// `mocks.wallet` is a minimal, mutable mock surface; this typed view is what gets
// passed into production call sites that expect a real `BespokeLearnCard`.
const wallet = mocks.wallet as unknown as BespokeLearnCard;

vi.mock('learn-card-base', () => ({
    useWallet: () =>
        mocks.unstableWalletFns
            ? {
                  initWallet: (...args: unknown[]) => mocks.initWallet(...args),
                  addVCtoWallet: (...args: unknown[]) => mocks.addVCtoWallet(...args),
              }
            : { initWallet: mocks.initWallet, addVCtoWallet: mocks.addVCtoWallet },
    useGetIncomingCredentials: () => mocks.incomingCredentials,
    claimIncomingCredential: mocks.claimIncomingCredential,
    parseForegroundPushNotification: (payload: { type?: string }) => payload ?? null,
    getLogger: () => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    }),
}));

vi.mock('./completeCredentialNotification', () => ({
    completeCredentialNotification: mocks.completeCredentialNotification,
}));

vi.mock('@analytics', async () => ({
    useAnalytics: () => ({ track: mocks.track }),
    AnalyticsEvents: (
        await vi.importActual<typeof import('../analytics/events')>('../analytics/events')
    ).AnalyticsEvents,
}));

// Like the real QueryClient, the same instance on every render.
const queryClient = { invalidateQueries: mocks.invalidateQueries };
vi.mock('@tanstack/react-query', () => ({
    useQueryClient: () => queryClient,
}));

vi.mock('@capacitor/app', () => ({
    App: {
        addListener: vi.fn((_event: string, handler: (state: { isActive: boolean }) => void) => {
            mocks.appStateHandler = handler;
            return Promise.resolve({ remove: vi.fn() });
        }),
    },
}));

vi.mock('@capacitor/push-notifications', () => ({
    PushNotifications: {
        addListener: vi.fn((_event: string, handler: (payload: unknown) => void) => {
            mocks.pushHandler = handler;
            return Promise.resolve({ remove: vi.fn() });
        }),
    },
}));

import {
    assessTranscriptCandidate,
    evaluateTranscriptCandidate,
    getEchoedRequestIds,
    isMatchingTranscript,
    noteUnconfirmedTranscript,
    resetTranscriptArrivalSessionState,
    useTranscriptArrival,
} from './useTranscriptArrival';
import type {
    EvaluateTranscriptCandidateParams,
    UseTranscriptArrivalParams,
} from './useTranscriptArrival';
import { claimTranscriptOnce } from './transcriptClaim';
import {
    TRANSCRIPT_EVENT_SCHEMA,
    getTranscriptRequestRef,
    getUnconfirmedReason,
} from './transcriptTelemetry';
import { expectPayloadMatchesSchema } from './transcriptTelemetry.testUtils';
import { readTranscriptReceipt } from './transcriptReceipt';

/** The partner's own signing DID, as documented for TRANSCRIPT_ISSUERS[*].did. */
const ISSUER_DID = 'did:web:records.example.org';
const USER_DID = 'did:user';
const REQUESTED_AT = '2024-01-01T00:00:00.000Z';
/** The network's own delivery time (`sent`), after the request. */
const SENT_AFTER_REQUEST = '2024-01-01T00:00:05.000Z';
/** Brain-service sets `from` to the sender's profileId, never a DID. */
const ISSUER_PROFILE_ID = 'state-records-issuer';
/**
 * What the network really reports as a profile's DID (getOtherProfile and notification
 * `from.did` both rewrite it): never equal to the partner's signing DID.
 */
const NETWORK_DID_FOR_ISSUER = `did:web:network.learncard.com:users:${ISSUER_PROFILE_ID}`;
const VALID_VC = {
    type: ['VerifiableCredential', 'ClrCredential'],
    issuer: { id: ISSUER_DID, name: 'Example State' },
    credentialSubject: { id: USER_DID },
    validFrom: '2024-01-02T00:00:00.000Z',
    proof: { type: 'DataIntegrityProof', verificationMethod: `${ISSUER_DID}#key-1` },
} as unknown as VC;

const match = (overrides: Partial<EvaluateTranscriptCandidateParams>): Promise<boolean> =>
    isMatchingTranscript({
        vc: VALID_VC,
        senderProfileId: ISSUER_PROFILE_ID,
        expectedSenderProfileId: ISSUER_PROFILE_ID,
        expectedIssuerDid: ISSUER_DID,
        userDid: USER_DID,
        requestedAt: REQUESTED_AT,
        sentAt: SENT_AFTER_REQUEST,
        wallet,
        ...overrides,
    });

describe('isMatchingTranscript', () => {
    beforeEach(() => {
        mocks.wallet.invoke.verifyCredential.mockReset();
        mocks.wallet.invoke.verifyCredential.mockResolvedValue({ warnings: [], errors: [] });
    });

    it('matches a credential satisfying every rule', async () => {
        await expect(match({ vc: VALID_VC })).resolves.toBe(true);
    });

    it('never authenticates the sender by the network-rewritten profile DID', async () => {
        // The network reports did:web:<network>:users:<profileId> for every profile, so a
        // DID passed where a profile ID belongs never matches.
        await expect(match({ senderProfileId: NETWORK_DID_FOR_ISSUER })).resolves.toBe(false);
        await expect(match({ senderProfileId: ISSUER_DID })).resolves.toBe(false);
        await expect(match({ expectedSenderProfileId: '', senderProfileId: '' })).resolves.toBe(
            false
        );
    });

    it('rejects a credential from the wrong sender', async () => {
        await expect(match({ vc: VALID_VC, senderProfileId: 'other-profile' })).resolves.toBe(
            false
        );
    });

    it('rejects a credential whose own issuer is not the expected issuer', async () => {
        const vc = { ...VALID_VC, issuer: 'did:web:other.example.com' } as unknown as VC;
        await expect(match({ vc })).resolves.toBe(false);
    });

    it('matches when the issuer is a plain string equal to the expected issuer', async () => {
        const vc = { ...VALID_VC, issuer: ISSUER_DID } as unknown as VC;
        await expect(match({ vc })).resolves.toBe(true);
    });

    it('never accepts on the credential issuer alone when the sender does not match', async () => {
        await expect(match({ vc: VALID_VC, senderProfileId: undefined })).resolves.toBe(false);
    });

    it('requires an echoed request ID to equal the active request', async () => {
        const echoed = {
            ...VALID_VC,
            credentialSubject: { id: USER_DID, requestId: 'req-1' },
        } as unknown as VC;
        await expect(match({ vc: echoed, expectedRequestId: 'req-1' })).resolves.toBe(true);
        await expect(match({ vc: echoed, expectedRequestId: 'req-2' })).resolves.toBe(false);
    });

    it('reads an echoed request ID from evidence too, and ignores its absence', async () => {
        const viaEvidence = {
            ...VALID_VC,
            evidence: [{ id: 'urn:x', request_id: 'req-9' }],
        } as unknown as VC;
        expect(getEchoedRequestIds(viaEvidence)).toEqual(['req-9']);
        await expect(match({ vc: viaEvidence, expectedRequestId: 'req-1' })).resolves.toBe(false);
        expect(getEchoedRequestIds(VALID_VC)).toEqual([]);

        // The documented partner contract: evidence id `urn:uuid:<request_id>`.
        const viaUrn = {
            ...VALID_VC,
            evidence: [{ id: 'urn:uuid:req-1', type: ['Evidence'] }],
        } as unknown as VC;
        expect(getEchoedRequestIds(viaUrn)).toEqual(['req-1']);
        await expect(match({ vc: viaUrn, expectedRequestId: 'req-1' })).resolves.toBe(true);
        await expect(match({ vc: viaUrn, expectedRequestId: 'req-2' })).resolves.toBe(false);
        await expect(match({ vc: VALID_VC, expectedRequestId: 'req-1' })).resolves.toBe(true);
    });

    it('rejects a credential missing the ClrCredential type', async () => {
        const vc = { ...VALID_VC, type: ['VerifiableCredential'] };
        await expect(match({ vc })).resolves.toBe(false);
    });

    it('rejects a credential for the wrong subject', async () => {
        const vc = { ...VALID_VC, credentialSubject: { id: 'did:someone-else' } };
        await expect(match({ vc })).resolves.toBe(false);
    });

    it('rejects a credential the network delivered before the request', async () => {
        await expect(match({ sentAt: '2023-12-31T00:00:00.000Z' })).resolves.toBe(false);
    });

    it('rejects a credential with no (or an unreadable) delivery time', async () => {
        await expect(match({ sentAt: undefined })).resolves.toBe(false);
        await expect(match({ sentAt: 'not a date' })).resolves.toBe(false);
    });

    it('tolerates server clock skew on the delivery time', async () => {
        const sentAt = '2024-01-01T10:00:00.000Z';
        await expect(match({ sentAt, requestedAt: '2024-01-01T10:00:00.350Z' })).resolves.toBe(
            true
        );
        await expect(match({ sentAt, requestedAt: '2024-01-01T10:05:00.000Z' })).resolves.toBe(
            true
        );
        await expect(match({ sentAt, requestedAt: '2024-01-01T10:05:01.000Z' })).resolves.toBe(
            false
        );
    });

    it("ignores the credential's own dates: a backdated or previously signed CLR matches", async () => {
        // validFrom is when the payload became valid (months ago) and the issuer re-sent a
        // CLR it signed earlier; only the network delivery time ties it to this request.
        const vc = {
            ...VALID_VC,
            validFrom: '2023-05-29T00:00:00Z',
            proof: {
                type: 'Ed25519Signature2020',
                created: '2023-06-01T00:00:00Z',
                proofPurpose: 'assertionMethod',
                verificationMethod: `${ISSUER_DID}#key-1`,
                proofValue: 'z123',
            },
        } as unknown as VC;
        await expect(match({ vc })).resolves.toBe(true);

        const { validFrom: _validFrom, ...undated } = VALID_VC as unknown as Record<
            string,
            unknown
        >;
        await expect(match({ vc: undated as unknown as VC })).resolves.toBe(true);
    });

    describe('when the credential is not valid yet', () => {
        const NOW = new Date('2024-01-02T00:00:00.000Z');
        const evaluate = (vc: VC) =>
            evaluateTranscriptCandidate({
                vc,
                senderProfileId: ISSUER_PROFILE_ID,
                expectedSenderProfileId: ISSUER_PROFILE_ID,
                expectedIssuerDid: ISSUER_DID,
                userDid: USER_DID,
                requestedAt: REQUESTED_AT,
                sentAt: SENT_AFTER_REQUEST,
                wallet,
            });

        beforeEach(() => {
            vi.useFakeTimers();
            vi.setSystemTime(NOW);
            mocks.wallet.invoke.verifyCredential.mockResolvedValue({
                warnings: [],
                errors: ['expiration error: Credential is not valid yet'],
            });
        });
        afterEach(() => {
            vi.useRealTimers();
        });

        it('matches a credential that becomes valid in a few seconds', async () => {
            const vc = { ...VALID_VC, validFrom: '2024-01-02T00:00:03.000Z' } as unknown as VC;
            await expect(evaluate(vc)).resolves.toBe('match');
        });

        it('matches a credential whose start date is months away', async () => {
            const vc = { ...VALID_VC, validFrom: '2024-07-01T00:00:00.000Z' } as unknown as VC;
            await expect(evaluate(vc)).resolves.toBe('match');
        });

        it('still refuses a not-yet-valid credential that fails another check', async () => {
            const vc = {
                ...VALID_VC,
                validFrom: '2024-07-01T00:00:00.000Z',
                credentialSubject: { id: 'did:key:someone-else' },
            } as unknown as VC;
            await expect(evaluate(vc)).resolves.toBe('invalid');
        });

        it('refuses when "not valid yet" comes with a definitive verification problem', async () => {
            mocks.wallet.invoke.verifyCredential.mockResolvedValue({
                warnings: [],
                errors: ['expiration error: Credential is not valid yet', 'invalid signature'],
            });
            const vc = { ...VALID_VC, validFrom: '2024-01-02T00:00:03.000Z' } as unknown as VC;
            await expect(evaluate(vc)).resolves.toBe('invalid');
        });

        it('retries when "not valid yet" comes with an inconclusive problem', async () => {
            mocks.wallet.invoke.verifyCredential.mockResolvedValue({
                warnings: [],
                errors: ['expiration error: Credential is not valid yet', 'Unable to resolve DID'],
            });
            const vc = { ...VALID_VC, validFrom: '2024-01-02T00:00:03.000Z' } as unknown as VC;
            await expect(evaluate(vc)).resolves.toBe('retry');
        });
    });

    it('does not match a credential that fails verification (errors)', async () => {
        mocks.wallet.invoke.verifyCredential.mockResolvedValue({
            warnings: [],
            errors: ['bad proof'],
        });
        await expect(match({ vc: VALID_VC })).resolves.toBe(false);
    });

    it('does not match a credential that fails verification (warnings)', async () => {
        mocks.wallet.invoke.verifyCredential.mockResolvedValue({
            warnings: ['revoked'],
            errors: [],
        });
        await expect(match({ vc: VALID_VC })).resolves.toBe(false);
    });

    it('does not match a credential when verification throws', async () => {
        mocks.wallet.invoke.verifyCredential.mockRejectedValue(new Error('network error'));
        await expect(match({ vc: VALID_VC })).resolves.toBe(false);
    });
});

describe('evaluateTranscriptCandidate tiers', () => {
    const evaluate = (overrides: Partial<EvaluateTranscriptCandidateParams> = {}) =>
        evaluateTranscriptCandidate({
            vc: VALID_VC,
            senderProfileId: ISSUER_PROFILE_ID,
            expectedSenderProfileId: ISSUER_PROFILE_ID,
            expectedIssuerDid: ISSUER_DID,
            userDid: USER_DID,
            requestedAt: REQUESTED_AT,
            sentAt: SENT_AFTER_REQUEST,
            expectedRequestId: 'req-1',
            wallet,
            ...overrides,
        });
    const verifiesWith = (result: { errors?: string[]; warnings?: string[]; status?: unknown }) =>
        mocks.wallet.invoke.verifyCredential.mockResolvedValue({
            checks: ['proof'],
            errors: [],
            warnings: [],
            ...result,
        });

    beforeEach(() => {
        mocks.wallet.invoke.verifyCredential.mockReset();
        verifiesWith({});
    });

    it.each([
        ['DID resolution failed', { errors: ['Unable to resolve DID: did:web host unreachable'] }],
        ['a status-list fetch timed out', { errors: ['Unable to fetch status list: timeout'] }],
        ['a JSON-LD context failed to load', { errors: ['Unknown context: https://ctx.example'] }],
        ['an unrecognized error', { errors: ['bad proof'] }],
        ['a warning', { warnings: ['could not check status'] }],
    ])('retries (never rejects) when %s', async (_case, result) => {
        verifiesWith(result);
        await expect(evaluate()).resolves.toBe('retry');
    });

    it('retries when verification throws', async () => {
        mocks.wallet.invoke.verifyCredential.mockRejectedValue(new Error('offline'));
        await expect(evaluate()).resolves.toBe('retry');
    });

    it.each([
        [
            'a bad signature',
            { errors: ['signature error: Verification equation was not satisfied'] },
        ],
        ['revoked', { errors: ['Credential is revoked'] }],
        ['suspended', { errors: ['Credential has been suspended'] }],
        ['expired', { errors: ['expiration error: Credential is expired'] }],
        [
            'a set revocation bit',
            {
                status: [
                    {
                        entryType: 'BitstringStatusListEntry',
                        statusPurpose: 'revocation',
                        statusListCredential: 'https://status.example/list',
                        statusListIndex: '3',
                        isSet: true,
                    },
                ],
            },
        ],
    ])('marks the transcript invalid when it is %s', async (_case, result) => {
        verifiesWith(result);
        await expect(evaluate()).resolves.toBe('invalid');
    });

    it('marks the transcript invalid for the wrong subject or with no signature', async () => {
        await expect(
            evaluate({ vc: { ...VALID_VC, credentialSubject: { id: 'did:other' } } as VC })
        ).resolves.toBe('invalid');
        const { proof: _proof, ...unsigned } = VALID_VC as unknown as Record<string, unknown>;
        await expect(evaluate({ vc: unsigned as unknown as VC })).resolves.toBe('invalid');
    });

    it("rejects (silently) anything that is not this request's transcript", async () => {
        await expect(evaluate({ senderProfileId: 'someone-else' })).resolves.toBe('reject');
        await expect(
            evaluate({ vc: { ...VALID_VC, issuer: 'did:web:other.example' } as VC })
        ).resolves.toBe('reject');
        await expect(
            evaluate({ vc: { ...VALID_VC, type: ['VerifiableCredential'] } as VC })
        ).resolves.toBe('reject');
        await expect(evaluate({ sentAt: '2023-12-01T00:00:00.000Z' })).resolves.toBe('reject');
        // Wrong subject AND another request's echo: an answer to a different request.
        await expect(
            evaluate({
                vc: {
                    ...VALID_VC,
                    credentialSubject: { id: 'did:other', requestId: 'req-other' },
                } as unknown as VC,
            })
        ).resolves.toBe('reject');
        expect(mocks.wallet.invoke.verifyCredential).not.toHaveBeenCalled();
    });
});

describe('useTranscriptArrival', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        localStorage.clear();
        resetTranscriptArrivalSessionState();
        mocks.unstableWalletFns = false;
        // The real API shape: getOtherProfile rewrites every DID to the network's did:web.
        mocks.wallet.invoke.getProfile
            .mockReset()
            .mockImplementation(async (profileId: string) => ({
                profileId,
                did: `did:web:network.learncard.com:users:${profileId}`,
            }));
        mocks.initWallet.mockReset().mockResolvedValue(wallet);
        mocks.wallet.read.get.mockReset();
        // By default the claimed transcript is in the wallet index.
        mocks.wallet.index.LearnCloud.get
            .mockReset()
            .mockImplementation(async ({ uri }: { uri: string }) => [{ id: 'rec', uri }]);
        mocks.wallet.invoke.verifyCredential
            .mockReset()
            .mockResolvedValue({ warnings: [], errors: [] });
        mocks.wallet.invoke.transcriptsMarkReceived.mockClear();
        mocks.wallet.invoke.getReceivedCredentials.mockReset().mockResolvedValue([]);
        mocks.addVCtoWallet.mockReset().mockResolvedValue(true);
        mocks.claimIncomingCredential
            .mockReset()
            .mockResolvedValue({ added: true, accepted: true });
        mocks.track.mockClear();
        mocks.invalidateQueries.mockClear();
        mocks.incomingCredentials.data = undefined;
        mocks.incomingCredentials.refetch.mockReset().mockImplementation(async () => ({
            isSuccess: true,
            data: mocks.incomingCredentials.data,
        }));
        mocks.appStateHandler = undefined;
        mocks.pushHandler = undefined;
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const activeParams: UseTranscriptArrivalParams = {
        status: 'requested',
        issuerDid: ISSUER_DID,
        issuerProfileId: ISSUER_PROFILE_ID,
        requestId: 'req-1',
        requestedAt: REQUESTED_AT,
        receivedAt: undefined,
    };

    it('does nothing when inactive (no status) — no listeners, no claim', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);

        renderHook(() => useTranscriptArrival({ ...activeParams, status: undefined }));
        await vi.advanceTimersByTimeAsync(0);

        expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
        expect(mocks.appStateHandler).toBeUndefined();
        expect(mocks.pushHandler).toBeUndefined();
    });

    it('does nothing once a receivedAt is already set', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);

        renderHook(() =>
            useTranscriptArrival({ ...activeParams, receivedAt: '2024-01-03T00:00:00.000Z' })
        );
        await vi.advanceTimersByTimeAsync(0);

        expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
    });

    it('does nothing without a configured issuer profile ID', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);

        renderHook(() => useTranscriptArrival({ ...activeParams, issuerProfileId: undefined }));
        await vi.advanceTimersByTimeAsync(0);

        expect(mocks.wallet.read.get).not.toHaveBeenCalled();
        expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
    });

    it('auto-accepts with the documented config: partner-signed CLR sent from its network profile', async () => {
        // vc.issuer is the partner's own DID; the sending profile's network DID differs.
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);

        renderHook(() => useTranscriptArrival(activeParams));
        await vi.waitFor(() => expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1));
        expect(mocks.wallet.invoke.getProfile).not.toHaveBeenCalled();
    });

    it('rejects a different sender profile without any lookup or credential read', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: 'someone-else', sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);

        renderHook(() => useTranscriptArrival(activeParams));
        await vi.advanceTimersByTimeAsync(0);

        expect(mocks.wallet.invoke.getProfile).not.toHaveBeenCalled();
        expect(mocks.wallet.read.get).not.toHaveBeenCalled();
        expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
        expect(mocks.wallet.invoke.transcriptsMarkReceived).not.toHaveBeenCalled();
    });

    it('rejects an app-listing sender once, with no lookups on later polls', async () => {
        // `from` can be an AppStoreListing listing_id, which has no profile.
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: 'listing-123', sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);

        renderHook(() => useTranscriptArrival(activeParams));
        await vi.advanceTimersByTimeAsync(5_000 + 10_000 + 20_000);

        expect(mocks.wallet.invoke.getProfile).not.toHaveBeenCalled();
        expect(mocks.wallet.read.get).not.toHaveBeenCalled();
        expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
    });

    it('never treats a DID in `from` as the issuer, even the issuer DID itself', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_DID, sent: SENT_AFTER_REQUEST },
            { uri: 'u2', from: NETWORK_DID_FOR_ISSUER, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);

        renderHook(() => useTranscriptArrival(activeParams));
        await vi.advanceTimersByTimeAsync(0);

        expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
    });

    it('never re-reads an already rejected URI', async () => {
        const otherVc = { ...VALID_VC, type: ['VerifiableCredential'] } as unknown as VC;
        mocks.incomingCredentials.data = [
            { uri: 'not-a-transcript', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(otherVc);

        renderHook(() => useTranscriptArrival(activeParams));
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.wallet.read.get).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(5_000 + 10_000 + 20_000);
        expect(mocks.wallet.read.get).toHaveBeenCalledTimes(1);
        expect(mocks.wallet.invoke.getProfile).not.toHaveBeenCalled();
        expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
    });

    it('re-evaluates a candidate when verification failed transiently', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);
        mocks.wallet.invoke.verifyCredential.mockRejectedValueOnce(new Error('offline'));

        renderHook(() => useTranscriptArrival(activeParams));
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(5_000);
        expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1);
    });

    it('claims a matching transcript exactly once: adds, marks received, invalidates, tracks arrival', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);

        const { rerender } = renderHook(props => useTranscriptArrival(props), {
            initialProps: activeParams,
        });

        await vi.waitFor(() => expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1));

        expect(mocks.claimIncomingCredential).toHaveBeenCalledWith(
            expect.objectContaining({ uri: 'u1', wallet })
        );
        expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledWith({
            requestId: 'req-1',
        });
        expect(mocks.invalidateQueries).toHaveBeenCalled();
        expect(readTranscriptReceipt(USER_DID, 'req-1')).toBe('u1');
        expect(readTranscriptReceipt('did:other', 'req-1')).toBeNull();
        expect(readTranscriptReceipt(USER_DID, 'req-other')).toBeNull();
        expect(mocks.track).toHaveBeenCalledWith('transcript_arrived', {});
        expect(mocks.completeCredentialNotification).toHaveBeenCalledWith(
            expect.objectContaining({ uri: 'u1', wallet })
        );

        // A later refetch that still includes the same matching credential (e.g. a
        // slow second poll tick) must never trigger a second claim for one request.
        rerender({ ...activeParams });
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        rerender({ ...activeParams });
        await Promise.resolve();

        expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1);
    });

    it('confirms the wallet entry when the claim reports nothing added, before acknowledging', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);
        mocks.claimIncomingCredential.mockResolvedValueOnce({ added: false, accepted: true });
        mocks.wallet.index.LearnCloud.get.mockResolvedValue([]);

        renderHook(() => useTranscriptArrival(activeParams));
        await vi.waitFor(() =>
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1)
        );
        expect(mocks.addVCtoWallet).toHaveBeenCalledWith({ uri: 'u1' });
        expect(readTranscriptReceipt(USER_DID, 'req-1')).toBe('u1');
    });

    it('claims once across two mounted instances (e.g. WalletPage and SchoolConnect)', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);
        let release: () => void = () => undefined;
        mocks.claimIncomingCredential.mockImplementationOnce(
            () =>
                new Promise(resolve => {
                    release = () => resolve({ added: true, accepted: true });
                })
        );

        renderHook(() => useTranscriptArrival(activeParams));
        renderHook(() => useTranscriptArrival(activeParams));
        await vi.waitFor(() => expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1));
        await vi.advanceTimersByTimeAsync(5_000);
        await act(async () => release());
        await vi.advanceTimersByTimeAsync(10_000);

        expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1);
        expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
        expect(
            mocks.track.mock.calls.filter(([event]) => event === 'transcript_arrived')
        ).toHaveLength(1);
    });

    it('never claims a transcript the notification deep link already claimed', async () => {
        await claimTranscriptOnce('req-1', async () => undefined);
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);

        renderHook(() => useTranscriptArrival(activeParams));
        await vi.advanceTimersByTimeAsync(5_000);

        expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
        expect(mocks.wallet.invoke.transcriptsMarkReceived).not.toHaveBeenCalled();
    });

    it('does not re-run the check on every render when useWallet returns new functions', async () => {
        mocks.unstableWalletFns = true;
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        // A candidate that resolves to `retry` would be re-verified by every extra check.
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);
        mocks.wallet.invoke.verifyCredential.mockRejectedValue(new Error('offline'));

        const { rerender } = renderHook(props => useTranscriptArrival(props), {
            initialProps: activeParams,
        });
        await vi.advanceTimersByTimeAsync(0);
        const initialChecks = mocks.initWallet.mock.calls.length;
        expect(initialChecks).toBe(1);

        for (let i = 0; i < 5; i++) rerender({ ...activeParams });
        await vi.advanceTimersByTimeAsync(0);

        expect(mocks.initWallet).toHaveBeenCalledTimes(initialChecks);
        expect(mocks.wallet.invoke.verifyCredential).toHaveBeenCalledTimes(1);
    });

    it('resets the accept guard when a new request starts', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);

        const { rerender } = renderHook(props => useTranscriptArrival(props), {
            initialProps: activeParams,
        });
        await vi.waitFor(() => expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1));

        mocks.incomingCredentials.data = [
            { uri: 'u2', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        rerender({ ...activeParams, requestId: 'req-2', receivedAt: undefined });

        await vi.waitFor(() => expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(2));
        expect(mocks.claimIncomingCredential).toHaveBeenLastCalledWith(
            expect.objectContaining({ uri: 'u2' })
        );
    });

    it.each([false, true])(
        'retries acknowledgement without claiming again (remount: %s)',
        async remount => {
            mocks.incomingCredentials.data = [
                { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            ];
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
            mocks.wallet.invoke.transcriptsMarkReceived.mockRejectedValueOnce(new Error('offline'));
            const hook = renderHook(() => useTranscriptArrival(activeParams));
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
            mocks.incomingCredentials.data = [];
            if (remount) {
                hook.unmount();
                renderHook(() => useTranscriptArrival(activeParams));
            }
            await vi.advanceTimersByTimeAsync(5_000);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(2);
            expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1);
            expect(mocks.invalidateQueries).toHaveBeenCalledWith({
                queryKey: ['transcriptStatus'],
            });
            expect(localStorage.getItem('transcript_pending_received:did:user:req-1')).toBeNull();
        }
    );

    it('polls with exponential backoff capped at 60s and stops after 30 minutes', async () => {
        mocks.incomingCredentials.data = undefined;

        const { result } = renderHook(() => useTranscriptArrival(activeParams));
        const calls = (): number => mocks.incomingCredentials.refetch.mock.calls.length;

        await vi.advanceTimersByTimeAsync(5_000); // t=5s
        expect(calls()).toBe(1);
        await vi.advanceTimersByTimeAsync(9_999); // t=~15s: next tick is 10s later
        expect(calls()).toBe(1);
        await vi.advanceTimersByTimeAsync(1); // t=15s
        expect(calls()).toBe(2);
        await vi.advanceTimersByTimeAsync(20_000); // t=35s
        expect(calls()).toBe(3);
        await vi.advanceTimersByTimeAsync(40_000); // t=75s
        expect(calls()).toBe(4);
        await vi.advanceTimersByTimeAsync(60_000); // t=135s: capped at 60s
        expect(calls()).toBe(5);
        await vi.advanceTimersByTimeAsync(59_000);
        expect(calls()).toBe(5);

        expect(result.current.isPollingExhausted).toBe(false);
        await act(() => vi.advanceTimersByTimeAsync(30 * 60_000));
        const callsAtStop = calls();
        expect(result.current.isPollingExhausted).toBe(true);
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(calls()).toBe(callsAtStop);
    });

    it('keeps the polling window across remounts in the same session', async () => {
        const first = renderHook(() => useTranscriptArrival(activeParams));
        await act(() => vi.advanceTimersByTimeAsync(31 * 60_000));
        expect(first.result.current.isPollingExhausted).toBe(true);
        first.unmount();

        mocks.incomingCredentials.refetch.mockClear();
        const second = renderHook(() => useTranscriptArrival(activeParams));
        await vi.advanceTimersByTimeAsync(0);
        expect(second.result.current.isPollingExhausted).toBe(true);
        await vi.advanceTimersByTimeAsync(5 * 60_000);
        expect(mocks.incomingCredentials.refetch).not.toHaveBeenCalled();
    });

    it('checkAgain restarts polling and re-reads previously rejected credentials', async () => {
        const otherVc = { ...VALID_VC, type: ['VerifiableCredential'] } as unknown as VC;
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockResolvedValue(otherVc);

        const { result } = renderHook(() => useTranscriptArrival(activeParams));
        await act(() => vi.advanceTimersByTimeAsync(31 * 60_000));
        expect(result.current.isPollingExhausted).toBe(true);
        expect(mocks.wallet.read.get).toHaveBeenCalledTimes(1);

        mocks.wallet.read.get.mockResolvedValue(VALID_VC);
        mocks.incomingCredentials.refetch.mockClear();
        await act(async () => {
            await result.current.checkAgain();
        });
        await vi.advanceTimersByTimeAsync(0);

        expect(result.current.isPollingExhausted).toBe(false);
        expect(mocks.incomingCredentials.refetch).toHaveBeenCalled();
        expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1);
    });

    it('stops polling once the request is received', async () => {
        const { rerender } = renderHook(props => useTranscriptArrival(props), {
            initialProps: activeParams,
        });
        await vi.advanceTimersByTimeAsync(5_000);
        expect(mocks.incomingCredentials.refetch).toHaveBeenCalledTimes(1);

        rerender({ ...activeParams, receivedAt: '2024-01-03T00:00:00.000Z' });
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(mocks.incomingCredentials.refetch).toHaveBeenCalledTimes(1);
    });

    it('refetches on app foreground/resume', async () => {
        renderHook(() => useTranscriptArrival(activeParams));
        await vi.waitFor(() => expect(mocks.appStateHandler).toBeDefined());

        mocks.incomingCredentials.refetch.mockClear();
        mocks.appStateHandler?.({ isActive: true });
        expect(mocks.incomingCredentials.refetch).toHaveBeenCalledTimes(1);

        mocks.incomingCredentials.refetch.mockClear();
        mocks.appStateHandler?.({ isActive: false });
        expect(mocks.incomingCredentials.refetch).not.toHaveBeenCalled();
    });

    it('refreshes the request status on resume', async () => {
        renderHook(() => useTranscriptArrival(activeParams));
        await vi.waitFor(() => expect(mocks.appStateHandler).toBeDefined());

        mocks.invalidateQueries.mockClear();
        mocks.appStateHandler?.({ isActive: true });
        expect(mocks.invalidateQueries).toHaveBeenCalledWith({
            queryKey: ['transcriptStatus'],
        });
    });

    it('checkAgain examines the freshly fetched list, not the one it started with', async () => {
        mocks.incomingCredentials.data = [];
        const { result } = renderHook(() => useTranscriptArrival(activeParams));
        await act(() => vi.advanceTimersByTimeAsync(0));
        mocks.wallet.read.get.mockResolvedValue(VALID_VC);

        // The transcript is only in the result the refetch returns.
        mocks.incomingCredentials.refetch.mockResolvedValueOnce({
            data: [{ uri: 'u-fresh', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST }],
            isError: false,
        });
        let outcome: string | undefined;
        await act(async () => {
            outcome = await result.current.checkAgain();
        });

        expect(mocks.wallet.read.get).toHaveBeenCalledWith('u-fresh');
        expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1);
        expect(outcome).toBe('found');
    });

    it('checkAgain reports not_found when the fresh list has nothing', async () => {
        mocks.incomingCredentials.data = [];
        const { result } = renderHook(() => useTranscriptArrival(activeParams));
        await act(() => vi.advanceTimersByTimeAsync(0));

        let outcome: string | undefined;
        await act(async () => {
            outcome = await result.current.checkAgain();
        });
        expect(outcome).toBe('not_found');
    });

    it.each([
        ['returns an error', () => ({ data: undefined, isError: true })],
        ['returns nothing', () => undefined],
    ])('checkAgain reports failed when the refetch %s', async (_label, result) => {
        mocks.incomingCredentials.data = [];
        const hook = renderHook(() => useTranscriptArrival(activeParams));
        await act(() => vi.advanceTimersByTimeAsync(0));

        mocks.incomingCredentials.refetch.mockResolvedValueOnce(result());
        let outcome: string | undefined;
        await act(async () => {
            outcome = await hook.result.current.checkAgain();
        });
        expect(outcome).toBe('failed');
    });

    it('checkAgain reports failed when the refetch rejects', async () => {
        mocks.incomingCredentials.data = [];
        const hook = renderHook(() => useTranscriptArrival(activeParams));
        await act(() => vi.advanceTimersByTimeAsync(0));

        mocks.incomingCredentials.refetch.mockRejectedValueOnce(new Error('offline'));
        let outcome: string | undefined;
        await act(async () => {
            outcome = await hook.result.current.checkAgain();
        });
        expect(outcome).toBe('failed');
    });

    it('refetches on a foreground CREDENTIAL_RECEIVED push, ignoring other push types', async () => {
        renderHook(() => useTranscriptArrival(activeParams));
        await vi.waitFor(() => expect(mocks.pushHandler).toBeDefined());

        mocks.incomingCredentials.refetch.mockClear();
        mocks.pushHandler?.({ type: LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST });
        expect(mocks.incomingCredentials.refetch).not.toHaveBeenCalled();

        mocks.pushHandler?.({ type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED });
        expect(mocks.incomingCredentials.refetch).toHaveBeenCalledTimes(1);
    });
    it('auto-accepts a transcript whose start date is still in the future', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        const later = new Date(Date.now() + 180 * 24 * 60 * 60_000).toISOString();
        mocks.wallet.read.get.mockResolvedValue({ ...VALID_VC, validFrom: later });
        mocks.wallet.invoke.verifyCredential.mockResolvedValue({
            warnings: [],
            errors: ['expiration error: Credential is not valid yet'],
        });

        renderHook(() => useTranscriptArrival(activeParams));
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1);
        expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledWith({
            requestId: 'req-1',
        });
    });

    describe('verification tiers', () => {
        beforeEach(() => {
            mocks.incomingCredentials.data = [
                { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            ];
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
        });

        it('accepts a transcript whose verification stays inconclusive, after a bounded wait', async () => {
            mocks.wallet.invoke.verifyCredential.mockResolvedValue({
                warnings: [],
                errors: ['Unable to resolve DID: did:web host unreachable'],
            });

            const { result } = renderHook(() => useTranscriptArrival(activeParams));
            await vi.advanceTimersByTimeAsync(0);
            // Not cached as a rejection: it is read and verified again on each check.
            await vi.advanceTimersByTimeAsync(5_000 + 10_000);
            expect(mocks.wallet.read.get.mock.calls.length).toBeGreaterThanOrEqual(3);
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();

            // The next check is past UNCONFIRMED_ACCEPT_AFTER_MS: accept it anyway.
            await vi.advanceTimersByTimeAsync(20_000);
            expect(mocks.claimIncomingCredential).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ uri: 'u1' })
            );
            await vi.waitFor(() =>
                expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledWith({
                    requestId: 'req-1',
                })
            );
            expect(result.current.hasUnconfirmedRecord).toBe(false);
        });

        it('claims normally once a transient problem clears', async () => {
            mocks.wallet.invoke.verifyCredential
                .mockResolvedValueOnce({ warnings: [], errors: ['network error'] })
                .mockResolvedValue({ warnings: [], errors: [] });

            renderHook(() => useTranscriptArrival(activeParams));
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(5_000);
            expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1);
        });

        it.each([
            ['revoked', { warnings: [], errors: ['Credential is revoked'] }],
            ['a bad signature', { warnings: [], errors: ['invalid signature'] }],
        ])(
            'never claims a %s transcript and reports it instead of waiting',
            async (_case, verification) => {
                mocks.wallet.invoke.verifyCredential.mockResolvedValue(verification);

                const { result } = renderHook(() => useTranscriptArrival(activeParams));
                await act(() => vi.advanceTimersByTimeAsync(0));
                expect(result.current.hasUnconfirmedRecord).toBe(true);

                await vi.advanceTimersByTimeAsync(5 * 60_000);
                expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
                expect(mocks.wallet.invoke.transcriptsMarkReceived).not.toHaveBeenCalled();
                // Cached: never re-read for this request.
                expect(mocks.wallet.read.get).toHaveBeenCalledTimes(1);
            }
        );

        it('reports a transcript for the wrong subject, and shares it with other instances', async () => {
            mocks.wallet.read.get.mockResolvedValue({
                ...VALID_VC,
                credentialSubject: { id: 'did:someone-else' },
            });

            const first = renderHook(() => useTranscriptArrival(activeParams));
            await act(() => vi.advanceTimersByTimeAsync(0));
            expect(first.result.current.hasUnconfirmedRecord).toBe(true);

            const second = renderHook(() => useTranscriptArrival(activeParams));
            await act(() => vi.advanceTimersByTimeAsync(0));
            expect(second.result.current.hasUnconfirmedRecord).toBe(true);
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
        });

        it('shows a record a notification tap found invalid, without re-reading it', async () => {
            noteUnconfirmedTranscript('req-1', 'u1');

            const { result } = renderHook(() => useTranscriptArrival(activeParams));
            await act(() => vi.advanceTimersByTimeAsync(0));
            expect(result.current.hasUnconfirmedRecord).toBe(true);
            expect(mocks.wallet.read.get).not.toHaveBeenCalled();
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
        });

        it('forgets the report when a new request starts', async () => {
            mocks.wallet.invoke.verifyCredential.mockResolvedValue({
                warnings: [],
                errors: ['Credential is revoked'],
            });
            const { result, rerender } = renderHook(props => useTranscriptArrival(props), {
                initialProps: activeParams,
            });
            await act(() => vi.advanceTimersByTimeAsync(0));
            expect(result.current.hasUnconfirmedRecord).toBe(true);

            mocks.incomingCredentials.data = [];
            rerender({ ...activeParams, requestId: 'req-2' });
            await act(() => vi.advanceTimersByTimeAsync(0));
            expect(result.current.hasUnconfirmedRecord).toBe(false);
        });

        it('checkAgain resolves once the check has run', async () => {
            mocks.wallet.invoke.verifyCredential.mockResolvedValue({ warnings: [], errors: [] });
            mocks.incomingCredentials.data = [];
            const { result } = renderHook(() => useTranscriptArrival(activeParams));
            await act(() => vi.advanceTimersByTimeAsync(0));
            mocks.initWallet.mockClear();

            await act(async () => {
                await result.current.checkAgain();
            });
            expect(mocks.initWallet).toHaveBeenCalled();
            expect(mocks.incomingCredentials.refetch).toHaveBeenCalled();
        });
    });

    describe('a delivery the server linked to the request', () => {
        const linkedParams: UseTranscriptArrivalParams = {
            ...activeParams,
            deliveredCredentialUri: 'linked',
        };
        const otherVc = (uri: string): VC =>
            ({ ...VALID_VC, id: uri, credentialSubject: { id: USER_DID } }) as unknown as VC;

        it('claims exactly the linked URI without reading any other candidate', async () => {
            mocks.incomingCredentials.data = [
                { uri: 'other', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
                { uri: 'linked', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            ];
            mocks.wallet.read.get.mockImplementation(async (uri: string) => otherVc(uri));

            renderHook(() => useTranscriptArrival(linkedParams));
            await vi.waitFor(() =>
                expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledWith({
                    requestId: 'req-1',
                })
            );

            expect(mocks.wallet.read.get).toHaveBeenCalledExactlyOnceWith('linked');
            expect(mocks.claimIncomingCredential).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ uri: 'linked' })
            );
            expect(readTranscriptReceipt(USER_DID, 'req-1')).toBe('linked');
            expect(mocks.completeCredentialNotification).toHaveBeenCalledWith(
                expect.objectContaining({ uri: 'linked' })
            );
        });

        it.each([
            ['subject', { credentialSubject: { id: 'did:someone-else' } }],
            ['issuer', { issuer: 'did:web:other.example' }],
            ['type', { type: ['VerifiableCredential'] }],
        ])(
            'still rejects a linked credential with the wrong %s, then falls back to scanning',
            async (_field, override) => {
                mocks.incomingCredentials.data = [
                    { uri: 'linked', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
                    { uri: 'real', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
                ];
                mocks.wallet.read.get.mockImplementation(async (uri: string) =>
                    uri === 'linked' ? { ...VALID_VC, ...override } : VALID_VC
                );

                renderHook(() => useTranscriptArrival(linkedParams));
                await vi.advanceTimersByTimeAsync(0);
                expect(mocks.claimIncomingCredential).not.toHaveBeenCalledWith(
                    expect.objectContaining({ uri: 'linked' })
                );

                // The next check scans every candidate, as without a link.
                await vi.advanceTimersByTimeAsync(5_000);
                expect(mocks.claimIncomingCredential).toHaveBeenCalledExactlyOnceWith(
                    expect.objectContaining({ uri: 'real' })
                );
            }
        );

        it('reports a rejected linked credential until Check again', async () => {
            mocks.incomingCredentials.data = [
                { uri: 'linked', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            ];
            mocks.wallet.read.get.mockResolvedValue({
                ...VALID_VC,
                credentialSubject: { id: 'did:someone-else' },
            });

            const { result } = renderHook(() => useTranscriptArrival(linkedParams));
            expect(result.current.isLinkRejected).toBe(false);
            await vi.waitFor(() => expect(result.current.isLinkRejected).toBe(true));

            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
            await act(async () => {
                await result.current.checkAgain();
            });
            expect(result.current.isLinkRejected).toBe(false);
        });

        it('acknowledges a linked transcript already accepted by hand, never claiming it', async () => {
            mocks.incomingCredentials.data = [];
            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'older', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
                { uri: 'linked', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
            ]);
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);

            renderHook(() => useTranscriptArrival(linkedParams));
            await vi.waitFor(() =>
                expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1)
            );

            expect(mocks.wallet.read.get).toHaveBeenCalledExactlyOnceWith('linked');
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
            expect(readTranscriptReceipt(USER_DID, 'req-1')).toBe('linked');
        });

        it('claims a later valid transcript once the server-linked URI is confirmed missing', async () => {
            mocks.incomingCredentials.data = [];
            mocks.wallet.read.get.mockImplementation(async (uri: string) =>
                uri === 'wrong-subject'
                    ? { ...VALID_VC, credentialSubject: { id: 'did:someone-else' } }
                    : VALID_VC
            );
            const { rerender } = renderHook(() => useTranscriptArrival(linkedParams));
            await vi.advanceTimersByTimeAsync(0);

            mocks.incomingCredentials.data = [
                { uri: 'wrong-subject', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
                { uri: 'replacement', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            ];
            rerender();
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.wallet.read.get).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(5_000);
            expect(mocks.claimIncomingCredential).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ uri: 'replacement' })
            );
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
            expect(readTranscriptReceipt(USER_DID, 'req-1')).toBe('replacement');
        });

        it('still prefers the linked transcript if it appears on the fresh read', async () => {
            mocks.incomingCredentials.data = [
                { uri: 'other', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            ];
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
            renderHook(() => useTranscriptArrival(linkedParams));
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();

            mocks.incomingCredentials.refetch.mockResolvedValue({
                isSuccess: true,
                data: [
                    ...mocks.incomingCredentials.data,
                    { uri: 'linked', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
                ],
            });
            await vi.advanceTimersByTimeAsync(5_000);
            expect(mocks.wallet.read.get).toHaveBeenCalledExactlyOnceWith('linked');
            expect(mocks.claimIncomingCredential).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ uri: 'linked' })
            );
        });

        it('acknowledges the linked transcript if it moved into the received list', async () => {
            mocks.incomingCredentials.data = [
                { uri: 'other', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            ];
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
            renderHook(() => useTranscriptArrival(linkedParams));
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();

            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'linked', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
            ]);
            await vi.advanceTimersByTimeAsync(5_000);
            expect(mocks.wallet.read.get).toHaveBeenCalledExactlyOnceWith('linked');
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
            expect(readTranscriptReceipt(USER_DID, 'req-1')).toBe('linked');
        });

        it('does not treat a failed refresh as proof the linked transcript is missing', async () => {
            mocks.incomingCredentials.data = [
                { uri: 'other', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            ];
            mocks.incomingCredentials.refetch.mockResolvedValue({
                isSuccess: false,
                data: mocks.incomingCredentials.data,
            });
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
            renderHook(() => useTranscriptArrival(linkedParams));
            await vi.advanceTimersByTimeAsync(5_000);
            expect(mocks.wallet.read.get).not.toHaveBeenCalled();
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
        });

        it('falls back to scanning when no link exists', async () => {
            mocks.incomingCredentials.data = [
                { uri: 'scanned', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            ];
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);

            renderHook(() => useTranscriptArrival(activeParams));
            await vi.waitFor(() =>
                expect(mocks.claimIncomingCredential).toHaveBeenCalledExactlyOnceWith(
                    expect.objectContaining({ uri: 'scanned' })
                )
            );
        });

        it('refreshes the status on each poll and push until a link exists', async () => {
            const statusRefreshes = () =>
                mocks.invalidateQueries.mock.calls.filter(
                    ([arg]) => (arg as { queryKey: string[] }).queryKey[0] === 'transcriptStatus'
                ).length;
            mocks.incomingCredentials.data = [];

            const { rerender } = renderHook(props => useTranscriptArrival(props), {
                initialProps: activeParams,
            });
            await vi.waitFor(() => expect(mocks.pushHandler).toBeDefined());
            await vi.advanceTimersByTimeAsync(5_000);
            expect(statusRefreshes()).toBe(1);
            mocks.pushHandler?.({
                type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
            });
            expect(statusRefreshes()).toBe(2);

            // Once linked, the incoming list is refetched for it and the status is left alone.
            mocks.incomingCredentials.refetch.mockClear();
            rerender(linkedParams);
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.incomingCredentials.refetch).toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(10_000);
            mocks.pushHandler?.({
                type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
            });
            expect(statusRefreshes()).toBe(2);
        });
    });

    describe('a transcript the student already accepted by hand', () => {
        it('is acknowledged (never claimed again) once it has left the incoming list', async () => {
            mocks.incomingCredentials.data = [];
            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'u1', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
            ]);
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);

            renderHook(() => useTranscriptArrival(activeParams));
            await vi.waitFor(() =>
                expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledWith({
                    requestId: 'req-1',
                })
            );

            expect(mocks.wallet.invoke.getReceivedCredentials).toHaveBeenCalledWith(
                ISSUER_PROFILE_ID
            );
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
            expect(mocks.addVCtoWallet).not.toHaveBeenCalled();
            expect(readTranscriptReceipt(USER_DID, 'req-1')).toBe('u1');
            expect(mocks.invalidateQueries).toHaveBeenCalledWith({
                queryKey: ['transcriptStatus'],
            });
            expect(mocks.track).toHaveBeenCalledWith('transcript_arrived', {});
            expect(mocks.completeCredentialNotification).toHaveBeenCalledWith(
                expect.objectContaining({ uri: 'u1', wallet })
            );

            await vi.advanceTimersByTimeAsync(5_000 + 10_000);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
        });

        it('is found by checkAgain after polling ran out', async () => {
            mocks.incomingCredentials.data = [];
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);

            const { result } = renderHook(() => useTranscriptArrival(activeParams));
            await act(() => vi.advanceTimersByTimeAsync(31 * 60_000));
            expect(result.current.isPollingExhausted).toBe(true);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).not.toHaveBeenCalled();

            // Claimed from Notifications: accepted, so no longer incoming.
            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'u1', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
            ]);
            await act(async () => {
                await result.current.checkAgain();
            });
            await vi.advanceTimersByTimeAsync(0);

            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
        });

        it('retries a failed acknowledgement on the next tick', async () => {
            mocks.incomingCredentials.data = [];
            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'u1', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
            ]);
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
            mocks.wallet.invoke.transcriptsMarkReceived.mockRejectedValueOnce(new Error('offline'));

            renderHook(() => useTranscriptArrival(activeParams));
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
            expect(localStorage.getItem('transcript_pending_received:did:user:req-1')).toBe('true');

            await vi.advanceTimersByTimeAsync(5_000);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(2);
            expect(localStorage.getItem('transcript_pending_received:did:user:req-1')).toBeNull();
        });

        it('restores a missing wallet entry (network accepted, wallet write failed) before acknowledging', async () => {
            mocks.incomingCredentials.data = [];
            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'u1', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
            ]);
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
            mocks.wallet.index.LearnCloud.get.mockResolvedValue([]);

            renderHook(() => useTranscriptArrival(activeParams));
            // A first miss is only re-checked later: the write may still be landing.
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.addVCtoWallet).not.toHaveBeenCalled();
            expect(mocks.wallet.invoke.transcriptsMarkReceived).not.toHaveBeenCalled();

            // Still missing on the next check: the entry is restored, then acknowledged.
            expect(readTranscriptReceipt(USER_DID, 'req-1')).toBeNull();
            await vi.advanceTimersByTimeAsync(5_000);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
            expect(readTranscriptReceipt(USER_DID, 'req-1')).toBe('u1');

            expect(mocks.wallet.index.LearnCloud.get).toHaveBeenCalledWith(
                { uri: 'u1' },
                { cache: 'skip-cache' }
            );
            expect(mocks.addVCtoWallet).toHaveBeenCalledWith({ uri: 'u1' });
            expect(mocks.addVCtoWallet.mock.invocationCallOrder[0]).toBeLessThan(
                mocks.wallet.invoke.transcriptsMarkReceived.mock.invocationCallOrder[0]!
            );
            expect(mocks.addVCtoWallet).toHaveBeenCalledTimes(1);
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();
        });

        it('does not re-add a hand-claimed transcript whose wallet write is still landing', async () => {
            // Generic claim modal: the network accept finished, its own wallet write has
            // not yet, so the first index lookup is empty and the next one finds it.
            mocks.incomingCredentials.data = [];
            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'u1', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
            ]);
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
            mocks.wallet.index.LearnCloud.get
                .mockResolvedValueOnce([])
                .mockResolvedValue([{ id: 'rec', uri: 'u1' }]);

            renderHook(() => useTranscriptArrival(activeParams));
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(5_000);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
            expect(mocks.addVCtoWallet).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(60_000);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
            expect(mocks.addVCtoWallet).not.toHaveBeenCalled();
        });

        it('does not acknowledge while the wallet entry cannot be restored, and retries later', async () => {
            mocks.incomingCredentials.data = [];
            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'u1', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
            ]);
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
            mocks.wallet.index.LearnCloud.get.mockResolvedValue([]);
            mocks.addVCtoWallet
                .mockRejectedValueOnce(new Error('index.add failed'))
                .mockResolvedValueOnce(false);

            renderHook(() => useTranscriptArrival(activeParams));
            // First miss: re-checked later, nothing written or acknowledged yet.
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.addVCtoWallet).not.toHaveBeenCalled();

            // Still missing: the restore is attempted and fails.
            await vi.advanceTimersByTimeAsync(5_000);
            expect(mocks.addVCtoWallet).toHaveBeenCalledTimes(1);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).not.toHaveBeenCalled();
            expect(localStorage.getItem('transcript_pending_received:did:user:req-1')).toBeNull();

            // Retried with backoff; an add reporting `false` still fails.
            await vi.advanceTimersByTimeAsync(10_000);
            expect(mocks.addVCtoWallet).toHaveBeenCalledTimes(2);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).not.toHaveBeenCalled();

            // The write succeeds on a later retry; only then is the request acknowledged.
            await vi.advanceTimersByTimeAsync(20_000);
            expect(mocks.addVCtoWallet).toHaveBeenCalledTimes(3);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
        });

        it('ignores accepted credentials sent long before the request, without reading them', async () => {
            mocks.incomingCredentials.data = [];
            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'old', from: ISSUER_PROFILE_ID, to: 'me', sent: '2023-06-01T00:00:00.000Z' },
            ]);
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);

            renderHook(() => useTranscriptArrival(activeParams));
            await vi.advanceTimersByTimeAsync(5_000);

            expect(mocks.wallet.read.get).not.toHaveBeenCalled();
            expect(mocks.wallet.invoke.transcriptsMarkReceived).not.toHaveBeenCalled();
        });

        it('applies the full rule set (e.g. rejects a non-transcript)', async () => {
            mocks.incomingCredentials.data = [];
            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'u1', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
            ]);
            mocks.wallet.read.get.mockResolvedValue({
                ...VALID_VC,
                type: ['VerifiableCredential'],
            });

            renderHook(() => useTranscriptArrival(activeParams));
            await vi.advanceTimersByTimeAsync(5_000 + 10_000);

            // Rejected once, then never re-read.
            expect(mocks.wallet.read.get).toHaveBeenCalledTimes(1);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).not.toHaveBeenCalled();
        });

        it('leaves acknowledgement to a claim already made this session', async () => {
            await claimTranscriptOnce('req-1', async () => undefined);
            mocks.incomingCredentials.data = [];
            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'u1', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
            ]);
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);

            renderHook(() => useTranscriptArrival(activeParams));
            await vi.advanceTimersByTimeAsync(5_000);

            expect(mocks.wallet.invoke.getReceivedCredentials).not.toHaveBeenCalled();
            expect(mocks.wallet.invoke.transcriptsMarkReceived).not.toHaveBeenCalled();
        });

        it('re-checks on app foreground', async () => {
            mocks.incomingCredentials.data = [];
            renderHook(() => useTranscriptArrival(activeParams));
            await vi.waitFor(() => expect(mocks.appStateHandler).toBeDefined());
            await vi.advanceTimersByTimeAsync(0);

            mocks.wallet.invoke.getReceivedCredentials.mockResolvedValue([
                { uri: 'u1', from: ISSUER_PROFILE_ID, to: 'me', sent: SENT_AFTER_REQUEST },
            ]);
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
            mocks.appStateHandler?.({ isActive: true });
            await vi.advanceTimersByTimeAsync(0);

            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
        });

        it('still claims a transcript the foreground refetch delivers while the re-check runs', async () => {
            mocks.incomingCredentials.data = [];
            const { result, rerender } = renderHook(props => useTranscriptArrival(props), {
                initialProps: activeParams,
            });
            await vi.waitFor(() => expect(mocks.appStateHandler).toBeDefined());
            await act(() => vi.advanceTimersByTimeAsync(30 * 60_000));
            expect(result.current.isPollingExhausted).toBe(true);

            // The foreground re-check is stuck on the received-credentials lookup...
            let resolveReceived: (value: unknown[]) => void = () => undefined;
            mocks.wallet.invoke.getReceivedCredentials.mockImplementationOnce(
                () => new Promise(resolve => (resolveReceived = resolve))
            );
            mocks.appStateHandler?.({ isActive: true });
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.wallet.invoke.getReceivedCredentials).toHaveBeenCalled();

            // ...when the refetch lands with the transcript in the incoming list.
            mocks.wallet.read.get.mockResolvedValue(VALID_VC);
            mocks.incomingCredentials.data = [
                { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            ];
            rerender({ ...activeParams });
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.claimIncomingCredential).not.toHaveBeenCalled();

            await act(async () => resolveReceived([]));
            await vi.advanceTimersByTimeAsync(0);

            expect(mocks.claimIncomingCredential).toHaveBeenCalledTimes(1);
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalledTimes(1);
        });
    });
});

describe('assessTranscriptCandidate reason codes', () => {
    const assess = (overrides: Partial<EvaluateTranscriptCandidateParams> = {}) =>
        assessTranscriptCandidate({
            vc: VALID_VC,
            senderProfileId: ISSUER_PROFILE_ID,
            expectedSenderProfileId: ISSUER_PROFILE_ID,
            expectedIssuerDid: ISSUER_DID,
            userDid: USER_DID,
            requestedAt: REQUESTED_AT,
            sentAt: SENT_AFTER_REQUEST,
            expectedRequestId: 'req-1',
            wallet,
            ...overrides,
        });
    const { proof: _proof, ...UNSIGNED } = VALID_VC as unknown as Record<string, unknown>;

    beforeEach(() => {
        mocks.wallet.invoke.verifyCredential
            .mockReset()
            .mockResolvedValue({ warnings: [], errors: [] });
    });

    it.each([
        ['wrong_sender', 'reject', { senderProfileId: 'someone-else' }],
        ['wrong_sender', 'reject', { expectedSenderProfileId: '' }],
        ['issuer_mismatch', 'reject', { vc: { ...VALID_VC, issuer: 'did:web:other.example' } }],
        ['issuer_mismatch', 'reject', { expectedIssuerDid: '' }],
        ['not_clr', 'reject', { vc: { ...VALID_VC, type: ['VerifiableCredential'] } }],
        ['delivered_before_request', 'reject', { sentAt: '2023-12-01T00:00:00.000Z' }],
        [
            'request_id_mismatch',
            'reject',
            { vc: { ...VALID_VC, credentialSubject: { id: USER_DID, requestId: 'req-2' } } },
        ],
        ['subject_mismatch', 'invalid', { vc: { ...VALID_VC, credentialSubject: { id: 'x' } } }],
        ['proof_missing', 'invalid', { vc: UNSIGNED }],
    ] as const)('reports %s for a %s decided before verification', async (reason, result, o) => {
        await expect(assess(o as Partial<EvaluateTranscriptCandidateParams>)).resolves.toEqual({
            result,
            reason,
        });
    });

    it('reports the verification outcome, with the definitive problem as an enum', async () => {
        await expect(assess()).resolves.toEqual({ result: 'match', reason: 'verified' });

        mocks.wallet.invoke.verifyCredential.mockResolvedValue({
            warnings: [],
            errors: ['expiration error: Credential is not valid yet'],
        });
        await expect(assess()).resolves.toEqual({
            result: 'match',
            reason: 'not_yet_valid_ignored',
        });

        mocks.wallet.invoke.verifyCredential.mockResolvedValue({
            warnings: [],
            errors: ['Credential is revoked'],
        });
        await expect(assess()).resolves.toEqual({
            result: 'invalid',
            reason: 'verification_definitive',
            verificationProblem: 'revoked',
        });

        mocks.wallet.invoke.verifyCredential.mockResolvedValue({
            warnings: [],
            errors: ['invalid signature'],
        });
        await expect(assess()).resolves.toMatchObject({ verificationProblem: 'invalid_proof' });

        mocks.wallet.invoke.verifyCredential.mockResolvedValue({
            warnings: [],
            errors: ['Unable to resolve DID: did:web host unreachable'],
        });
        await expect(assess()).resolves.toEqual({
            result: 'retry',
            reason: 'verification_inconclusive',
        });

        mocks.wallet.invoke.verifyCredential.mockRejectedValue(new Error('offline'));
        await expect(assess()).resolves.toEqual({ result: 'retry', reason: 'verification_threw' });
    });

    it('agrees with evaluateTranscriptCandidate on every result', async () => {
        for (const overrides of [
            {},
            { senderProfileId: 'someone-else' },
            { vc: UNSIGNED as unknown as VC },
        ] as Partial<EvaluateTranscriptCandidateParams>[]) {
            const { result } = await assess(overrides);
            await expect(
                evaluateTranscriptCandidate({
                    vc: VALID_VC,
                    senderProfileId: ISSUER_PROFILE_ID,
                    expectedSenderProfileId: ISSUER_PROFILE_ID,
                    expectedIssuerDid: ISSUER_DID,
                    userDid: USER_DID,
                    requestedAt: REQUESTED_AT,
                    sentAt: SENT_AFTER_REQUEST,
                    expectedRequestId: 'req-1',
                    wallet,
                    ...overrides,
                })
            ).resolves.toBe(result);
        }
    });
});

describe('useTranscriptArrival telemetry', () => {
    /** Values that identify a student, a request or a credential in these tests. */
    const IDENTIFYING = [
        USER_DID,
        ISSUER_DID,
        ISSUER_PROFILE_ID,
        'req-1',
        'u1',
        'uri-linked',
        'uri-real',
    ];

    const eventsNamed = (name: string): Array<Record<string, unknown>> =>
        mocks.track.mock.calls
            .filter(([event]) => event === name)
            .map(([, payload]) => payload as Record<string, unknown>);

    const params: UseTranscriptArrivalParams = {
        status: 'requested',
        issuerDid: ISSUER_DID,
        issuerProfileId: ISSUER_PROFILE_ID,
        requestId: 'req-1',
        requestedAt: REQUESTED_AT,
        receivedAt: undefined,
    };

    beforeEach(() => {
        vi.useFakeTimers();
        // A day after the request, so `since_request` is a fixed bucket.
        vi.setSystemTime(new Date('2024-01-01T12:00:00.000Z'));
        localStorage.clear();
        resetTranscriptArrivalSessionState();
        mocks.unstableWalletFns = false;
        mocks.initWallet.mockReset().mockResolvedValue(wallet);
        mocks.wallet.read.get.mockReset().mockResolvedValue(VALID_VC);
        mocks.wallet.index.LearnCloud.get
            .mockReset()
            .mockImplementation(async ({ uri }: { uri: string }) => [{ id: 'rec', uri }]);
        mocks.wallet.invoke.verifyCredential
            .mockReset()
            .mockResolvedValue({ warnings: [], errors: [] });
        mocks.wallet.invoke.transcriptsMarkReceived.mockReset().mockResolvedValue(undefined);
        mocks.wallet.invoke.getReceivedCredentials.mockReset().mockResolvedValue([]);
        mocks.claimIncomingCredential
            .mockReset()
            .mockResolvedValue({ added: true, accepted: true });
        mocks.track.mockClear();
        mocks.incomingCredentials.data = undefined;
    });

    afterEach(() => {
        // Every payload this suite produced satisfies the privacy schema.
        for (const [event, payload] of mocks.track.mock.calls) {
            if (event === 'transcript_arrived') continue;
            const schema = (TRANSCRIPT_EVENT_SCHEMA as Record<string, Record<string, unknown>>)[
                event as string
            ];
            expect(schema, `unknown transcript event ${String(event)}`).toBeDefined();
            expectPayloadMatchesSchema(event as string, payload as Record<string, unknown>);
            const serialized = JSON.stringify(payload);
            for (const value of IDENTIFYING) expect(serialized).not.toContain(`"${value}"`);
            expect(serialized).not.toMatch(/did:|urn:|https?:/);
        }
        vi.useRealTimers();
    });

    it('reports a match, its claim, and the scan that found it', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            { uri: 'other', from: 'another-sender', sent: SENT_AFTER_REQUEST },
        ];

        renderHook(() => useTranscriptArrival(params));
        await vi.waitFor(() => expect(eventsNamed('transcript_fallback_scan')).toHaveLength(1));

        const [evaluated] = eventsNamed('transcript_candidate_evaluated');
        expect(evaluated).toEqual({
            request_ref: expect.stringMatching(/^tr_[0-9a-f]{12}$/),
            path: 'incoming',
            result: 'match',
            reason: 'verified',
            decision: 'claim',
            since_request: 'lt_1d',
        });
        expect(eventsNamed('transcript_fallback_scan')[0]).toEqual({
            request_ref: evaluated.request_ref,
            mode: 'no_link',
            outcome: 'claimed',
            reason: 'verified',
            evaluated_count: 1,
            skipped_count: 0,
            since_request: 'lt_1d',
        });
    });

    it('counts credentials skipped unread, without reporting each one', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'a', from: 'another-sender', sent: SENT_AFTER_REQUEST },
            { uri: 'b', from: 'another-sender', sent: SENT_AFTER_REQUEST },
        ];

        renderHook(() => useTranscriptArrival(params));
        await vi.waitFor(() => expect(eventsNamed('transcript_fallback_scan')).toHaveLength(1));
        expect(eventsNamed('transcript_candidate_evaluated')).toHaveLength(0);
        expect(eventsNamed('transcript_fallback_scan')[0]).toMatchObject({
            outcome: 'nothing_found',
            evaluated_count: 0,
            skipped_count: 2,
        });

        // Rejections are cached, so later empty polls report nothing more.
        await vi.advanceTimersByTimeAsync(5_000);
        expect(eventsNamed('transcript_fallback_scan')).toHaveLength(1);
    });

    it('reports the linked delivery: claimed, or rejected with its reason then a fallback scan', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'uri-linked', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        const linked = renderHook(() =>
            useTranscriptArrival({ ...params, deliveredCredentialUri: 'uri-linked' })
        );
        await vi.waitFor(() => expect(eventsNamed('transcript_linked_outcome')).toHaveLength(1));
        expect(eventsNamed('transcript_candidate_evaluated')[0]).toMatchObject({
            path: 'linked',
            result: 'match',
        });
        expect(eventsNamed('transcript_linked_outcome')[0]).toMatchObject({
            outcome: 'claimed',
            reason: 'verified',
        });
        expect(eventsNamed('transcript_fallback_scan')).toHaveLength(0);
        linked.unmount();

        resetTranscriptArrivalSessionState();
        mocks.track.mockClear();
        mocks.incomingCredentials.data = [
            { uri: 'uri-linked', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
            { uri: 'uri-real', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.read.get.mockImplementation(async (uri: string) =>
            uri === 'uri-linked' ? { ...VALID_VC, type: ['VerifiableCredential'] } : VALID_VC
        );
        renderHook(() => useTranscriptArrival({ ...params, deliveredCredentialUri: 'uri-linked' }));
        await vi.waitFor(() => expect(eventsNamed('transcript_linked_outcome')).toHaveLength(1));
        expect(eventsNamed('transcript_linked_outcome')[0]).toMatchObject({
            outcome: 'rejected',
            reason: 'not_clr',
        });

        await vi.advanceTimersByTimeAsync(5_000);
        await vi.waitFor(() =>
            expect(eventsNamed('transcript_fallback_scan').at(-1)).toMatchObject({
                mode: 'link_rejected',
                outcome: 'claimed',
            })
        );
    });

    it('reports an invalid record with its reason and definitive problem', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.invoke.verifyCredential.mockResolvedValue({
            warnings: [],
            errors: ['Credential is revoked'],
        });

        renderHook(() => useTranscriptArrival(params));
        await vi.waitFor(() => expect(eventsNamed('transcript_fallback_scan')).toHaveLength(1));
        expect(eventsNamed('transcript_candidate_evaluated')[0]).toMatchObject({
            result: 'invalid',
            reason: 'verification_definitive',
            verification_problem: 'revoked',
            decision: 'show_invalid',
        });
        expect(eventsNamed('transcript_fallback_scan')[0]).toMatchObject({
            outcome: 'invalid',
            reason: 'verification_definitive',
        });
        expect(getUnconfirmedReason('req-1')).toBe('verification_definitive');
    });

    it('reports each inconclusive check, then the acceptance after the bounded wait', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.invoke.verifyCredential.mockResolvedValue({
            warnings: [],
            errors: ['Unable to resolve DID: did:web host unreachable'],
        });

        renderHook(() => useTranscriptArrival(params));
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(5_000 + 10_000 + 20_000);
        await vi.waitFor(() =>
            expect(mocks.wallet.invoke.transcriptsMarkReceived).toHaveBeenCalled()
        );

        const decisions = eventsNamed('transcript_candidate_evaluated').map(e => [
            e.decision,
            e.inconclusive_attempts,
        ]);
        expect(decisions).toEqual([
            ['wait', 1],
            ['wait', 2],
            ['wait', 3],
            ['claim_after_inconclusive', 4],
        ]);
        expect(eventsNamed('transcript_fallback_scan').at(-1)).toMatchObject({
            outcome: 'claimed',
            reason: 'accepted_after_inconclusive',
        });
    });

    it('reports a failed acknowledgement and its recovery', async () => {
        mocks.incomingCredentials.data = [
            { uri: 'u1', from: ISSUER_PROFILE_ID, sent: SENT_AFTER_REQUEST },
        ];
        mocks.wallet.invoke.transcriptsMarkReceived.mockRejectedValueOnce(new Error('offline'));

        renderHook(() => useTranscriptArrival(params));
        await vi.waitFor(() => expect(eventsNamed('transcript_mark_received')).toHaveLength(1));
        expect(eventsNamed('transcript_mark_received')[0]).toMatchObject({
            outcome: 'failed',
            attempt: 1,
        });

        await vi.advanceTimersByTimeAsync(5_000 + 10_000);
        await vi.waitFor(() => expect(eventsNamed('transcript_mark_received')).toHaveLength(2));
        expect(eventsNamed('transcript_mark_received')[1]).toMatchObject({
            outcome: 'recovered',
            attempt: 2,
        });
    });

    it('reports an exhausted poll window once, and again after checkAgain', async () => {
        mocks.incomingCredentials.data = [];
        const { result } = renderHook(() => useTranscriptArrival(params));
        await act(() => vi.advanceTimersByTimeAsync(31 * 60_000));
        expect(result.current.isPollingExhausted).toBe(true);
        expect(eventsNamed('transcript_poll_exhausted')).toEqual([
            {
                request_ref: expect.stringMatching(/^tr_/),
                had_link: false,
                invalid_seen: false,
                pending_inconclusive_count: 0,
                since_request: 'lt_1d',
            },
        ]);

        // A remount in the same session does not report it again...
        renderHook(() => useTranscriptArrival(params));
        await vi.advanceTimersByTimeAsync(0);
        expect(eventsNamed('transcript_poll_exhausted')).toHaveLength(1);

        // ...but a new window that runs out does.
        await act(() => result.current.checkAgain());
        await act(() => vi.advanceTimersByTimeAsync(31 * 60_000));
        expect(eventsNamed('transcript_poll_exhausted')).toHaveLength(2);
    });

    it('uses one opaque ref per request, never derived from it', async () => {
        const first = getTranscriptRequestRef('req-1');
        expect(getTranscriptRequestRef('req-1')).toBe(first);
        expect(getTranscriptRequestRef('req-2')).not.toBe(first);
        resetTranscriptArrivalSessionState();
        expect(getTranscriptRequestRef('req-1')).not.toBe(first);
    });
});
