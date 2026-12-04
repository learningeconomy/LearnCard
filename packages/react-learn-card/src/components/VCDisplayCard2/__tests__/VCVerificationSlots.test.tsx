// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VerificationStatusEnum } from '@learncard/types';
import VCDisplayCard2 from '../VCDisplayCard2';

vi.mock('react-flip-toolkit', () => ({
    Flipper: ({ children }: React.PropsWithChildren) => <>{children}</>,
    Flipped: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));

afterEach(cleanup);

const credential = {
    issuer: 'did:example:issuer',
    issuanceDate: '2026-08-14T00:00:00.000Z',
    credentialSubject: { id: 'did:example:subject', achievement: { name: 'Example' } },
};
const verificationItems = [
    { check: 'Proof', status: VerificationStatusEnum.Failed, message: 'Invalid proof' },
];

describe('credential card verification slots', () => {
    it.each(['badge', 'id', 'certificate', 'award'])(
        'replaces the default %s back-face verification panel',
        displayType => {
            const { rerender } = render(
                <VCDisplayCard2
                    credential={{ ...credential, display: { displayType } } as never}
                    verificationItems={verificationItems}
                    isFrontOverride={false}
                    customBackFaceVerifications={<div>Custom verification panel</div>}
                />
            );
            expect(screen.getByText('Custom verification panel')).toBeTruthy();
            expect(screen.queryByText('Invalid proof')).toBeNull();
            rerender(
                <VCDisplayCard2
                    credential={{ ...credential, display: { displayType } } as never}
                    verificationItems={verificationItems}
                    isFrontOverride={false}
                />
            );
            expect(screen.queryByText('Custom verification panel')).toBeNull();
            expect(screen.getByText('Invalid proof')).toBeTruthy();
        }
    );

    it('replaces ribbon footer verification without replacing its award icon', () => {
        const { container } = render(
            <VCDisplayCard2
                credential={{ ...credential, display: { displayType: 'badge' } } as never}
                verificationItems={verificationItems}
                customFooterVerification={<span>Custom footer verification</span>}
            />
        );
        expect(screen.getByText('Custom footer verification')).toBeTruthy();
        expect(container.querySelector('.vc-footer-status')).toBeNull();
        expect(container.querySelector('.vc-footer-icon svg')).not.toBeNull();
    });
});
