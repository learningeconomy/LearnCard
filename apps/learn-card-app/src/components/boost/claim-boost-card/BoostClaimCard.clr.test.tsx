import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LCNNotification, UnsignedVP, VC } from '@learncard/types';
import { clrMixedCareerRecord } from '@learncard/credential-library';
import { createClrVerificationSnapshot } from 'learn-card-base/helpers/credentials/clr/verification';
import type { ClrTranscriptDisplayModel } from 'learn-card-base/helpers/credentials/clr/renderer';
import { isCredentialCollectionRecordVisible } from 'learn-card-base/helpers/credentialCollection';
import type { LCR } from 'learn-card-base/types/credential-records';
import { setLocale } from '../../../paraglide/runtime.js';
import EndorsementRequestOptions from '../../boost-endorsements/EndorsementRequestForm/EndorsementRequestOptions';
import { createEndorsementShareLinkInfo } from '../../boost-endorsements/EndorsementRequestForm/endorsement-request.helpers';
import { getClrChildEndorsementTarget } from '../../clr-renderer/clrChildEndorsementTarget';

const mocks = vi.hoisted(() => ({
    accept: vi.fn(),
    resolveDuplicate: vi.fn(),
    verifyOuter: vi.fn(),
    track: vi.fn(),
    presentToast: vi.fn(),
    resolveDelivery: vi.fn(),
    readIndex: vi.fn(),
    getProfile: vi.fn(),
    addToIndex: vi.fn(),
    updateIndex: vi.fn(),
    publish: vi.fn(),
    upload: vi.fn(),
    resolveDid: vi.fn(),
    readerWallet: vi.fn(),
    copyLink: vi.fn(),
}));

const learnerDid = 'did:web:network.example.test:users:learner';
const learnerKey = 'did:key:zLearner';
const readerKey = 'did:key:zReader';
const invitationUri = 'urn:invite:child';
const validProof = { checks: ['proof'], errors: [] };

