import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { VerificationStatusEnum, type VC, type VerificationItem } from '@learncard/types';

import VerificationsBox from './VerificationsBox';

vi.mock('../../../../theme/hooks/useTheme', () => ({ default: () => ({}) }));
vi.mock('learn-card-base', () => ({ capitalize: (value: string) => value }));
vi.mock('../../../../components/creds-bundle/SharedBoostVerificationBlock', () => ({
    getColorForVerificationStatus: () => '#18224E',
}));

const standaloneCredential: VC = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential', 'BoostCredential'],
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
    check: 'Boost Authenticity',
    status: VerificationStatusEnum.Error,
    message: 'Boost Authenticity could not be verified: Boost ID metadata is missing.',
};

describe('Boost authenticity in the wallet verification panel', () => {
    it('explains the missing association separately from a valid proof', () => {
        render(
            <VerificationsBox
                verificationCredential={standaloneCredential}
                verificationItems={[
                    missingAssociation,
                    { check: 'proof', status: VerificationStatusEnum.Success, message: 'Valid' },
                ]}
            />
        );

        expect(screen.getByText('Not verified')).toBeTruthy();
        expect(screen.queryByText(/^(Boost )?Authenticity:$/)).toBeNull();
        expect(
            screen.getByText('This credential has no signed LearnCard Network association.')
        ).toBeTruthy();
        expect(screen.getByText('Proof:')).toBeTruthy();
        expect(screen.getByText('Valid')).toBeTruthy();
        expect(screen.queryByText('Error')).toBeNull();
    });

    it.each([
        { ...standaloneCredential, boostId: '' },
        {
            ...standaloneCredential,
            type: ['VerifiableCredential', 'CertifiedBoostCredential'],
            boostCredential: standaloneCredential,
        },
    ])('keeps the warning when the credential carries Boost association data', credential => {
        render(
            <VerificationsBox
                verificationCredential={credential}
                verificationItems={[missingAssociation]}
            />
        );

        expect(screen.getByText('Error')).toBeTruthy();
        expect(screen.getByText(missingAssociation.message!)).toBeTruthy();
        expect(screen.queryByText('Not verified')).toBeNull();
    });

    it('keeps an invalid proof visible alongside a missing association', () => {
        render(
            <VerificationsBox
                verificationCredential={standaloneCredential}
                verificationItems={[
                    missingAssociation,
                    { check: 'proof', status: VerificationStatusEnum.Failed, details: 'Invalid' },
                ]}
            />
        );

        expect(screen.getByText('Not verified')).toBeTruthy();
        expect(screen.getByText('Failed')).toBeTruthy();
        expect(screen.getByText('Invalid')).toBeTruthy();
    });
});
