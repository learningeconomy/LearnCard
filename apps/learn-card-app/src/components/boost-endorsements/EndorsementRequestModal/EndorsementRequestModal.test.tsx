import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getEndorsementRequestDigest } from '@learncard/helpers';

const mocks = vi.hoisted(() => {
    const getSentCredentials = vi.fn();
    const readCredential = vi.fn();
    const wallet = { invoke: { getSentCredentials }, read: { get: readCredential } };

    return {
        getSentCredentials,
        readCredential,
        getWallet: vi.fn((): typeof wallet | undefined => wallet),
        wallet,
        currentProfile: vi.fn(),
    };
});

vi.mock('../EndorsementForm/EndorsementForm', () => ({ default: () => null }));
vi.mock('./EndorsementRequestModalFooter', () => ({
    default: ({ isDisabled }: { isDisabled: boolean }) => (
        <button disabled={isDisabled}>Endorse</button>
    ),
}));
vi.mock('./EndorsementSuccessfullRequestModal', () => ({ default: () => null }));
vi.mock('./EndorsementRequestModalSkeletonLoader', () => ({ default: () => null }));
vi.mock('../EndorsementForm/EndorsementFormBoostPreviewCard', () => ({ default: () => null }));
vi.mock('../EndorsementRequestForm/EndorsementDraftRequestSuccess', () => ({
    default: () => <div>Existing endorsement</div>,
}));
vi.mock('../../../config/brandingAssets', () => ({
    useTenantBrandingAssets: () => ({ desktopLoginBgAlt: '' }),
}));
vi.mock('learn-card-base/svgs/EndorsementThumb', () => ({
    EndorsmentThumbWithCircle: () => null,
}));
vi.mock('../../../i18n/TransP', () => ({ TransP: () => null }));
vi.mock('../../../paraglide/messages.js', () => ({
    'endorsement.modal.footer.endorse': () => 'Endorse',
    'endorsement.modal.requestedEndorsement': () => 'Request',
    'endorsement.child.requested': () => 'Request for one item',
    'endorsement.viewRequest.errorOpening': () => 'Could not open request',
    'endorsement.request.draft.tryAgain': () => 'Try Again',
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    walletStore: { use: { wallet: mocks.getWallet } },
}));
vi.mock('learn-card-base/helpers/credentialHelpers', () => ({
    getDefaultCategoryForCredential: () => 'Achievement',
}));
vi.mock('../../../stores/endorsementsRequestStore', () => ({
    endorsementsRequestStore: {
        set: { setEndorsementRequest: vi.fn() },
    },
}));
vi.mock('learn-card-base', () => ({
    ModalTypes: { Right: 'right' },
    UserProfilePicture: () => null,
    getLogger: () => ({ warn: vi.fn() }),
    useDeviceTypeByWidth: () => ({ isDesktop: false }),
    useGetCurrentLCNUser: mocks.currentProfile,
    useGetVCInfo: () => ({
        issuerProfile: undefined,
        issueeProfile: { profileId: 'recipient', displayName: 'Recipient' },
        issueeName: 'Recipient',
        subjectProfileImageElement: null,
        title: 'Credential',
        loading: false,
    }),
    useIsLoggedIn: () => true,
    useModal: () => ({
        newModal: vi.fn(),
        closeModal: vi.fn(),
        closeAllModals: vi.fn(),
    }),
}));

import EndorsementRequestModal from './EndorsementRequestModal';

const credential = { id: 'credential:test' } as never;
const shareLinkInfo =
    'uri=credential%3Atest&seed=request-seed&pin=1234&credentialId=credential%3Atest';