vi.mock('react-router', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({}) }));
vi.mock('@capacitor/clipboard', () => ({ Clipboard: { write: mocks.copyLink } }));
vi.mock('learn-card-base/ui/chrome', async importOriginal => ({
    ...(await importOriginal<typeof import('learn-card-base/ui/chrome')>()),
    AppPage: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('learn-card-base/ui/feedback/AppSpinner', () => ({ AppSpinner: () => null }));
vi.mock('learn-card-base/ui/overlays/useAppAlert', () => ({
    useAppAlert: () => [vi.fn(), vi.fn()],
}));
vi.mock('learn-card-base/ui/icon', () => ({ AppIcon: () => null }));
vi.mock('@learncard/react', () => ({ getVCDisplayCardVariant: () => 'certificate' }));
vi.mock('learn-card-base', () => ({
    getLogger: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
    useModal: () => ({ newModal: vi.fn(), closeModal: vi.fn(), closeAllModals: vi.fn() }),
    useGetCurrentLCNUser: () => ({ currentLCNUser: { displayName: 'Learner' } }),
    useGetVCInfo: () => ({ achievementType: 'Achievement', title: 'Credential' }),
    useTenantBaseUrl: () => 'https://wallet.example.test',
    useShareBoostMutation: () => ({ mutate: vi.fn(), isPending: false }),
    useGetCredentialWithEdits: () => ({ credentialWithEdits: undefined }),
    ModalTypes: { Right: 'right' },
    useWallet: () => ({
        initWallet: async () => ({
            id: { did: () => learnerKey },
            invoke: {
                verifyCredential: (_credential: VC, _options: unknown, detailed?: boolean) =>
                    detailed ? mocks.verifyOuter() : Promise.resolve(validProof),
                getProfile: mocks.getProfile,
                resolveDid: mocks.resolveDid,
                didToVerificationMethod: async () => `${learnerKey}#zLearner`,
                issuePresentation: async (presentation: UnsignedVP, options: object) => ({
                    ...presentation,
                    proof: { type: 'DataIntegrityProof', ...options },
                }),
            },
            index: {
                LearnCloud: {
                    get: mocks.readIndex,
                    add: mocks.addToIndex,
                    update: mocks.updateIndex,
                },
            },
            store: { LearnCloud: { uploadEncrypted: mocks.upload } },
        }),
        addVCtoWallet: vi.fn(),
    }),
    useDeviceTypeByWidth: () => ({ isMobile: false }),
    useGetResolvedCredential: () => ({ data: undefined }),
    useGetProfile: () => ({ data: undefined }),
    useToast: () => ({ presentToast: mocks.presentToast }),
    ToastTypeEnum: { Error: 'error', Success: 'success' },
    useAcceptCredentialMutation: () => ({
        mutate: mocks.accept,
        isPending: false,
        isSuccess: false,
    }),
    CredentialCategoryEnum: { family: 'family', learningHistory: 'learningHistory' },
    BoostCategoryOptionsEnum: { learningHistory: 'learningHistory' },
    boostPreviewStore: {
        useTracked: { selectedDisplayView: () => 'issuer' },
        set: { updateSelectedDisplayView: vi.fn() },
    },
    isSkillCompetencyAlignment: () => false,
    SkillCompetencyCard: () => null,
    CertificateDisplayIcon: () => null,
}));
vi.mock('learn-card-base/stores/currentUserStore', () => ({ useIsLoggedIn: () => true }));
vi.mock('learn-card-base/helpers/ingestManagedCredential', () => ({
    resolveCredentialForClaim: mocks.resolveDelivery,
}));
vi.mock('../../clr-renderer/clrChildEndorsementSharing', async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    setSharedClrChildEndorsement: mocks.publish,
}));
vi.mock('learn-card-base/stores/boostPreviewStore', () => ({
    BoostPreviewDisplayViewEnum: { Issuer: 'issuer', Default: 'default' },
}));
vi.mock('learn-card-base/helpers/walletHelpers', () => ({
    getUserHandleFromDid: () => undefined,
    getBespokeLearnCard: mocks.readerWallet,
}));
vi.mock('learn-card-base/hooks/useRegistry', () => ({
    useKnownDIDRegistry: () => ({ data: undefined }),
}));
vi.mock('@analytics', () => ({
    AnalyticsEvents: {},
    ProfileBuildMethod: { Notification: 'notification' },
    useAnalytics: () => ({ track: mocks.track }),
    useProfileSnapshotCapture: () => ({
        capture: vi.fn(),
        snapshotRef: { current: { credentialCount: 0 } },
    }),
    createFlowLifecycle: () => ({ id: 'claim', terminate: () => true, durationMs: () => 0 }),
    newFlowId: () => 'flow',
    ACCOUNT_CREATED_AT_KEY: 'account-created',
    SESSION_START_KEY: 'session-start',
}));
vi.mock('@learncard/render-method-plugin', () => ({
    getSvgMustacheRenderMethod: () => ({ template: 'issuer template' }),
}));
vi.mock('../../render-method/RenderMethodDisplay', () => ({
    default: () => <div>Issuer certificate preview</div>,
}));
vi.mock('learn-card-base/components/vcmodal/VCDisplayCardWrapper2', () => ({
    default: () => <div>Generic credential preview</div>,
}));
vi.mock('../boostCMS/BoostPreview/BoostDetailsSideBar', () => ({ default: () => null }));
vi.mock('../boostCMS/BoostPreview/BoostDetailsSideMenu', () => ({ default: () => null }));
vi.mock('../boostLinkedCredentials/BoostLinkedCredentialsBox', () => ({ default: () => null }));
vi.mock('../boostLinkedCredentials/ClrAchievementsSummaryBox', () => ({ default: () => null }));
vi.mock('../../boost-endorsements/EndorsementForm/EndorsementFormHeader', () => ({
    default: () => null,
}));
vi.mock('../../boost-endorsements/EndorsementForm/EndorsementFormBoostPreviewCard', () => ({
    default: () => null,
}));
vi.mock('../../boost-endorsements/EndorsementsList/EndorsementFullView', () => ({
    default: () => null,
}));
vi.mock('../../boost-endorsements/EndorsementRequestForm/EndorsementRequestSuccess', () => ({
    default: () => null,
}));
vi.mock('../../credentials/duplicate-credential/useDuplicateCredentialGuard', () => ({
    useDuplicateCredentialGuard: () => ({
        isCheckingDuplicate: false,
        requestDuplicateResolution: mocks.resolveDuplicate,
        duplicateCredentialPrompt: null,
    }),
}));
vi.mock('../../boost/boost-options-menu/ShareBoostLink', () => ({ default: () => null }));
vi.mock('learn-card-base/components/profilePicture/ProfilePicture', () => ({
    UserProfilePicture: () => null,
}));
vi.mock('../../clr-transcript/ClrCourseDetailPanel', () => ({ default: () => null }));
vi.mock('../../clr-transcript/ClrProgramDetailPanel', () => ({ default: () => null }));
vi.mock('../../clr-transcript/ClrAssessmentDetailPanel', () => ({ default: () => null }));
vi.mock('../../clr-transcript/ClrCompetencyDetailPanel', () => ({ default: () => null }));
// Keep the real transcript and verification presentation; isolate network verification.
vi.mock('../../clr-transcript/useClrVerification', () => ({
    useClrVerification: (model: ClrTranscriptDisplayModel) => {
        const snapshot = createClrVerificationSnapshot(model.canonical);
        const first = Object.keys(snapshot.records)[0];
        return {
            snapshot: {
                ...snapshot,
                complete: true,
                outer: { ...snapshot.outer, proof: 'verified' },
                records: first
                    ? {
                          ...snapshot.records,
                          [first]: {
                              ...snapshot.records[first],
                              proof: 'verified',
                              lifecycle: 'revoked',
                          },
                      }
                    : snapshot.records,
            },
            retry: vi.fn(),
        };
    },
}));

import BoostClaimCard from './BoostClaimCard';

const transcript = clrMixedCareerRecord.credential as VC;

beforeEach(() => {
    setLocale('en', { reload: false });
    mocks.accept.mockReset();
    mocks.verifyOuter.mockReset().mockResolvedValue([{ status: 'Success', check: 'proof' }]);
    mocks.resolveDuplicate.mockReset().mockResolvedValue({ action: 'save', isDuplicate: false });
    mocks.presentToast.mockClear();
    mocks.resolveDelivery.mockReset();
    mocks.readIndex.mockReset().mockResolvedValue([]);
    mocks.addToIndex.mockReset().mockResolvedValue(true);
    mocks.updateIndex.mockReset().mockResolvedValue(true);
    mocks.publish.mockReset().mockResolvedValue(undefined);
    mocks.upload.mockReset().mockResolvedValue('urn:stored:endorsement');
    mocks.getProfile.mockReset().mockResolvedValue({ did: learnerDid });
    mocks.resolveDid
        .mockReset()
        .mockImplementation(async (did: string) => ({ id: did, controller: learnerKey }));
    mocks.readerWallet.mockReset();
    mocks.copyLink.mockReset().mockResolvedValue(undefined);
});

describe('incoming credential preview', () => {
    it('shows the transcript and verification instead of the issuer certificate, and can accept it with a revoked child', async () => {
        render(<BoostClaimCard credential={transcript} credentialUri="urn:incoming:transcript" />);
        expect((await screen.findAllByText('Applied Systems Thinking')).length).toBeGreaterThan(0);
        expect(
            screen.getAllByText('Career Record Assembly Service (Fictional)').length
        ).toBeGreaterThan(0);
        expect(screen.getByTestId('clr-outer-verification')).toHaveTextContent('Verified');
        expect(screen.queryByText('Issuer certificate preview')).not.toBeInTheDocument();
        expect(screen.getAllByText(/Revoked/i).length).toBeGreaterThan(0);

        const accept = screen.getByRole('button', { name: 'Accept' });
        await waitFor(() => expect(mocks.verifyOuter).toHaveBeenCalled());
        expect(accept).toBeEnabled();
        fireEvent.click(accept);
        await waitFor(() =>
            expect(mocks.accept).toHaveBeenCalledWith(
                { uri: 'urn:incoming:transcript', metadata: undefined },
                expect.any(Object)
            )
        );
    });

    it('keeps an ordinary credential on its issuer preview', () => {
        const credential = { ...transcript, type: ['VerifiableCredential'] } as VC;
        render(<BoostClaimCard credential={credential} />);
        expect(screen.getByText('Issuer certificate preview')).toBeInTheDocument();
        expect(screen.queryByText('Applied Systems Thinking')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
    });

    it('shows the transcript when a CLR is inside a certified boost wrapper', () => {
        const wrapper = {
            ...transcript,
            type: ['VerifiableCredential', 'CertifiedBoostCredential'],
            boostCredential: transcript,
        } as VC;
        render(<BoostClaimCard credential={wrapper} />);
        expect(screen.getAllByText('Applied Systems Thinking').length).toBeGreaterThan(0);
        expect(screen.queryByText('Issuer certificate preview')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
    });
});

describe('claiming a CLR child endorsement', () => {
    const child: VC = {
        '@context': ['https://www.w3.org/ns/credentials/v2'],
        type: ['VerifiableCredential', 'AchievementCredential'],
        id: 'urn:uuid:child',
        issuer: 'did:web:school.example.test',
        credentialSubject: { id: learnerDid },
        proof: {
            type: 'DataIntegrityProof',
            cryptosuite: 'eddsa-jcs-2022',
            proofPurpose: 'assertionMethod',
            verificationMethod: 'did:web:school.example.test#key',
        },
    };
    const createEndorsement = (targetId: string): VC => ({
        ...child,
        id: 'urn:uuid:endorsement',
        type: ['VerifiableCredential', 'EndorsementCredential'],
        credentialSubject: { id: targetId, type: ['EndorsementSubject'] },
    });
    const reader = (read: (uri: string) => unknown) => ({
        id: { did: () => readerKey },
        read: { get: vi.fn(read) },
        invoke: {
            resolveDid: mocks.resolveDid,
            verifyPresentation: async () => validProof,
            verifyCredential: async () => validProof,
        },
    });

    let targetId: string;
    let endorsement: VC;
    const defaultLink = createEndorsementShareLinkInfo({
        uri: invitationUri,
        seed: 'seed',
        pin: '1234',
    });
    beforeEach(async () => {
        targetId = (await getClrChildEndorsementTarget(child))!.id;
        endorsement = createEndorsement(targetId);
        mocks.readerWallet.mockResolvedValue(
            reader(() => ({
                holder: learnerDid,
                verifiableCredential: [child],
                lcClrChildTarget: targetId,
                proof: { type: 'DataIntegrityProof' },
            }))
        );
    });

    const claim = (
        successCallback: () => void,
        credential = endorsement,
        credentialId = targetId,
        sharedUri = defaultLink
    ) =>
        render(
            <BoostClaimCard
                credential={credential}
                credentialUri="urn:delivery:endorsement"
                notification={
                    { data: { metadata: { credentialId, sharedUri } } } as LCNNotification
                }
                successCallback={successCallback}
            />
        );
    const approve = async () => {
        const button = screen.getByRole('button', { name: /^approve/i });
        await waitFor(() => expect(button).toBeEnabled());
        fireEvent.click(button);
    };

    it.each(['web', 'key'] as const)(
        'requests and approves an endorsement for a did:%s subject on a path-qualified profile',
        async method => {
            const profile = 'did:web:pr-123.preview.learncard.ai:brain:users:alice';
            mocks.getProfile.mockResolvedValue({ did: profile });
            const record = {
                ...child,
                credentialSubject: { id: method === 'web' ? profile : learnerKey },
            };
            const target = (await getClrChildEndorsementTarget(record))!;
            const invitationReader = reader(uri =>
                uri === invitationUri ? mocks.upload.mock.calls[0]?.[0] : undefined
            );
            mocks.readerWallet.mockResolvedValue(invitationReader);
            mocks.upload.mockResolvedValueOnce(invitationUri);

            const request = render(
                <EndorsementRequestOptions
                    credential={record}
                    clrChild={{ targetId: target.id, parentTitle: 'Learning record' }}
                    categoryType={'Achievement' as never}
                    endorsementRequest={{}}
                    setEndorsementRequest={vi.fn()}
                />
            );
            const copy = await screen.findByRole('button', { name: /copy link/i });
            await waitFor(() => expect(copy).toBeEnabled());
            fireEvent.click(copy);
            await waitFor(() => expect(mocks.copyLink).toHaveBeenCalledOnce());
            const { string: link } = mocks.copyLink.mock.calls[0][0];
            const params = new URL(link).searchParams;
            const credentialId = params.get('credentialId')!;
            expect(credentialId).toBe(target.id);
            const sharedUri = createEndorsementShareLinkInfo({
                uri: params.get('uri')!,
                seed: params.get('seed')!,
                pin: params.get('pin')!,
                credentialId,
            });
            const [requestKey] = mocks.readerWallet.mock.calls[0];
            expect(requestKey).toMatch(/^[a-f0-9]{64}$/);
            expect(mocks.upload).toHaveBeenCalledWith(
                expect.objectContaining({
                    holder: target.learnerDid,
                    verifiableCredential: [record],
                }),
                { recipients: [readerKey] }
            );
            request.unmount();

            const issued = createEndorsement(target.id);
            const done = vi.fn();
            mocks.resolveDelivery.mockResolvedValue({ credential: issued });
            mocks.accept.mockImplementation((_input, options) => void options.onSuccess(true));

            // A wallet authenticated as the same handle on another service still cannot approve.
            mocks.getProfile.mockResolvedValueOnce({
                did: 'did:web:pr-123.preview.learncard.ai:other:users:alice',
            });
            const first = claim(done, issued, credentialId, sharedUri);
            await approve();
            await waitFor(() => expect(mocks.presentToast).toHaveBeenCalled());
            expect(mocks.addToIndex).not.toHaveBeenCalled();
            expect(mocks.accept).not.toHaveBeenCalled();
            first.unmount();

            claim(done, issued, credentialId, sharedUri);
            await approve();
            await waitFor(() => expect(done).toHaveBeenCalledOnce());
            expect(invitationReader.read.get).toHaveBeenCalledWith(invitationUri);
            expect(mocks.readerWallet).toHaveBeenLastCalledWith(requestKey);
            expect(mocks.accept).toHaveBeenCalledWith(
                expect.objectContaining({ uri: 'urn:delivery:endorsement' }),
                expect.any(Object)
            );
            expect(mocks.updateIndex).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({ originalCredentialId: target.id })
            );
        }
    );

    it('does not approve after switching away from the authenticated learner', async () => {
        mocks.getProfile.mockResolvedValueOnce({ did: 'did:web:network.example.test:users:other' });
        claim(vi.fn());
        await approve();
        await waitFor(() => expect(mocks.presentToast).toHaveBeenCalled());
        expect(mocks.addToIndex).not.toHaveBeenCalled();
        expect(mocks.accept).not.toHaveBeenCalled();
    });

    it('leaves a failed index write unaccepted and completes the same approval after reopening', async () => {
        const done = vi.fn();
        mocks.resolveDelivery.mockResolvedValue({ credential: endorsement });
        mocks.addToIndex.mockResolvedValueOnce(false);
        mocks.accept.mockImplementation((_input, options) => void options.onSuccess(true));

        const first = claim(done);
        await approve();
        await waitFor(() => expect(mocks.presentToast).toHaveBeenCalled());
        expect(mocks.accept).not.toHaveBeenCalled();
        expect(done).not.toHaveBeenCalled();

        first.unmount();
        claim(done);
        await approve();
        await waitFor(() => expect(done).toHaveBeenCalledOnce());
        expect(mocks.accept).toHaveBeenCalledOnce();
        expect(mocks.updateIndex).toHaveBeenLastCalledWith(
            expect.any(String),
            expect.objectContaining({ originalCredentialId: targetId, category: 'Endorsement' })
        );
    });

    it('keeps a rejected acceptance out of the owner list and promotes the same record on retry', async () => {
        const done = vi.fn();
        const rows = new Map<string, LCR>();
        mocks.resolveDelivery.mockResolvedValue({ credential: endorsement });
        mocks.readIndex.mockImplementation(async ({ id }) => (rows.has(id) ? [rows.get(id)] : []));
        mocks.addToIndex.mockImplementation(async record => {
            rows.set(record.id, record);
            return true;
        });
        mocks.updateIndex.mockImplementation(async (id, updates) => {
            rows.set(id, { ...rows.get(id), ...updates });
            return true;
        });
        const ownerEndorsements = () =>
            [...rows.values()].filter(
                row => 'originalCredentialId' in row && row.originalCredentialId === targetId
            );
        mocks.accept
            .mockImplementationOnce((_input, options) => options.onError(new Error('Offline')))
            .mockImplementationOnce((_input, options) => void options.onSuccess(true));

        const first = claim(done);
        await approve();
        await waitFor(() => expect(mocks.presentToast).toHaveBeenCalled());
        expect(done).not.toHaveBeenCalled();
        expect(rows.size).toBe(1);
        expect(ownerEndorsements()).toHaveLength(0);
        expect([...rows.values()].filter(isCredentialCollectionRecordVisible)).toHaveLength(0);
        expect(mocks.publish).not.toHaveBeenCalled();

        first.unmount();
        claim(done);
        await approve();
        await waitFor(() => expect(done).toHaveBeenCalledOnce());
        expect(mocks.accept).toHaveBeenCalledTimes(2);
        expect(mocks.upload).toHaveBeenCalledOnce();
        expect(rows.size).toBe(1);
        expect(ownerEndorsements()).toHaveLength(1);
        expect([...rows.values()].filter(isCredentialCollectionRecordVisible)).toHaveLength(1);
        expect(mocks.publish).toHaveBeenCalledOnce();
    });

    it('keeps the claim retryable if promotion fails after acceptance', async () => {
        const done = vi.fn();
        mocks.resolveDelivery.mockResolvedValue({ credential: endorsement });
        mocks.updateIndex.mockResolvedValueOnce(false);
        mocks.accept.mockImplementation((_input, options) => void options.onSuccess(true));

        const first = claim(done);
        await approve();
        await waitFor(() => expect(mocks.presentToast).toHaveBeenCalled());
        expect(done).not.toHaveBeenCalled();
        expect(mocks.publish).not.toHaveBeenCalled();

        const [stagedRecord] = mocks.addToIndex.mock.lastCall!;
        mocks.readIndex.mockResolvedValue([stagedRecord]);
        first.unmount();
        claim(done);
        await approve();
        await waitFor(() => expect(done).toHaveBeenCalledOnce());
        expect(mocks.addToIndex).toHaveBeenCalledOnce();
        expect(mocks.updateIndex).toHaveBeenCalledTimes(2);
        expect(mocks.publish).toHaveBeenCalledOnce();
    });
});
