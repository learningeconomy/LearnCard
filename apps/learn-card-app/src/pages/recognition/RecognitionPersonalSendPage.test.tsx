import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sha256Hex } from '../../helpers/sha256Hex';
import RecognitionPersonalSendPage from './RecognitionPersonalSendPage';

const {
    createBoost,
    getProfile,
    login,
    newCredential,
    sendBoost,
    switchedProfile,
    openEmail,
    confirmEmail,
    getPrimary,
    getRegistered,
    setUp,
    walletDid,
} = vi.hoisted(() => ({
    createBoost: vi.fn(),
    getProfile: vi.fn(),
    login: { active: true },
    newCredential: vi.fn(),
    sendBoost: vi.fn(),
    openEmail: vi.fn(),
    confirmEmail: vi.fn(),
    getPrimary: vi.fn(),
    getRegistered: vi.fn(),
    setUp: vi.fn(),
    walletDid: vi.fn(),
    switchedProfile: { did: undefined as string | undefined },
}));

vi.mock('learn-card-base', () => ({
    BoostCategoryOptionsEnum: { socialBadge: 'Social Badge' },
    currentUserStore: {
        get: { currentUser: () => ({ uid: 'account' }) },
        useTracked: { currentUser: () => ({ uid: 'account' }) },
    },
    switchedProfileStore: {
        get: { switchedDid: () => switchedProfile.did },
        use: { switchedDid: () => switchedProfile.did },
    },
    useIsLoggedIn: () => login.active,
    useSigningAuthority: () => ({ getRegisteredSigningAuthority: setUp }),
    useWallet: () => ({
        initWallet: async () => ({
            id: { did: walletDid },
            invoke: {
                createBoost,
                getProfile,
                newCredential,
                getPrimaryRegisteredSigningAuthority: getPrimary,
                getRegisteredSigningAuthorities: getRegistered,
                getLCNClient: () => ({
                    recognitionOAuth: {
                        openPersonalEmailProposal: { mutate: openEmail },
                        confirmPersonalEmailProposal: { mutate: confirmEmail },
                    },
                }),
            },
        }),
    }),
}));

vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: {
        get: { networkUrl: () => 'http://localhost:4000/trpc' },
        use: { networkUrl: () => 'http://localhost:4000/trpc' },
    },
}));

vi.mock('../../components/boost/boostHelpers', () => ({ addBoostSomeone: sendBoost }));

const sender = { profileId: 'alice', displayName: 'Alice', did: 'did:web:test:alice' };
const recipient = { profileId: 'taylor', displayName: 'Taylor', did: 'did:web:test:taylor' };
const senderController = 'did:key:z6Mkriver';
const proposalId = '29cb50f1-7b3f-4bfd-9089-9934909ea024';
const makeProposal = (overrides: Record<string, unknown> = {}) => ({
    proposalId,
    senderProfileId: 'alice',
    senderFingerprint: sha256Hex(JSON.stringify([proposalId, senderController])),
    recipientProfileId: 'taylor',
    name: 'Post-Quantum Cryptography Guide',
    description: 'Thanks for helping me understand post-quantum cryptography.',
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    ...overrides,
});

const proposalHash = (proposal = makeProposal()) =>
    '#proposal=' + Buffer.from(JSON.stringify(proposal), 'utf8').toString('base64url');

const emailEnvelope = 'protected..iv.ciphertext.tag';
const emailHash = '#emailProposal=' + emailEnvelope;
const recipientEmail = 'taylor@example.com';

const LoginLocation = () => {
    const { pathname, search, hash } = useLocation();
    return <output>{pathname + search + hash}</output>;
};

const openSend = (hash = proposalHash()) =>
    render(
        <MemoryRouter initialEntries={['/recognition/send' + hash]}>
            <Routes>
                <Route path="/recognition/send" element={<RecognitionPersonalSendPage />} />
                <Route path="/wallet" element={<h1>Wallet home</h1>} />
                <Route path="/login" element={<LoginLocation />} />
            </Routes>
        </MemoryRouter>
    );