describe('EndorsementRequestModal', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getWallet.mockReturnValue(mocks.wallet);
        mocks.currentProfile.mockReturnValue({
            currentLCNUser: { profileId: 'endorser' },
            currentLCNUserLoading: false,
        });
        mocks.getSentCredentials
            .mockResolvedValueOnce([
                {
                    uri: 'endorsement:pending',
                    from: 'did:example:endorser',
                    sent: new Date(),
                    metadata: {
                        type: 'endorsement',
                        sharedUri: shareLinkInfo,
                        relationship: { type: 'friend', label: 'Friend' },
                    },
                },
            ])
            .mockResolvedValue([]);
        mocks.readCredential.mockResolvedValue({
            description: 'Please endorse this credential',
            credentialSubject: {},
        });
    });

    it('does not refetch a resolved request on rerender', async () => {
        const { rerender } = render(
            <EndorsementRequestModal
                credential={credential}
                targetCredential={credential}
                shareLinkInfo={shareLinkInfo}
            />
        );

        await screen.findByText('Existing endorsement');
        expect(mocks.getSentCredentials).toHaveBeenCalledOnce();

        await act(async () => {
            rerender(
                <EndorsementRequestModal
                    credential={credential}
                    targetCredential={credential}
                    shareLinkInfo={shareLinkInfo}
                />
            );
        });

        expect(mocks.getSentCredentials).toHaveBeenCalledOnce();
        expect(screen.getByText('Existing endorsement')).toBeInTheDocument();
    });

    it('reopens a sent request outside the first 25 deliveries for this recipient', async () => {
        const deliveries = Array.from({ length: 26 }, (_, i) => ({
            uri: `endorsement:${i}`,
            metadata: { type: 'endorsement', sharedUri: shareLinkInfo.replace('1234', String(i)) },
        }));
        const previous = deliveries[25]!;
        mocks.getSentCredentials.mockReset().mockImplementation((to, requestId) => {
            if (to !== 'recipient') return [];
            return deliveries
                .filter(
                    item =>
                        !requestId ||
                        getEndorsementRequestDigest(item.metadata.sharedUri) === requestId
                )
                .slice(0, 25);
        });

        render(
            <EndorsementRequestModal
                credential={credential}
                targetCredential={credential}
                shareLinkInfo={previous.metadata.sharedUri}
            />
        );
        await screen.findByText('Existing endorsement');
        expect(mocks.readCredential).toHaveBeenCalledWith(previous.uri);
        expect(screen.queryByRole('button', { name: 'Endorse' })).not.toBeInTheDocument();
    });

    it('waits for wallet restoration and reopens a pending CLR endorsement', async () => {
        const learnerDid = 'did:web:example.test:users:learner';
        const targetId = `urn:learncard:clr-child:sha256:${'a'.repeat(64)}`;
        const childLink = shareLinkInfo.replace(
            'credentialId=credential%3Atest',
            `credentialId=${targetId}`
        );
        const pending = Promise.withResolvers<unknown[]>();
        mocks.getWallet.mockReturnValue(undefined);
        mocks.getSentCredentials.mockReset().mockReturnValue(pending.promise);
        const request = (
            <EndorsementRequestModal
                credential={credential}
                targetCredential={{ id: targetId } as never}
                shareLinkInfo={childLink}
                childLearnerDid={learnerDid}
            />
        );
        const { rerender } = render(request);
        expect(screen.getByRole('button', { name: 'Endorse' })).toBeDisabled();
        expect(mocks.getSentCredentials).not.toHaveBeenCalled();

        mocks.getWallet.mockReturnValue(mocks.wallet);
        rerender(React.cloneElement(request));
        await waitFor(() =>
            expect(mocks.getSentCredentials).toHaveBeenCalledWith(
                'recipient',
                expect.stringMatching(/^[a-f0-9]{64}$/)
            )
        );
        expect(screen.getByRole('button', { name: 'Endorse' })).toBeDisabled();
        await act(async () => {
            pending.resolve([
                {
                    uri: 'endorsement:pending-child',
                    metadata: { type: 'endorsement', sharedUri: childLink },
                },
            ]);
        });
        await screen.findByText('Existing endorsement');
        expect(mocks.readCredential).toHaveBeenCalledWith('endorsement:pending-child');
        expect(screen.queryByRole('button', { name: 'Endorse' })).not.toBeInTheDocument();
    });

    it('keeps Endorse disabled if a known receipt cannot be read, then retries the lookup', async () => {
        mocks.getSentCredentials.mockReset().mockResolvedValue([
            {
                uri: 'endorsement:unavailable',
                metadata: { type: 'endorsement', sharedUri: shareLinkInfo },
            },
        ]);
        mocks.readCredential.mockRejectedValueOnce(new Error('Offline'));
        render(
            <EndorsementRequestModal
                credential={credential}
                targetCredential={credential}
                shareLinkInfo={shareLinkInfo}
            />
        );
        await screen.findByRole('alert');
        expect(screen.getByRole('button', { name: 'Endorse' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await screen.findByText('Existing endorsement');
    });

    it('does not approve a different credential that reused the same presentation link', async () => {
        mocks.getSentCredentials.mockReset();
        mocks.getSentCredentials.mockResolvedValue([
            {
                uri: 'endorsement:other-credential',
                from: 'did:example:endorser',
                sent: new Date(),
                received: true,
                metadata: {
                    type: 'endorsement',
                    sharedUri:
                        'uri=credential%3Atest&seed=request-seed&pin=1234&credentialId=credential%3Aother',
                    relationship: { type: 'friend', label: 'Friend' },
                },
            },
        ]);

        render(
            <EndorsementRequestModal
                credential={credential}
                targetCredential={credential}
                shareLinkInfo={shareLinkInfo}
            />
        );

        await waitFor(() => expect(mocks.getSentCredentials).toHaveBeenCalledOnce());
        expect(mocks.readCredential).not.toHaveBeenCalled();
        expect(screen.queryByText('Existing endorsement')).not.toBeInTheDocument();
    });
});
