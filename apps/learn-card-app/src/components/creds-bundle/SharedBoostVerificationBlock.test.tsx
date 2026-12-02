import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
    MISSING_BOOST_ID_WARNING,
    VerificationStatusEnum,
    type VC,
    type VerificationItem,
} from '@learncard/types';

import SharedBoostVerificationBlock, {
    SharedBoostVerificationBlockViewMode,
} from './SharedBoostVerificationBlock';

vi.mock('@ionic/react', () => ({
    IonPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    IonHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    IonToolbar: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    IonContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('learn-card-base', () => ({
    useIsLoggedIn: () => false,
    useToast: () => ({ presentToast: vi.fn() }),
    useModal: () => ({ newModal: vi.fn(), closeModal: vi.fn() }),
    ModalTypes: { Center: 'center', FullScreen: 'fullscreen' },
    ToastTypeEnum: { Success: 'success', Error: 'error' },
}));

const standalone: VC = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential', 'OpenBadgeCredential', 'BoostCredential'],
    issuer: 'did:example:issuer',
    credentialSubject: { id: 'did:example:issuer' },
    proof: {
        type: 'DataIntegrityProof',
        proofPurpose: 'assertionMethod',
        verificationMethod: 'did:example:issuer#key',
        proofValue: 'test-proof',
    },
};
const missingAssociation: VerificationItem = {
    status: VerificationStatusEnum.Error,
    check: 'Boost Authenticity',
    message: MISSING_BOOST_ID_WARNING,
};
const proofValid: VerificationItem = {
    status: VerificationStatusEnum.Success,
    check: 'proof',
    message: 'Valid',
};
const modes = [
    SharedBoostVerificationBlockViewMode.full,
    SharedBoostVerificationBlockViewMode.mini,
    SharedBoostVerificationBlockViewMode.modal,
];

const renderBlock = (
    mode: SharedBoostVerificationBlockViewMode,
    items: VerificationItem[],
    verificationCredential: VC = standalone
) =>
    render(
        <SharedBoostVerificationBlock
            mode={mode}
            boost={standalone}
            verificationCredential={verificationCredential}
            verificationItems={items}
            handleCloseModal={() => {}}
        />
    );

describe('shared credential verification', () => {
    it.each(modes)(
        'does not claim overall verification for a missing association in %s mode',
        mode => {
            renderBlock(mode, [missingAssociation, proofValid]);

            expect(screen.getAllByText('Not verified').length).toBeGreaterThan(0);
            expect(screen.queryByText(/^verified$/i)).toBeNull();
            if (mode !== SharedBoostVerificationBlockViewMode.mini) {
                expect(screen.getByText('Authenticity:')).toBeTruthy();
                expect(
                    screen.getByText('This credential has no signed LearnCard Network association.')
                ).toBeTruthy();
                expect(screen.getByText('Valid')).toBeTruthy();
            }
        }
    );

    it.each(modes)('keeps a failed proof worse than the neutral association in %s mode', mode => {
        renderBlock(mode, [
            missingAssociation,
            { status: VerificationStatusEnum.Failed, check: 'proof', details: 'Invalid' },
        ]);

        expect(screen.getAllByText(/failed/i).length).toBeGreaterThan(0);
        expect(screen.queryByText(/^verified$/i)).toBeNull();
    });

    it.each(modes)('keeps unrelated errors worse than the neutral association in %s mode', mode => {
        renderBlock(mode, [
            missingAssociation,
            { status: VerificationStatusEnum.Error, check: 'status', message: 'Unavailable' },
            proofValid,
        ]);

        expect(screen.getAllByText(/error/i).length).toBeGreaterThan(0);
        expect(screen.queryByText(/^verified$/i)).toBeNull();
    });

    it.each([
        { ...standalone, boostId: '' },
        {
            ...standalone,
            type: ['VerifiableCredential', 'CertifiedBoostCredential'],
            boostCredential: standalone,
        },
    ])('preserves the error for a wrapper or malformed association', credential => {
        renderBlock(
            SharedBoostVerificationBlockViewMode.full,
            [missingAssociation, proofValid],
            credential
        );

        expect(screen.getAllByText(/error/i).length).toBeGreaterThan(0);
        expect(screen.getByText(MISSING_BOOST_ID_WARNING)).toBeTruthy();
        expect(screen.queryByText('Not verified')).toBeNull();
    });

    it('renders a valid proof row without changing the original warning', () => {
        const { container } = renderBlock(SharedBoostVerificationBlockViewMode.full, [
            missingAssociation,
            proofValid,
        ]);
        const proof = screen.getByText('Valid').closest('div');
        expect(proof).toBeTruthy();
        expect(within(proof!).getByText('Success')).toBeTruthy();
        expect(missingAssociation.message).toBe(MISSING_BOOST_ID_WARNING);
        expect(container.textContent).not.toContain(MISSING_BOOST_ID_WARNING);
    });
});
