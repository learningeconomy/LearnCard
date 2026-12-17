import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import RecognitionConnectPage, { validatedRecognitionRedirect } from './RecognitionConnectPage';

const mocks = vi.hoisted(() => {
    const getConsent = vi.fn();
    const listBadges = vi.fn();
    const decide = vi.fn();
    const wallet = {
        invoke: {
            getPrimaryRegisteredSigningAuthority: vi.fn(),
            getRegisteredSigningAuthorities: vi.fn(),
            getLCNClient: vi.fn(() => ({
                recognitionOAuth: {
                    getConsent: { query: getConsent },
                    listBadges: { query: listBadges },
                    decide: { mutate: decide },
                },
            })),
        },
    };
    return {
        getConsent,
        listBadges,
        decide,
        wallet,
        activeWallet: wallet,
        switchedDid: undefined as string | undefined,
        profileTag: 'present' as 'present' | 'absent' | 'loading',
        setUpProfile: vi.fn(),
        switchToParent: vi.fn(),
        registerSigner: vi.fn(),
    };
});
const { getConsent, listBadges, decide } = mocks;

vi.mock('learn-card-base', () => ({
    currentUserStore: {
        useTracked: { currentUser: () => ({ uid: 'account' }) },
        get: { currentUser: () => ({ uid: 'account' }) },
    },
    switchedProfileStore: {
        use: { switchedDid: () => mocks.switchedDid },
        get: { switchedDid: () => mocks.switchedDid },
    },
    walletStore: {
        use: { wallet: () => mocks.wallet },
        get: { wallet: () => mocks.activeWallet },
    },
    useAuthGateState: () => ({ tag: 'ready', profile: { tag: mocks.profileTag } }),
    useGetProfile: () => ({
        status: 'success',
        data: mocks.profileTag === 'present' ? { profileId: 'owner' } : null,
        refetch: vi.fn(),
    }),
    shouldPromptProfileOnboarding: () => mocks.profileTag === 'absent',
    useSwitchProfile: () => ({
        handleSwitchBackToParentAccount: mocks.switchToParent,
        isSwitching: false,
    }),
}));
vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: {
        use: { networkUrl: () => 'https://network.example.test/trpc' },
        get: { networkUrl: () => 'https://network.example.test/trpc' },
    },
}));
vi.mock('learn-card-base/hooks/useSigningAuthority', () => ({
    useSigningAuthority: () => ({ getRegisteredSigningAuthority: mocks.registerSigner }),
}));
vi.mock('../../components/network-prompts/hooks/useJoinLCNetworkModal', () => ({
    default: () => ({ handlePresentJoinNetworkModal: mocks.setUpProfile }),
}));

const request = 'a'.repeat(43);
const path = `/recognition/connect?request=${request}`;
const organizations = [
    { profileId: 'engineering', displayName: 'Engineering' },
    { profileId: 'design', displayName: 'Design' },
];

const sessionAward = {
    organizationName: 'Example Learning',
    badgeName: 'Field Investigator',
    enrollmentId: 'a'.repeat(64),
};

const sessionDesign = {
    organizationName: 'Fossil Field Lab',
    weeklyLimit: 3,
    enrollmentId: 'b'.repeat(64),
};

const route = (url = path) => (
    <MemoryRouter initialEntries={[url]}>
        <RecognitionConnectPage />
    </MemoryRouter>
);
const show = (url = path) => render(route(url));

const choose = (name: string, value: string) =>
    fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });

describe('Recognition connection consent', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.switchedDid = undefined;
        mocks.profileTag = 'present';
        mocks.activeWallet = mocks.wallet;
        mocks.switchToParent.mockImplementation(async () => {
            mocks.switchedDid = undefined;
        });
        getConsent
            .mockReset()
            .mockResolvedValue({ clientName: 'ChatGPT', actorProfileId: 'owner', organizations });
        listBadges.mockReset().mockResolvedValue({
            badges: [{ boostId: 'engineering-badge', name: 'Reliability' }],
        });
        decide.mockReset();
    });

    it('shows the draft-only consent and sends the exact selection with the active primary account', async () => {
        // Leave the RPC pending so the test can assert the payload without navigating away.
        decide.mockReturnValue(new Promise(() => undefined));
        show();

        expect(await screen.findByText(/ChatGPT can draft nominations/)).toHaveTextContent(
            /A person still reviews and approves/
        );
        expect(screen.getByRole('button', { name: 'Allow' })).toBeDisabled();
        expect(
            screen.queryByRole('button', { name: 'Allow badge offers' })
        ).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Allow badge creation and offers' })
        ).not.toBeInTheDocument();
        expect(listBadges).not.toHaveBeenCalled();
        choose('Organization', 'engineering');
        await screen.findByRole('option', { name: 'Reliability' });
        expect(listBadges).toHaveBeenCalledWith(
            { request, organizationId: 'engineering' },
            expect.objectContaining({ signal: expect.any(AbortSignal) })
        );
        choose('Badge', 'engineering-badge');
        fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
        await waitFor(() =>
            expect(decide).toHaveBeenCalledWith(
                {
                    request,
                    selection: { organizationId: 'engineering', boostId: 'engineering-badge' },
                },
                expect.objectContaining({ signal: expect.any(AbortSignal) })
            )
        );
    });

    it('asks the learner to explicitly allow offers for the enrolled badge', async () => {
        getConsent.mockResolvedValue({
            clientName: 'ChatGPT',
            actorProfileId: 'owner',
            organizations: [],
            sessionAward,
        });
        decide.mockReturnValue(new Promise(() => undefined));
        show();

        const allow = await screen.findByRole('button', { name: 'Allow badge offers' });
        expect(screen.getByText(/ChatGPT can offer you/)).toHaveTextContent(
            /Field Investigator.*Example Learning.*You choose whether to claim it/
        );
        expect(screen.queryByText(/No organizations are available/)).not.toBeInTheDocument();
        expect(screen.queryByRole('combobox', { name: 'Organization' })).not.toBeInTheDocument();
        expect(decide).not.toHaveBeenCalled();

        fireEvent.click(allow);
        expect(decide).toHaveBeenCalledExactlyOnceWith(
            { request, sessionAward: sessionAward.enrollmentId },
            expect.objectContaining({ signal: expect.any(AbortSignal) })
        );
        expect(screen.getByRole('button', { name: 'Don’t allow' })).toBeDisabled();
    });

    it('asks the learner to explicitly allow new badge designs and offers up to the provider limit', async () => {
        getConsent.mockResolvedValue({
            clientName: 'ChatGPT',
            actorProfileId: 'owner',
            organizations: [],
            sessionDesign,
        });
        decide.mockReturnValue(new Promise(() => undefined));
        show();

        const allow = await screen.findByRole('button', {
            name: 'Allow badge creation and offers',
        });
        expect(screen.getByText('Chat app').nextElementSibling).toHaveTextContent('ChatGPT');
        expect(screen.getByText('Badge issuer').nextElementSibling).toHaveTextContent(
            'Fossil Field Lab'
        );
        const description = screen.getByText(/The chat app can create badges/);
        expect(description).toHaveTextContent(
            'create badges from this issuer and offer them to you when you demonstrate a skill in chat'
        );
        expect(description).toHaveTextContent(
            'It sends LearnCard a short summary of what you demonstrated, which LearnCard keeps with the offer.'
        );
        expect(description).toHaveTextContent('You choose whether to claim each badge.');
        expect(
            screen.getByText('Your weekly badge offer limit').nextElementSibling
        ).toHaveTextContent('3');
        expect(screen.queryByText(/No organizations are available/)).not.toBeInTheDocument();
        expect(screen.queryByRole('combobox', { name: 'Organization' })).not.toBeInTheDocument();
        expect(decide).not.toHaveBeenCalled();

        fireEvent.click(allow);
        expect(decide).toHaveBeenCalledExactlyOnceWith(
            { request, sessionDesign: sessionDesign.enrollmentId },
            expect.objectContaining({ signal: expect.any(AbortSignal) })
        );
        expect(screen.getByRole('button', { name: 'Don’t allow' })).toBeDisabled();
    });

    it('keeps new designs, existing badge offers, and organization nominations independent', async () => {
        getConsent.mockResolvedValue({
            clientName: 'ChatGPT',
            actorProfileId: 'owner',
            organizations,
            sessionAward,
            sessionDesign,
        });
        decide.mockReturnValue(new Promise(() => undefined));
        show();

        expect(await screen.findByRole('button', { name: 'Allow badge offers' })).toBeEnabled();
        expect(
            screen.getByRole('button', { name: 'Allow badge creation and offers' })
        ).toBeEnabled();
        const allowDrafts = screen.getByRole('button', { name: 'Allow draft nominations' });
        expect(allowDrafts).toBeDisabled();
        choose('Organization', 'engineering');
        await screen.findByRole('option', { name: 'Reliability' });
        choose('Badge', 'engineering-badge');
        fireEvent.click(allowDrafts);

        expect(decide).toHaveBeenCalledExactlyOnceWith(
            { request, selection: { organizationId: 'engineering', boostId: 'engineering-badge' } },
            expect.objectContaining({ signal: expect.any(AbortSignal) })
        );
        expect(screen.getByRole('button', { name: 'Allow badge offers' })).toBeDisabled();
        expect(
            screen.getByRole('button', { name: 'Allow badge creation and offers' })
        ).toBeDisabled();
    });

    it('clears the badge selection when the organization changes', async () => {
        show();
        await screen.findByRole('option', { name: 'Engineering (@engineering)' });
        choose('Organization', 'engineering');
        await screen.findByRole('option', { name: 'Reliability' });
        choose('Badge', 'engineering-badge');
        expect(screen.getByRole('button', { name: 'Allow' })).toBeEnabled();

        listBadges.mockResolvedValue({ badges: [] });
        choose('Organization', 'design');
        await screen.findByText(/no published badges available/);
        expect(screen.getByRole('button', { name: 'Allow' })).toBeDisabled();
        expect(decide).not.toHaveBeenCalled();
    });

    it('connects personal badges without an organization or a badge template', async () => {
        getConsent.mockResolvedValue({
            clientName: 'ChatGPT',
            actorProfileId: 'owner',
            organizations: [],
            personalSendAvailable: true,
        });
        decide.mockReturnValue(new Promise(() => undefined));
        show();

        expect(await screen.findByRole('heading', { name: 'Sends from you' })).toBeInTheDocument();
        expect(screen.getByText(/review and confirm each send in LearnCard/)).toBeInTheDocument();
        expect(screen.queryByRole('combobox', { name: 'Organization' })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Connect personal badges' }));

        expect(decide).toHaveBeenCalledExactlyOnceWith(
            { request, personalSend: true },
            expect.objectContaining({ signal: expect.any(AbortSignal) })
        );
        expect(listBadges).not.toHaveBeenCalled();
    });

    it('sets up a signer after chat-send consent and then completes the same OAuth connection', async () => {
        getConsent.mockResolvedValue({
            clientName: 'ChatGPT',
            actorProfileId: 'owner',
            organizations: [],
            personalSendAvailable: true,
            personalSendInChatAvailable: true,
        });
        mocks.wallet.invoke.getPrimaryRegisteredSigningAuthority.mockResolvedValue(undefined);
        mocks.wallet.invoke.getRegisteredSigningAuthorities.mockResolvedValue([]);
        mocks.registerSigner.mockResolvedValue({});
        decide.mockReturnValue(new Promise(() => undefined));
        show();

        const connect = await screen.findByRole('button', { name: 'Connect badge sending' });
        expect(screen.getByText(/confirm each send in chat/)).toBeInTheDocument();
        expect(mocks.registerSigner).not.toHaveBeenCalled();
        fireEvent.click(connect);

        await waitFor(() =>
            expect(decide).toHaveBeenCalledExactlyOnceWith(
                { request, personalSendInChat: true },
                expect.objectContaining({ signal: expect.any(AbortSignal) })
            )
        );
        expect(mocks.registerSigner).toHaveBeenCalledExactlyOnceWith(mocks.wallet);
    });

    it('includes template permission only when the sender opts in', async () => {
        getConsent.mockResolvedValue({
            clientName: 'ChatGPT',
            actorProfileId: 'owner',
            organizations: [],
            personalSendAvailable: true,
            personalSendInChatAvailable: true,
        });
        mocks.wallet.invoke.getPrimaryRegisteredSigningAuthority.mockResolvedValue({});
        decide.mockReturnValue(new Promise(() => undefined));
        show();

        const option = await screen.findByRole('checkbox', { name: /my personal badge templates/ });
        expect(option).not.toBeChecked();
        fireEvent.click(option);
        fireEvent.click(screen.getByRole('button', { name: 'Connect badge sending' }));

        await waitFor(() =>
            expect(decide).toHaveBeenCalledExactlyOnceWith(
                { request, personalSendInChat: true, personalTemplates: true },
                expect.objectContaining({ signal: expect.any(AbortSignal) })
            )
        );
    });

    it('uses only personal consent when organization and session choices are also available', async () => {
        getConsent.mockResolvedValue({
            clientName: 'ChatGPT',
            actorProfileId: 'owner',
            organizations,
            sessionAward,
            sessionDesign,
            personalSendAvailable: true,
        });
        decide.mockReturnValue(new Promise(() => undefined));
        show();

        const personal = await screen.findByRole('button', { name: 'Connect personal badges' });
        choose('Organization', 'engineering');
        await screen.findByRole('option', { name: 'Reliability' });
        choose('Badge', 'engineering-badge');
        const draft = screen.getByRole('button', { name: 'Allow draft nominations' });
        const award = screen.getByRole('button', { name: 'Allow badge offers' });
        const design = screen.getByRole('button', { name: 'Allow badge creation and offers' });
        const deny = screen.getByRole('button', { name: 'Don’t allow' });
        expect(draft).toBeEnabled();
        fireEvent.click(personal);

        expect(decide).toHaveBeenCalledExactlyOnceWith(
            { request, personalSend: true },
            expect.objectContaining({ signal: expect.any(AbortSignal) })
        );
        for (const button of [draft, award, design, deny]) expect(button).toBeDisabled();
    });

    it('lets a user without an eligible organization decline without providing a selection', async () => {
        getConsent.mockResolvedValue({
            clientName: 'ChatGPT',
            actorProfileId: 'owner',
            organizations: [],
        });
        decide.mockReturnValue(new Promise(() => undefined));
        show();
        await screen.findByText('No organizations are available for this account.');

        fireEvent.click(screen.getByRole('button', { name: 'Don’t allow' }));
        await waitFor(() =>
            expect(decide).toHaveBeenCalledWith(
                { request },
                expect.objectContaining({ signal: expect.any(AbortSignal) })
            )
        );
    });

    it('waits for an explicit primary profile switch before requesting consent', async () => {
        mocks.switchedDid = 'did:web:network.example.test:users:child';
        const screenState = show();
        expect(getConsent).not.toHaveBeenCalled();
        expect(screen.queryByRole('button', { name: 'Allow' })).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Switch to primary profile' }));
        expect(mocks.switchToParent).toHaveBeenCalledOnce();
        screenState.rerender(route());
        expect(
            await screen.findByRole('option', { name: 'Engineering (@engineering)' })
        ).toBeVisible();
    });

    it('offers profile setup to an authenticated account with no profile', () => {
        mocks.profileTag = 'absent';
        show();

        expect(screen.getByText(/Set up your LearnCard profile before connecting/)).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Set up profile' }));
        expect(mocks.setUpProfile).toHaveBeenCalledOnce();
        expect(getConsent).not.toHaveBeenCalled();
    });

    it('rejects a consent response for a different active profile', async () => {
        getConsent.mockResolvedValue({
            clientName: 'ChatGPT',
            actorProfileId: 'another-owner',
            organizations,
        });
        show();
        expect(await screen.findByRole('alert')).toHaveTextContent(/Couldn’t load this request/);
        expect(screen.queryByRole('button', { name: 'Allow' })).not.toBeInTheDocument();
    });

    it('does not grant access after the active wallet changes', async () => {
        show();
        await screen.findByRole('option', { name: 'Engineering (@engineering)' });
        choose('Organization', 'engineering');
        await screen.findByRole('option', { name: 'Reliability' });
        choose('Badge', 'engineering-badge');
        mocks.activeWallet = { ...mocks.wallet };
        fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
        expect(await screen.findByRole('alert')).toHaveTextContent(
            /Couldn’t complete the connection/
        );
        expect(decide).not.toHaveBeenCalled();
    });

    it('keeps a nonterminal empty page navigable and appends eligible results', async () => {
        getConsent
            .mockResolvedValueOnce({
                clientName: 'ChatGPT',
                actorProfileId: 'owner',
                organizations: [],
                nextCursor: 'org-page-2',
            })
            .mockResolvedValueOnce({
                clientName: 'ChatGPT',
                actorProfileId: 'owner',
                organizations: [...organizations, { profileId: 'missing-name', displayName: '' }],
            });
        listBadges
            .mockResolvedValueOnce({ badges: [], nextCursor: 'badge-page-2' })
            .mockResolvedValueOnce({
                badges: [{ boostId: 'engineering-badge', name: 'Reliability' }],
            });
        show();

        fireEvent.click(await screen.findByRole('button', { name: 'Load more organizations' }));
        expect(await screen.findByRole('option', { name: '@missing-name' })).toBeVisible();
        expect(getConsent).toHaveBeenLastCalledWith(
            { request, cursor: 'org-page-2' },
            expect.objectContaining({ signal: expect.any(AbortSignal) })
        );
        choose('Organization', 'engineering');
        fireEvent.click(await screen.findByRole('button', { name: 'Load more badges' }));
        expect(await screen.findByRole('option', { name: 'Reliability' })).toBeVisible();
        expect(listBadges).toHaveBeenLastCalledWith(
            { request, organizationId: 'engineering', cursor: 'badge-page-2' },
            expect.objectContaining({ signal: expect.any(AbortSignal) })
        );
    });

    it('directs the user back to the chat app after a consumed request instead of retrying', async () => {
        decide.mockRejectedValue({ data: { code: 'NOT_FOUND' } });
        show();
        fireEvent.click(await screen.findByRole('button', { name: 'Don’t allow' }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            /Start again from your chat app/
        );
        expect(screen.queryByRole('button', { name: 'Don’t allow' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument();
    });

    it.each(['/recognition/connect?request=invalid', `${path}&request=${request}`])(
        'rejects malformed or repeated request values',
        url => {
            show(url);
            expect(screen.getByRole('alert')).toHaveTextContent(/invalid or has expired/);
            expect(getConsent).not.toHaveBeenCalled();
        }
    );

    it.each([
        'javascript:alert(1)',
        'http://callback.example.test/',
        'https://user:password@callback.example.test/',
        '/relative',
        'https://callback.example.test/path#',
    ])('rejects disallowed callback URLs', callback => {
        expect(() => validatedRecognitionRedirect(callback)).toThrow();
    });

    it.each(['localhost', '127.0.0.1', '[::1]'])(
        'accepts registered loopback callbacks for %s',
        host => {
            const callback = `http://${host}:48152/oauth/callback?code=synthetic&state=test`;
            expect(validatedRecognitionRedirect(callback).href).toBe(callback);
        }
    );

    it('accepts a complete HTTPS callback from the authorization server', () => {
        const callback = 'https://chat.example.test/oauth/callback?code=synthetic&state=test';
        expect(validatedRecognitionRedirect(callback).href).toBe(callback);
    });
});
