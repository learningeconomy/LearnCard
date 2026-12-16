import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sha256Hex } from '../../helpers/sha256Hex';
import RecognitionPersonalSendPage from './RecognitionPersonalSendPage';

const { createBoost, getProfile, login, newCredential, sendBoost, switchedProfile, walletDid } =
    vi.hoisted(() => ({
        createBoost: vi.fn(),
        getProfile: vi.fn(),
        login: { active: true },
        newCredential: vi.fn(),
        sendBoost: vi.fn(),
        switchedProfile: { did: undefined as string | undefined },
        walletDid: vi.fn(),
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
    useWallet: () => ({
        initWallet: async () => ({
            id: { did: walletDid },
            invoke: { createBoost, getProfile, newCredential },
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
