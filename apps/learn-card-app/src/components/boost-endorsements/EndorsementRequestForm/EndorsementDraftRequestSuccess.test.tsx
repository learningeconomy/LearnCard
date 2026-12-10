import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    let credentialInfo:
        | {
              uri: string;
              seed: string;
              pin: string;
              credentialId?: string;
          }
        | undefined;

    return {
        endorseCredential: vi.fn(),
        sendCredential: vi.fn(),
        initWallet: vi.fn(),
        presentToast: vi.fn(),
        closeModal: vi.fn(),
        setEndorsementRequest: vi.fn(),
        clearCredentialInfo: vi.fn(),
        draftChildRequestId: vi.fn(),
        clearDraftChildRequestId: vi.fn(),
        getIssuee: vi.fn(),
        getCredentialInfo: () => credentialInfo,
        setCredentialInfo: (
            value:
                | {
                      uri: string;
                      seed: string;
                      pin: string;
                      credentialId?: string;
                  }
                | undefined
        ) => {
            credentialInfo = value;
        },
    };
});

vi.mock('@ionic/react', () => ({ IonIcon: () => null }));
vi.mock('./EndorsementRequestFormFooter', () => ({
    default: ({ handleCloseModal }: { handleCloseModal: () => void }) => (
        <button type="button" onClick={handleCloseModal}>
            Close
        </button>
    ),
}));
vi.mock('../EndorsementsList/EndorsementFullView', () => ({ default: () => null }));
vi.mock('learn-card-base/svgs/EndorsementThumb', () => ({
    EndorsmentThumbWithCircle: () => null,
}));
vi.mock('../EndorsementForm/EndorsementFormBoostPreviewCard', () => ({ default: () => null }));
vi.mock('../../network-prompts/hooks/useJoinLCNetworkModal', () => ({
    default: () => ({ handlePresentJoinNetworkModal: vi.fn() }),
}));
vi.mock('../../../stores/endorsementsRequestStore', () => ({
    endorsementsRequestStore: {
        useTracked: {
            endorsementRequest: () => ({
                description: 'Please endorse this credential',
                qualification: '',
                mediaAttachments: [],
                relationship: { type: 'friend', label: 'Friend' },
            }),
            credentialInfo: mocks.getCredentialInfo,
        },
        set: {
            endorsementRequest: mocks.setEndorsementRequest,
            credentialInfo: mocks.clearCredentialInfo,
            draftChildRequestId: mocks.clearDraftChildRequestId,
        },
        get: { draftChildRequestId: mocks.draftChildRequestId },
    },
}));
vi.mock('learn-card-base', () => ({
    CredentialCategoryEnum: { achievement: 'Achievement' },
    ModalTypes: { Right: 'right' },
    ToastTypeEnum: { Error: 'error' },
    getLogger: () => ({ error: vi.fn() }),
    useGetCurrentLCNUser: () => ({
        currentLCNUser: { displayName: 'Endorser', image: 'endorser.png' },
    }),
    useGetVCInfo: () => ({
        issueeName: 'Recipient',
        issueeProfile: mocks.getIssuee(),
    }),
    useIsLoggedIn: () => true,
    useModal: () => ({ newModal: vi.fn(), closeModal: mocks.closeModal }),
    useToast: () => ({ presentToast: mocks.presentToast }),
    useWallet: () => ({ initWallet: mocks.initWallet }),
}));
vi.mock('../../../paraglide/messages.js', () => ({
    'toasts.boost.endorsementRequestFailed': () => 'Unable to send endorsement',
    'endorsement.request.draft.sendingPre': () => 'Sending',
    'endorsement.request.draft.sendingPost': () => 'endorsement',
    'endorsement.request.draft.sentPre': () => 'Sent',
    'endorsement.request.draft.sentPost': () => 'endorsement',
    'endorsement.request.draft.waitingReview': () => 'Waiting for review',
    'endorsement.request.draft.approvedPre': () => 'Approved',
    'endorsement.request.draft.approvedPost': () => 'endorsement',
    'endorsement.request.draft.approvedBy': () => 'Approved by recipient',
    'endorsement.request.draft.sendFailedTitle': () => 'Endorsement Not Sent',
    'endorsement.request.draft.sendFailedDescription': () =>
        'Your endorsement is still saved. Try again.',
    'endorsement.request.draft.missingRequestDescription': () =>
        'Close this screen and reopen the endorsement link to try again.',
    'endorsement.request.draft.tryAgain': () => 'Try Again',
}));