describe('personal Recognition badge send', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        window.localStorage.clear();
        window.sessionStorage.clear();
        login.active = true;
        switchedProfile.did = undefined;
        walletDid.mockReturnValue(senderController);
        getProfile.mockImplementation(async (profileId?: string) =>
            profileId === 'taylor' ? recipient : profileId ? undefined : sender
        );
        newCredential.mockReturnValue({ name: 'Post-Quantum Cryptography Guide' });
        createBoost.mockResolvedValue('boost-uri');
        sendBoost.mockResolvedValue('sent-boost-uri');
        const {
            recipientProfileId: _profile,
            senderFingerprint: _fingerprint,
            ...base
        } = makeProposal();
        openEmail.mockResolvedValue({ ...base, recipientEmail });
        getPrimary.mockResolvedValue({ signingAuthority: { endpoint: 'https://signer.test' } });
        getRegistered.mockResolvedValue([]);
        confirmEmail.mockResolvedValue({ status: 'emailPending' });
    });

    it('shows the exact email and sends an inbox claim only after a single confirmation', async () => {
        const view = openSend(emailHash);
        const button = await screen.findByRole('button', { name: 'Send badge by email' });
        expect(openEmail).toHaveBeenCalledWith({ envelope: emailEnvelope }, expect.anything());
        expect(screen.getByText(recipientEmail)).toBeVisible();
        expect(screen.getByText('Sends from you')).toBeVisible();
        expect(getProfile).not.toHaveBeenCalledWith(recipientEmail);
        expect(confirmEmail).not.toHaveBeenCalled();
        expect(getPrimary).not.toHaveBeenCalled();

        fireEvent.click(button);
        fireEvent.click(button);
        await screen.findByText(/Claim email requested/);
        expect(confirmEmail).toHaveBeenCalledExactlyOnceWith({ envelope: emailEnvelope });
        expect(createBoost).not.toHaveBeenCalled();
        expect(sendBoost).not.toHaveBeenCalled();
        expect(setUp).not.toHaveBeenCalled();
        view.unmount();
        openSend(emailHash);
        await screen.findByText(/Claim email requested/);
        expect(confirmEmail).toHaveBeenCalledTimes(1);
    });

    it('can retry the same email proposal after an interrupted request', async () => {
        confirmEmail.mockRejectedValueOnce(new Error('request interrupted'));
        openSend(emailHash);
        fireEvent.click(await screen.findByRole('button', { name: 'Send badge by email' }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'You can safely retry the same badge.'
        );
        expect(window.localStorage.length).toBe(0);
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));

        await screen.findByText(/Claim email requested/);
        expect(confirmEmail.mock.calls).toEqual([
            [{ envelope: emailEnvelope }],
            [{ envelope: emailEnvelope }],
        ]);
    });

    it('shows the daily email limit without offering an immediate retry', async () => {
        confirmEmail.mockRejectedValueOnce({ data: { code: 'TOO_MANY_REQUESTS' } });
        openSend(emailHash);
        fireEvent.click(await screen.findByRole('button', { name: 'Send badge by email' }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'You’ve reached your daily limit for sending badges by email.'
        );
        expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Send badge by email' })
        ).not.toBeInTheDocument();
        expect(confirmEmail).toHaveBeenCalledExactlyOnceWith({ envelope: emailEnvelope });
        expect(window.localStorage.length).toBe(0);
    });

    it('reopens an email confirmation after an older wallet recorded a started marker', async () => {
        window.localStorage.setItem(
            JSON.stringify(['recognition:personal-send', 'http://localhost:4000/trpc', proposalId]),
            'started'
        );
        openSend(emailHash);
        expect(confirmEmail).not.toHaveBeenCalled();
        fireEvent.click(await screen.findByRole('button', { name: 'Send badge by email' }));
        await screen.findByText(/Claim email requested/);
        expect(confirmEmail).toHaveBeenCalledExactlyOnceWith({ envelope: emailEnvelope });
    });

    it('sets up the first signing authority only when the sender confirms', async () => {
        getPrimary.mockResolvedValueOnce(undefined);
        openSend(emailHash);
        const button = await screen.findByRole('button', { name: 'Send badge by email' });
        expect(screen.getByText(/sets up LearnCard’s service as your default/)).toBeVisible();
        expect(setUp).not.toHaveBeenCalled();
        fireEvent.click(button);
        await screen.findByText(/Claim email requested/);
        expect(setUp).toHaveBeenCalledTimes(1);
        expect(confirmEmail).toHaveBeenCalledTimes(1);
    });

    it('keeps an email proposal reopenable when the wallet changes during signer setup', async () => {
        getPrimary.mockResolvedValueOnce(undefined);
        setUp.mockImplementationOnce(async () => {
            switchedProfile.did = 'did:web:test:managed';
        });
        const view = openSend(emailHash);
        fireEvent.click(await screen.findByRole('button', { name: 'Send badge by email' }));
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'This badge proposal is unavailable.'
        );
        expect(setUp).toHaveBeenCalledTimes(1);
        expect(confirmEmail).not.toHaveBeenCalled();

        view.unmount();
        switchedProfile.did = undefined;
        openSend(emailHash);
        fireEvent.click(await screen.findByRole('button', { name: 'Send badge by email' }));
        await screen.findByText(/Claim email requested/);
        expect(confirmEmail).toHaveBeenCalledTimes(1);
    });

    it('preserves existing signing settings when there is no primary signing authority', async () => {
        getPrimary.mockResolvedValue(undefined);
        getRegistered.mockResolvedValue([{}]);
        openSend(emailHash);
        fireEvent.click(await screen.findByRole('button', { name: 'Send badge by email' }));
        expect(await screen.findByRole('alert')).toHaveTextContent(/primary signing authority/);
        expect(setUp).not.toHaveBeenCalled();
        expect(confirmEmail).not.toHaveBeenCalled();
    });

    it('handles email offers the network delivered to an existing verified account', async () => {
        confirmEmail.mockResolvedValue({ status: 'sent' });
        openSend(emailHash);
        fireEvent.click(await screen.findByRole('button', { name: 'Send badge by email' }));
        expect(await screen.findByRole('status')).toHaveTextContent(
            'Badge sent. The recipient can accept it in LearnCard.'
        );
        expect(screen.queryByText(/Claim email requested/)).not.toBeInTheDocument();
    });

    it('does not unlock the email or allow sending when the authenticated lookup fails', async () => {
        openEmail.mockRejectedValue(new Error('invalid proposal'));
        openSend(emailHash);
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'This badge proposal is unavailable.'
        );
        expect(screen.queryByText(recipientEmail)).not.toBeInTheDocument();
        expect(confirmEmail).not.toHaveBeenCalled();
    });

    it('shows the active issuer and recipient and sends once after confirmation', async () => {
        const view = openSend();
        const send = await screen.findByRole('button', { name: 'Send badge' });
        expect(screen.getByText('Sends from you')).toBeVisible();
        expect(screen.getByText('The badge will show you as the issuer.')).toBeVisible();
        expect(screen.getByText('@alice')).toBeVisible();
        expect(screen.getByText('@taylor')).toBeVisible();
        expect(screen.getByText('Post-Quantum Cryptography Guide')).toBeVisible();
        expect(createBoost).not.toHaveBeenCalled();
        expect(sendBoost).not.toHaveBeenCalled();

        fireEvent.click(send);
        fireEvent.click(send);
        const sent = 'Badge sent. The recipient can accept it in LearnCard.';
        expect(await screen.findByText(sent)).toBeVisible();
        expect(newCredential).toHaveBeenCalledWith(
            expect.objectContaining({ subject: sender.did })
        );
        expect(createBoost).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'Post-Quantum Cryptography Guide' }),
            expect.objectContaining({ category: 'Social Badge', status: 'LIVE' })
        );
        expect(sendBoost).toHaveBeenCalledWith(expect.anything(), 'taylor', 'boost-uri');

        view.unmount();
        openSend();
        expect(await screen.findByText(sent)).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Send badge' })).not.toBeInTheDocument();
        expect(createBoost).toHaveBeenCalledTimes(1);
        expect(sendBoost).toHaveBeenCalledTimes(1);
    });

    it('blocks a different signed-in wallet before showing a confirmation', async () => {
        getProfile.mockResolvedValueOnce({ ...sender, profileId: 'other' });
        openSend();
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'This badge proposal is unavailable.'
        );
        expect(screen.queryByRole('button', { name: 'Send badge' })).not.toBeInTheDocument();
        expect(getProfile).toHaveBeenCalledTimes(1);
        expect(createBoost).not.toHaveBeenCalled();
        expect(sendBoost).not.toHaveBeenCalled();
    });

    it('requires the original wallet even when the current account has the same handle', async () => {
        walletDid.mockReturnValue('did:key:z6Mkreassigned');
        openSend();
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'This badge proposal is unavailable.'
        );
        expect(screen.queryByRole('button', { name: 'Send badge' })).not.toBeInTheDocument();
        expect(createBoost).not.toHaveBeenCalled();
        expect(sendBoost).not.toHaveBeenCalled();
    });

    it('blocks review while a managed profile is active', () => {
        switchedProfile.did = 'did:web:test:managed';
        openSend();
        expect(screen.getByRole('alert')).toHaveTextContent('This badge proposal is unavailable.');
        expect(getProfile).not.toHaveBeenCalled();
    });

    it('checks the recipient again and stops when the account is unavailable', async () => {
        openSend();
        const send = await screen.findByRole('button', { name: 'Send badge' });
        getProfile.mockResolvedValueOnce(sender).mockResolvedValueOnce(undefined);
        fireEvent.click(send);
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'This badge proposal is unavailable.'
        );
        expect(createBoost).not.toHaveBeenCalled();
        expect(sendBoost).not.toHaveBeenCalled();
    });

    it.each([{ type: 'organization' }, { isServiceProfile: true }])(
        'blocks sending to a non-person profile %o',
        async profile => {
            getProfile
                .mockResolvedValueOnce(sender)
                .mockResolvedValueOnce({ ...recipient, ...profile });
            openSend();
            expect(await screen.findByRole('alert')).toHaveTextContent(
                'This badge proposal is unavailable.'
            );
            expect(screen.queryByRole('button', { name: 'Send badge' })).not.toBeInTheDocument();
            expect(createBoost).not.toHaveBeenCalled();
        }
    );

    it('does not send again after an uncertain response', async () => {
        sendBoost.mockRejectedValueOnce(new Error('request interrupted'));
        const view = openSend();
        fireEvent.click(await screen.findByRole('button', { name: 'Send badge' }));
        const message = 'We couldn’t confirm whether the badge was sent.';
        expect(await screen.findByRole('alert')).toHaveTextContent(message);

        view.unmount();
        openSend();
        expect(await screen.findByRole('alert')).toHaveTextContent(message);
        expect(screen.queryByRole('button', { name: 'Send badge' })).not.toBeInTheDocument();
        expect(createBoost).toHaveBeenCalledTimes(1);
        expect(sendBoost).toHaveBeenCalledTimes(1);
    });

    it('allows reopening after badge creation fails before any delivery attempt', async () => {
        createBoost.mockRejectedValueOnce(new Error('badge creation failed'));
        const view = openSend();
        fireEvent.click(await screen.findByRole('button', { name: 'Send badge' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t start this send.');
        expect(sendBoost).not.toHaveBeenCalled();

        view.unmount();
        openSend();
        fireEvent.click(await screen.findByRole('button', { name: 'Send badge' }));
        expect(await screen.findByRole('status')).toHaveTextContent('Badge sent.');
        expect(createBoost).toHaveBeenCalledTimes(2);
        expect(sendBoost).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'taylor', 'boost-uri');
    });

    it('rejects malformed proposals and allows valid proposals to be canceled without sending', async () => {
        const invalid = openSend('#proposal=broken');
        expect(screen.getByRole('alert')).toHaveTextContent('This badge proposal is unavailable.');
        expect(getProfile).not.toHaveBeenCalled();
        invalid.unmount();

        openSend();
        fireEvent.click(await screen.findByRole('link', { name: 'Cancel' }));
        expect(await screen.findByRole('heading', { name: 'Wallet home' })).toBeVisible();
        expect(createBoost).not.toHaveBeenCalled();
        expect(sendBoost).not.toHaveBeenCalled();
    });

    it('resumes a signed-out review without exposing the proposal in the login URL', async () => {
        login.active = false;
        const view = openSend();
        await waitFor(() =>
            expect(screen.getByText('/login?redirectTo=%2Frecognition%2Fsend')).toBeVisible()
        );
        expect(getProfile).not.toHaveBeenCalled();

        view.unmount();
        login.active = true;
        openSend('');
        expect(await screen.findByRole('button', { name: 'Send badge' })).toBeVisible();
        expect(createBoost).not.toHaveBeenCalled();
        expect(sendBoost).not.toHaveBeenCalled();
    });
});
