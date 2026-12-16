import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    readCredential: vi.fn(),
    useGetCredentialWithEdits: vi.fn(() => ({ credentialWithEdits: undefined })),
    verifyCredential: vi.fn(),
    verifyChild: vi.fn(),
    footer: vi.fn(),
}));

vi.mock('react-router', () => ({ useLocation: () => ({}) }));
vi.mock('learn-card-base/ui/overlays/useAppAlert', () => ({ useAppAlert: () => [vi.fn()] }));
vi.mock('learn-card-base', () => ({
    getLogger: () => ({ info: vi.fn(), warn: vi.fn() }),
    useGetCredentialWithEdits: mocks.useGetCredentialWithEdits,
}));
vi.mock('learn-card-base/helpers/credentialHelpers', () => ({
    getDefaultCategoryForCredential: () => 'Achievement',
    unwrapBoostCredential: (credential: unknown) => credential,
}));
vi.mock('learn-card-base/helpers/walletHelpers', () => ({
    getBespokeLearnCard: async () => ({
        read: { get: mocks.readCredential },
        invoke: { verifyCredential: mocks.verifyCredential },
    }),
}));
vi.mock('./clrChildInvitation', () => ({ verifyClrChildInvitation: mocks.verifyChild }));
vi.mock('../../clr-renderer/clrChildEndorsementTarget', () => ({
    isClrChildEndorsementTargetId: (id: unknown) =>
        typeof id === 'string' && /^urn:learncard:clr-child:sha256:[a-f0-9]{64}$/.test(id),
}));
vi.mock('../EndorsementForm/EndorsementFormHeader', () => ({ default: () => null }));
vi.mock('../EndorsementsList/EndorsementReviewFooter', () => ({
    default: (props: unknown) => {
        mocks.footer(props);
        return null;
    },
}));
vi.mock('../EndorsementsList/EndorsementFullView', () => ({ default: () => null }));
vi.mock('../EndorsementForm/EndorsementFormBoostPreviewCard', () => ({ default: () => null }));
vi.mock('../boost-endorsement.helpers', () => ({
    EndorsementModeEnum: { Review: 'review' },
}));
vi.mock('../../../paraglide/messages.js', () => ({
    'common.cancel': () => 'Cancel',
    'endorsement.viewRequest.errorOpening': () => 'Unable to open endorsement',
    'endorsement.viewRequest.ok': () => 'OK',
}));

import ViewEndorsementRequest from './ViewEndorsementRequest';

const storageUri = 'ceramic://encrypted-presentation';
const credential = { id: 'urn:uuid:credential', boostId: 'urn:boost:test' };

describe('ViewEndorsementRequest', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.readCredential.mockResolvedValue({ verifiableCredential: credential });
        mocks.verifyCredential.mockResolvedValue([]);
        mocks.verifyChild.mockResolvedValue(undefined);
    });

    it('does not pass the encrypted presentation URI as a Boost edit fallback', async () => {
        render(
            <ViewEndorsementRequest sharedLink={{ uri: storageUri, seed: 'seed', pin: '1234' }} />
        );

        await waitFor(() =>
            expect(mocks.useGetCredentialWithEdits).toHaveBeenCalledWith(credential)
        );
        expect(
            mocks.useGetCredentialWithEdits.mock.calls.every(arguments_ => arguments_.length === 1)
        ).toBe(true);
    });

    it('fails closed when a signed child subject has missing request metadata', async () => {
        const target = `urn:learncard:clr-child:sha256:${'a'.repeat(64)}`;
        const onVerifiedChildTarget = vi.fn();
        render(
            <ViewEndorsementRequest
                sharedLink={{ uri: storageUri, seed: 'seed', pin: '1234' }}
                endorsementVC={{ credentialSubject: [{ id: target }] } as never}
                onVerifiedChildTarget={onVerifiedChildTarget}
            />
        );
        await waitFor(() => expect(mocks.verifyChild).toHaveBeenCalled());
        expect(mocks.footer).toHaveBeenLastCalledWith(
            expect.objectContaining({
                isApprovalUnavailable: true,
                showDeleteButton: false,
            })
        );
        expect(onVerifiedChildTarget).not.toHaveBeenCalledWith(
            expect.objectContaining({ id: target })
        );
    });
});