import EndorsementDraftRequestSuccess from './EndorsementDraftRequestSuccess';
import {
    createEndorsementShareLinkInfo,
    getEndorsementRequestId,
} from './endorsement-request.helpers';

describe('EndorsementDraftRequestSuccess', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.setCredentialInfo(undefined);
        mocks.getIssuee.mockReturnValue({ profileId: 'recipient', displayName: 'Recipient' });
        mocks.draftChildRequestId.mockReset();
        mocks.endorseCredential.mockResolvedValue({ id: 'endorsement:test' });
        mocks.sendCredential.mockResolvedValue({ uri: 'sent:test' });
        mocks.initWallet.mockResolvedValue({
            invoke: {
                endorseCredential: mocks.endorseCredential,
                sendCredential: mocks.sendCredential,
            },
        });
    });

    it('shows an error when auto-send has no request identity', async () => {
        render(
            <EndorsementDraftRequestSuccess
                credential={{ id: 'credential:test', name: 'Credential' } as never}
                closeModal={vi.fn()}
                autoSend
            />
        );

        await waitFor(() =>
            expect(mocks.presentToast).toHaveBeenCalledWith('Unable to send endorsement', {
                type: 'error',
                hasDismissButton: true,
            })
        );
        expect(mocks.initWallet).not.toHaveBeenCalled();
        expect(await screen.findByText('Endorsement Not Sent')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument();
        expect(
            screen.getByText('Close this screen and reopen the endorsement link to try again.')
        ).toBeInTheDocument();
        expect(screen.queryByText('Waiting for review')).not.toBeInTheDocument();
    });

    it('preserves the draft and retries after a send failure', async () => {
        mocks.setCredentialInfo({
            uri: 'credential:test',
            seed: 'request-seed',
            pin: '1234',
        });
        mocks.sendCredential.mockRejectedValueOnce(new Error('Network unavailable'));

        render(
            <EndorsementDraftRequestSuccess
                credential={{ id: 'credential:test', name: 'Credential' } as never}
                closeModal={vi.fn()}
                autoSend
            />
        );

        await screen.findByText('Endorsement Not Sent');
        expect(mocks.sendCredential).toHaveBeenCalledOnce();
        expect(mocks.sendCredential).toHaveBeenCalledWith(
            expect.anything(),
            { id: 'endorsement:test' },
            expect.objectContaining({
                credentialId: 'credential:test',
            })
        );
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(mocks.closeModal).toHaveBeenCalledOnce();
        expect(mocks.setEndorsementRequest).not.toHaveBeenCalled();
        expect(mocks.clearCredentialInfo).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));

        await waitFor(() => expect(mocks.sendCredential).toHaveBeenCalledTimes(2));
        expect(await screen.findByText('Waiting for review')).toBeInTheDocument();
        expect(screen.queryByText('Endorsement Not Sent')).not.toBeInTheDocument();
    });

    it('does not show the standalone endorsement as sent before delivery completes', async () => {
        mocks.setCredentialInfo({ uri: 'credential:test', seed: 'seed', pin: '1234' });
        const send = Promise.withResolvers<string>();
        mocks.sendCredential.mockReturnValueOnce(send.promise);
        render(
            <EndorsementDraftRequestSuccess
                credential={{ id: 'credential:test', name: 'Credential' } as never}
                closeModal={vi.fn()}
                autoSend
            />
        );
        await waitFor(() => expect(mocks.sendCredential).toHaveBeenCalledOnce());
        expect(screen.getByRole('heading', { name: 'Sending endorsement' })).toBeInTheDocument();
        expect(screen.queryByText('Waiting for review')).not.toBeInTheDocument();
        send.resolve('credential:sent');
        expect(await screen.findByText('Waiting for review')).toBeInTheDocument();
    });

    it('resumes a draft only for the exact verified learner and signed child', async () => {
        const credentialId = `urn:learncard:clr-child:sha256:${'a'.repeat(64)}`;
        const learnerDid = 'did:web:network.example.test:users:recipient';
        const request = { uri: 'credential:test', seed: 'request-seed', pin: '1234', credentialId };
        mocks.setCredentialInfo(request);
        mocks.getIssuee.mockReturnValue({
            profileId: 'recipient',
            displayName: 'Recipient',
            did: learnerDid,
        });
        mocks.draftChildRequestId.mockReturnValue(
            getEndorsementRequestId(createEndorsementShareLinkInfo(request))
        );
        render(
            <EndorsementDraftRequestSuccess
                credential={{ id: 'credential:actual-child', name: 'Same title' } as never}
                targetCredential={{ id: credentialId } as never}
                childLearnerDid={learnerDid}
                closeModal={vi.fn()}
                autoSend
            />
        );
        expect(await screen.findByText('Waiting for review')).toBeInTheDocument();
        expect(mocks.sendCredential).toHaveBeenCalledExactlyOnceWith(
            'recipient',
            { id: 'endorsement:test' },
            expect.objectContaining({ credentialId })
        );
    });

    it('does not send a same-title draft under another child request', async () => {
        const credentialId = `urn:learncard:clr-child:sha256:${'b'.repeat(64)}`;
        const learnerDid = 'did:web:network.example.test:users:recipient';
        const request = { uri: 'credential:test', seed: 'request-seed', pin: '1234', credentialId };
        mocks.setCredentialInfo(request);
        mocks.getIssuee.mockReturnValue({
            profileId: 'recipient',
            displayName: 'Recipient',
            did: learnerDid,
        });
        mocks.draftChildRequestId.mockReturnValue(
            getEndorsementRequestId(
                createEndorsementShareLinkInfo({
                    ...request,
                    credentialId: `urn:learncard:clr-child:sha256:${'a'.repeat(64)}`,
                })
            )
        );
        render(
            <EndorsementDraftRequestSuccess
                credential={{ id: 'credential:actual-child', name: 'Same title' } as never}
                targetCredential={{ id: credentialId } as never}
                childLearnerDid={learnerDid}
                closeModal={vi.fn()}
                autoSend
            />
        );
        expect(await screen.findByText('Endorsement Not Sent')).toBeInTheDocument();
        expect(mocks.sendCredential).not.toHaveBeenCalled();
    });

    it('auto-sends an idless display credential against the trusted wrapper', async () => {
        mocks.setCredentialInfo({
            uri: 'credential:test',
            seed: 'request-seed',
            pin: '1234',
        });
        const displayCredential = {
            credentialSubject: {
                id: 'did:example:holder',
                achievement: { name: 'Credential' },
            },
        };
        const targetCredential = {
            id: 'urn:uuid:credential:test',
            issuer: 'urn:sha256:not-the-endorser',
            boostCredential: displayCredential,
        };

        render(
            <EndorsementDraftRequestSuccess
                credential={displayCredential as never}
                targetCredential={targetCredential as never}
                closeModal={vi.fn()}
                autoSend
            />
        );

        await waitFor(() =>
            expect(mocks.endorseCredential).toHaveBeenCalledWith(
                { id: 'urn:uuid:credential:test' },
                expect.anything()
            )
        );
        expect(mocks.sendCredential).toHaveBeenCalledWith(
            expect.anything(),
            { id: 'endorsement:test' },
            expect.objectContaining({
                credentialId: 'urn:uuid:credential:test',
            })
        );
    });
});
