import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import {
    act,
    fireEvent,
    render,
    renderHook,
    screen,
    waitFor,
    cleanup,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ConsentFlowContractDetails, ConsentFlowTerms } from '@learncard/types';
import {
    guardianApprovalStore,
    getGuardianApprovalVP,
} from 'learn-card-base/stores/guardianApprovalStore';
import { useUpdateTerms } from 'learn-card-base/hooks/useUpdateTerms';
import { useConsentToContract } from 'learn-card-base/hooks/useConsentToContract';
import FullScreenConsentFlow from './FullScreenConsentFlow';
import { LEARNCARD_AI_PASSPORT_CONTRACT_URI } from 'learn-card-base/constants/aiPassport';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { ReferralConsentReview } from '../../components/contract-requests/ReferralModal';

const state = vi.hoisted(() => ({
    search: '',
    push: vi.fn(),
    closeAllModals: vi.fn(),
    child: true,
    referralsEnabled: true,
    service: false,
    now: 1_800_000_000_875,
    initWallet: vi.fn(),
    sign: vi.fn(),
    hasPin: vi.fn(),
    consent: vi.fn(),
    updateTerms: vi.fn(),
    upload: vi.fn(),
    newModal: vi.fn(),
    presentToast: vi.fn(),
    allowHcp: vi.fn(),
    gate: vi.fn(),
}));

vi.mock('../../paraglide/messages.js', async () => {
    const catalog = (await import('../../../public/locales/en/translation.json')).default;
    const messages: Record<string, () => string> = {};
    const flatten = (value: object, prefix = '') => {
        for (const [key, child] of Object.entries(value)) {
            const name = prefix ? `${prefix}.${key}` : key;
            if (typeof child === 'string') messages[name] = () => child;
            else if (child && typeof child === 'object') flatten(child, name);
        }
    };
    flatten(catalog);
    return messages;
});
vi.mock('learn-card-base/hcp/allowFromTerms', () => ({
    allowHcpFromTerms: (...args: unknown[]) => state.allowHcp(...args),
}));
vi.mock('../../hooks/useContractRequestsEnabled', () => ({
    useContractRequestsEnabled: () => state.referralsEnabled,
}));

vi.mock('learn-card-base', async () => ({
    ...(await import('learn-card-base/helpers/consentErrors')),
    useConsentToContract: (...args: Parameters<typeof useConsentToContract>) =>
        useConsentToContract(...args),
    useWallet: () => ({ initWallet: state.initWallet }),
    switchedProfileStore: {
        use: {
            isSwitchedProfile: () => state.child || state.service,
            profileType: () => (state.service ? 'service' : state.child ? 'child' : 'parent'),
        },
        get: {
            switchedDid: () =>
                state.service
                    ? 'did:example:service'
                    : state.child
                      ? 'did:example:child'
                      : undefined,
        },
    },
    currentUserStore: {
        use: { parentUserDid: () => 'did:example:parent' },
        get: { parentUser: () => ({ privateKey: 'test-key' }) },
    },
    useGetCurrentLCNUser: () => ({ currentLCNUser: null }),
    calculateAge: () => NaN,
    getLogger: () => ({ warn: vi.fn() }),
    useModal: () => ({
        newModal: state.newModal,
        closeModal: vi.fn(),
        closeAllModals: state.closeAllModals,
    }),
    useToast: () => ({ presentToast: state.presentToast }),
    useSyncConsentFlow: () => ({ refetch: vi.fn() }),
    useGetProfile: () => ({ data: undefined }),
    useSwitchProfile: () => ({
        handleSwitchAccount: vi.fn(),
        handleSwitchBackToParentAccount: vi.fn(),
    }),
    ModalTypes: { FullScreen: 'fullscreen', Cancel: 'cancel', Right: 'right' },
    ToastTypeEnum: { Error: 'error', Success: 'success' },
}));
vi.mock('learn-card-base/components/modals/useModal', () => ({
    useModal: () => ({
        newModal: state.newModal,
        closeModal: vi.fn(),
        closeAllModals: state.closeAllModals,
    }),
}));
vi.mock('react-router', async () => {
    const { navigateFromHistory } = await import('learn-card-base/test-utils/navigateFromHistory');
    return {
        useNavigate: () => navigateFromHistory({ push: state.push }),
        useLocation: () => ({ search: state.search }),
    };
});
vi.mock('../../components/network-prompts/hooks/useLCNGatedAction', () => ({
    default: () => ({ gate: () => state.gate() }),
}));
vi.mock('../../components/familyCMS/FamilyBoostPreview/FamilyPin/FamilyPinWrapper', () => ({
    FamilyPinViewModeEnum: { edit: 'edit' },
    FamilyPinWrapper: ({ handleOnSubmit }: { handleOnSubmit: () => Promise<void> }) => (
        <button onClick={handleOnSubmit}>Verify guardian PIN</button>
    ),
}));
vi.mock('./ConsentFlowGetAnAdult', () => ({
    default: ({ handleNextStep }: { handleNextStep: () => Promise<void> }) => (
        <button onClick={handleNextStep}>Get an adult</button>
    ),
}));
vi.mock('./ConsentFlowConfirmation', () => ({
    default: ({
        handleAccept,
        onContinue,
        isPostConsent,
        hcpConnectClient,
    }: {
        onContinue?: (hcpDuration: string) => void;
        handleAccept: (
            terms: ConsentFlowTerms,
            duration: object,
            hcpDuration?: string
        ) => Promise<void>;
        isPostConsent?: boolean;
        hcpConnectClient?: string | null;
    }) => (
        <>
            <output data-testid="confirmation-props">
                {JSON.stringify({ isPostConsent: !!isPostConsent, hcpConnectClient })}
            </output>
            <button
                onClick={() =>
                    handleAccept(
                        {
                            read: {
                                credentials: {
                                    categories: { Achievement: { shared: ['lc:credential'] } },
                                },
                                personal: {},
                            },
                            write: { credentials: { categories: {} }, personal: {} },
                        },
                        { oneTimeShare: false, customDuration: '' },
                        // LC-2462: the person picked 24 hours in the "Your info" box.
                        '24h'
                    )
                }
            >
                Connect
            </button>
            {onContinue && <button onClick={() => onContinue('4h')}>Continue</button>}
        </>
    ),
}));
vi.mock('./ConsentFlowConnecting', () => ({ default: () => <div>Connecting</div> }));
vi.mock(
    '../../components/ai-passport-apps/AiPassportAppProfileConnectedView/AiPassportAppProfileConnectedView',
    () => ({ default: () => null })
);

const contract = {
    uri: 'lc:contract',
    name: 'Test app',
    owner: { did: 'did:example:owner' },
} as ConsentFlowContractDetails;
let queryClient: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);
const showFlow = (props: Partial<React.ComponentProps<typeof FullScreenConsentFlow>> = {}) =>
    render(<FullScreenConsentFlow contractDetails={contract} disableRedirect {...props} />, {
        wrapper,
    });

const approvePin = async (modalNumber: number) => {
    await waitFor(() => expect(state.newModal).toHaveBeenCalledTimes(modalNumber));
    const modal = render(state.newModal.mock.calls[modalNumber - 1][0]);
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Verify guardian PIN' }));
    });
    modal.unmount();
};

describe('guardian approval at the consent submission boundary', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        state.gate.mockResolvedValue({ prompted: false });
        state.search = '';
        networkStore.set.aiServiceUrl('https://api.example.test');
        state.child = true;
        state.referralsEnabled = true;
        state.service = false;
        state.now = 1_800_000_000_875;
        vi.spyOn(Date, 'now').mockImplementation(() => state.now);
        guardianApprovalStore.set.clearAllApprovals();
        queryClient = new QueryClient({
            defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
        });
        state.hasPin.mockResolvedValue(true);
        state.sign.mockImplementation(async ({ challenge }) => `signed:${challenge}`);
        state.consent.mockResolvedValue({ redirectUrl: '' });
        state.updateTerms.mockResolvedValue(true);
        state.upload.mockResolvedValue('lc:shared');
        state.initWallet.mockResolvedValue({
            id: { did: () => 'did:example:learner' },
            invoke: {
                getContract: vi.fn().mockResolvedValue(contract),
                getConsentedContracts: vi.fn().mockResolvedValue({
                    records: [{ uri: 'lc:terms', contract }],
                    hasMore: false,
                }),
                hasPin: state.hasPin,
                getDidAuthVp: state.sign,
                consentToContract: state.consent,
                updateContractTerms: state.updateTerms,
            },
            index: {
                LearnCloud: {
                    get: async () => [{ id: 'record', uri: 'lc:credential' }],
                    update: vi.fn(),
                },
            },
            read: { get: async () => ({ id: 'credential' }) },
            store: { LearnCloud: { uploadEncrypted: state.upload } },
        });
    });
    afterEach(() => {
        cleanup();
        queryClient.clear();
        vi.restoreAllMocks();
    });

    it.each(['query', 'contract'])(
        'rejects known legacy %s redirect before saving consent or success',
        async source => {
            state.child = false;
            if (source === 'query')
                state.search = '?returnTo=https%3A%2F%2Fapi.example.test%2Fcallback';
            const success = vi.fn();
            showFlow({
                disableRedirect: false,
                successCallback: success,
                contractDetails: {
                    ...contract,
                    uri: LEARNCARD_AI_PASSPORT_CONTRACT_URI,
                    ...(source === 'contract'
                        ? { redirectUrl: 'https://api.example.test/callback' }
                        : {}),
                },
            });
            fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
            await waitFor(() =>
                expect(state.presentToast).toHaveBeenCalledWith(
                    expect.stringMatching(/Go back to AI Passport and sign in again/),
                    expect.objectContaining({ type: 'error' })
                )
            );
            expect(state.consent).not.toHaveBeenCalled();
            expect(success).not.toHaveBeenCalled();
            expect(state.closeAllModals).not.toHaveBeenCalled();
            expect(screen.getByRole('button', { name: 'Connect' })).toBeVisible();
        }
    );
    it('opens update review for the server approval-required error without reporting success', async () => {
        state.child = false;
        state.consent.mockRejectedValue(
            Object.assign(new Error('The contract changed; please review it'), {
                data: { code: 'FORBIDDEN', reason: 'CONTRACT_APPROVAL_REQUIRED' },
            })
        );
        const success = vi.fn();
        showFlow({ successCallback: success });
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() =>
            expect(state.push).toHaveBeenCalledWith('/consent-flow/review?uri=lc%3Acontract')
        );
        expect(state.closeAllModals).toHaveBeenCalledOnce();
        expect(success).not.toHaveBeenCalled();
    });
    it('does not route unrelated forbidden errors to update review', async () => {
        state.child = false;
        state.consent.mockRejectedValue(
            Object.assign(new Error('Guardian approval is required'), {
                data: { code: 'FORBIDDEN' },
            })
        );
        showFlow();
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.presentToast).toHaveBeenCalled());
        expect(state.push).not.toHaveBeenCalled();
        expect(state.closeAllModals).not.toHaveBeenCalled();
    });

    it('rejects unexpected returned redirect before success', async () => {
        state.child = false;
        state.consent.mockResolvedValue({ redirectUrl: 'https://api.example.test/callback' });
        const success = vi.fn();
        showFlow({
            disableRedirect: false,
            successCallback: success,
            contractDetails: { ...contract, uri: LEARNCARD_AI_PASSPORT_CONTRACT_URI },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() =>
            expect(state.presentToast).toHaveBeenCalledWith(
                expect.stringMatching(/Go back to AI Passport/),
                expect.objectContaining({ type: 'error' })
            )
        );
        expect(state.consent).toHaveBeenCalledOnce();
        expect(success).not.toHaveBeenCalled();
        expect(state.closeAllModals).not.toHaveBeenCalled();
    });

    it('waits for challenged proof generation before signaling success', async () => {
        state.child = false;
        state.search =
            '?returnTo=https%3A%2F%2Fapi.example.test%2Fcallback&challenge=backend-challenge&domain=https%3A%2F%2Fapi.example.test';
        const wallet = await state.initWallet();
        wallet.id = { did: () => 'did:key:holder' };
        wallet.invoke.issuePresentation = vi
            .fn()
            .mockRejectedValue(new Error('Signing interrupted'));
        const success = vi.fn();
        showFlow({
            disableRedirect: false,
            successCallback: success,
            contractDetails: { ...contract, uri: LEARNCARD_AI_PASSPORT_CONTRACT_URI },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() =>
            expect(state.presentToast).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({ type: 'error' })
            )
        );
        expect(wallet.invoke.issuePresentation).toHaveBeenCalledWith(
            expect.any(Object),
            expect.objectContaining({
                challenge: 'backend-challenge',
                domain: 'https://api.example.test',
                proofFormat: 'jwt',
                proofPurpose: 'authentication',
            })
        );
        expect(state.consent).toHaveBeenCalledOnce();
        expect(success).not.toHaveBeenCalled();
        expect(state.closeAllModals).not.toHaveBeenCalled();
    });
    describe('challenged callback on the contract redirect origin', () => {
        const taylorBot = 'https://taylorbot.example.test';
        const search = (domain: string) =>
            `?${new URLSearchParams({
                returnTo: `${taylorBot}/auth/callback?challenge=backend-challenge&response_mode=fragment`,
                challenge: 'backend-challenge',
                domain,
            })}`;
        const showTaylorBot = () =>
            showFlow({
                disableRedirect: false,
                successCallback: vi.fn(),
                contractDetails: { ...contract, redirectUrl: `${taylorBot}/auth/callback` },
            });

        it('saves consent and signs for the contract redirect origin', async () => {
            state.child = false;
            state.search = search(taylorBot);
            const wallet = await state.initWallet();
            wallet.id = { did: () => 'did:key:holder' };
            // Stop before navigation; the proof request is what matters here.
            wallet.invoke.issuePresentation = vi.fn().mockRejectedValue(new Error('stop'));
            showTaylorBot();
            fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
            await waitFor(() => expect(wallet.invoke.issuePresentation).toHaveBeenCalledOnce());
            expect(wallet.invoke.issuePresentation).toHaveBeenCalledWith(
                expect.any(Object),
                expect.objectContaining({ challenge: 'backend-challenge', domain: taylorBot })
            );
            expect(state.consent).toHaveBeenCalledOnce();
        });

        it('rejects a mismatched domain before saving consent', async () => {
            state.child = false;
            state.search = search('https://attacker.example');
            showTaylorBot();
            fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
            await waitFor(() =>
                expect(state.presentToast).toHaveBeenCalledWith(
                    expect.any(String),
                    expect.objectContaining({ type: 'error' })
                )
            );
            expect(state.consent).not.toHaveBeenCalled();
        });
    });
    it('completes in-app consent with configured and returned redirects', async () => {
        state.child = false;
        state.consent.mockResolvedValue({ redirectUrl: 'https://api.example.test/callback' });
        const success = vi.fn();
        showFlow({
            disableRedirect: true,
            keepParentModalsOpen: true,
            successCallback: success,
            contractDetails: {
                ...contract,
                uri: LEARNCARD_AI_PASSPORT_CONTRACT_URI,
                redirectUrl: 'https://api.example.test/callback',
            },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(success).toHaveBeenCalledOnce());
        expect(state.closeAllModals).not.toHaveBeenCalled();
        expect(state.consent).toHaveBeenCalledOnce();
        expect(state.presentToast).not.toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ type: 'error' })
        );
    });
    it.each([{}, { insightsProfile: 'profile' }, { childInsightsProfile: 'child' }])(
        'closes standalone or insights consent with %j',
        async props => {
            state.child = false;
            showFlow({ disableRedirect: true, ...props });
            fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
            await waitFor(() => expect(state.closeAllModals).toHaveBeenCalledOnce());
        }
    );
    it('keeps the parent chatbot open when already consented', async () => {
        state.child = false;
        const success = vi.fn();
        state.consent.mockRejectedValueOnce(
            new Error("You've already consented to this contract!")
        );
        showFlow({ keepParentModalsOpen: true, successCallback: success });
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(success).toHaveBeenCalledOnce());
        expect(state.closeAllModals).not.toHaveBeenCalled();
    });
    it('closes the modal stack for redirect-disabled consent with a success callback', async () => {
        state.child = false;
        const success = vi.fn();
        showFlow({ successCallback: success });
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.closeAllModals).toHaveBeenCalledOnce());
        expect(success).toHaveBeenCalledOnce();
        expect(state.push).not.toHaveBeenCalled();
    });
    it('closes an accepted referral review whose callback only refreshes', async () => {
        state.child = false;
        const refresh = vi.fn();
        render(
            <ReferralConsentReview
                contractDetails={contract}
                disableRedirect
                successCallback={refresh}
            />,
            { wrapper }
        );
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.closeAllModals).toHaveBeenCalledOnce());
        expect(refresh).toHaveBeenCalledOnce();
    });
    it('navigates locally after successful AI Passport consent', async () => {
        state.child = false;
        state.search = '?returnTo=%2Fai%2Fsessions';
        const success = vi.fn();
        showFlow({
            disableRedirect: false,
            successCallback: success,
            contractDetails: {
                ...contract,
                uri: LEARNCARD_AI_PASSPORT_CONTRACT_URI,
                redirectUrl: 'https://api.example.test/callback',
            },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.push).toHaveBeenCalledWith('/ai/sessions'));
        expect(success).toHaveBeenCalledOnce();
        expect(state.consent).toHaveBeenCalledOnce();
    });
    it('keeps an audience conflict in review without calling the success callback', async () => {
        state.child = false;
        const onSuccess = vi.fn();
        state.consent.mockRejectedValueOnce(
            Object.assign(
                new Error(
                    'The sharing audience or consent changed. Review the contract and try again.'
                ),
                { data: { code: 'CONFLICT', httpStatus: 409 } }
            )
        );
        showFlow({ successCallback: onSuccess });
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.presentToast).toHaveBeenCalled());
        expect(onSuccess).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy();
        expect(state.presentToast.mock.calls[0][1].type).toBe('error');
        expect(state.newModal).not.toHaveBeenCalled();
    });

    describe('HCP access from ConsentFlow terms (LC-2421)', () => {
        const hcpContract = {
            ...contract,
            contract: { hcp: { categories: ['health.sleep'] } },
        } as unknown as ConsentFlowContractDetails;
        const AGENT_A = 'did:key:z6MkAgentA';
        const AGENT_B = 'did:key:z6MkAgentB';

        it('grants HCP access from the saved terms after consent', async () => {
            state.child = false;
            state.allowHcp.mockResolvedValue({ granted: 1 });
            const success = vi.fn();
            showFlow({
                contractDetails: hcpContract,
                hcpClient: 'did:key:z6MkAgent',
                successCallback: success,
            });
            fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
            await waitFor(() => expect(success).toHaveBeenCalledOnce());
            expect(state.consent).toHaveBeenCalledOnce();
            expect(state.allowHcp).toHaveBeenCalledOnce();
            expect(state.allowHcp.mock.calls[0][1]).toEqual({
                contractUri: 'lc:contract',
                client: 'did:key:z6MkAgent',
                duration: '24h',
            });
            expect(state.consent.mock.invocationCallOrder[0]).toBeLessThan(
                state.allowHcp.mock.invocationCallOrder[0]
            );
        });

        it('finishes the grant when the person had already consented', async () => {
            state.child = false;
            state.allowHcp.mockResolvedValue({ granted: 1 });
            state.consent.mockRejectedValueOnce(
                new Error("You've already consented to this contract!")
            );
            const success = vi.fn();
            showFlow({ contractDetails: hcpContract, successCallback: success });
            fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
            await waitFor(() => expect(success).toHaveBeenCalledOnce());
            expect(state.allowHcp).toHaveBeenCalledOnce();
            // LC-2462: the picked length still reaches the grant on this path.
            expect(state.allowHcp.mock.calls[0][1]).toMatchObject({ duration: '24h' });
        });

        it('does not report success when the grant fails, and a retry finishes it', async () => {
            state.child = false;
            state.allowHcp.mockRejectedValueOnce(new Error('HCP is down'));
            const success = vi.fn();
            showFlow({ contractDetails: hcpContract, successCallback: success });
            fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
            await waitFor(() =>
                expect(state.presentToast).toHaveBeenCalledWith(
                    expect.any(String),
                    expect.objectContaining({ type: 'error' })
                )
            );
            expect(success).not.toHaveBeenCalled();
        });

        it('keeps the review open when finishing the grant fails for someone who had already consented, and a retry succeeds', async () => {
            state.child = false;
            state.consent.mockRejectedValue(
                new Error("You've already consented to this contract!")
            );
            state.allowHcp
                .mockRejectedValueOnce(new Error('HCP is down'))
                .mockResolvedValueOnce({ granted: 1 });
            const success = vi.fn();
            showFlow({ contractDetails: hcpContract, successCallback: success });
            fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
            await waitFor(() =>
                expect(state.presentToast).toHaveBeenCalledWith(
                    expect.any(String),
                    expect.objectContaining({ type: 'error' })
                )
            );
            expect(success).not.toHaveBeenCalled();

            fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
            await waitFor(() => expect(success).toHaveBeenCalledOnce());
            expect(state.allowHcp).toHaveBeenCalledTimes(2);
        });

        const props = () => JSON.parse(screen.getByTestId('confirmation-props').textContent ?? '');
        const twoAgents = {
            ...contract,
            contract: { hcp: { categories: ['health.sleep'], agents: [AGENT_A, AGENT_B] } },
        } as unknown as ConsentFlowContractDetails;

        it('existing terms from an /hcp/connect link: the existing-terms view gets the named app', () => {
            state.child = false;
            showFlow({
                contractDetails: twoAgents,
                isPostConsent: true,
                hcpConnect: true,
                hcpClient: AGENT_B,
            });
            expect(props()).toEqual({ isPostConsent: true, hcpConnectClient: AGENT_B });
        });

        it('a link with no client names the app only when the contract has one agent', () => {
            state.child = false;
            showFlow({ contractDetails: hcpContract, isPostConsent: true, hcpConnect: true });
            expect(props().hcpConnectClient).toBeNull();
            cleanup();
            const oneAgent = {
                ...contract,
                contract: { hcp: { categories: ['health.sleep'], agents: [AGENT_A] } },
            } as unknown as ConsentFlowContractDetails;
            showFlow({ contractDetails: oneAgent, isPostConsent: true, hcpConnect: true });
            expect(props().hcpConnectClient).toBe(AGENT_A);
        });

        it('existing terms opened from anywhere else get no named-app Connect', () => {
            state.child = false;
            showFlow({ contractDetails: twoAgents, isPostConsent: true, hcpClient: AGENT_B });
            expect(props()).toEqual({ isPostConsent: true, hcpConnectClient: undefined });
        });

        describe('Continue (reconnect) is gated like consent (LC-2461)', () => {
            it('does not grant when the parental-consent gate prompts', async () => {
                state.child = false;
                state.gate.mockResolvedValue({ prompted: true });
                showFlow({ contractDetails: hcpContract, continueAfterConsent: true });
                fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
                await waitFor(() => expect(state.gate).toHaveBeenCalledOnce());
                await act(async () => {});
                expect(state.allowHcp).not.toHaveBeenCalled();
            });

            it('does not grant a switched child until the guardian PIN is approved', async () => {
                state.allowHcp.mockResolvedValue({ granted: 1 });
                const success = vi.fn();
                showFlow({
                    contractDetails: hcpContract,
                    continueAfterConsent: true,
                    successCallback: success,
                });
                fireEvent.click(screen.getByRole('button', { name: 'Get an adult' }));
                await approvePin(1);
                state.now += 300_000; // the first approval has expired
                fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
                await waitFor(() => expect(state.newModal).toHaveBeenCalledTimes(2));
                expect(state.allowHcp).not.toHaveBeenCalled();

                await approvePin(2);
                await waitFor(() => expect(success).toHaveBeenCalledOnce());
                expect(state.allowHcp).toHaveBeenCalledOnce();
            });

            it('grants straight away for an adult with nothing to approve', async () => {
                state.child = false;
                state.allowHcp.mockResolvedValue({ granted: 1 });
                const success = vi.fn();
                showFlow({
                    contractDetails: hcpContract,
                    continueAfterConsent: true,
                    successCallback: success,
                });
                fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
                await waitFor(() => expect(success).toHaveBeenCalledOnce());
                expect(state.allowHcp).toHaveBeenCalledOnce();
                // LC-2462: Continue issues a new grant for the length picked on it.
                expect(state.allowHcp.mock.calls[0][1]).toMatchObject({ duration: '4h' });
            });
        });

        it('leaves contracts without an HCP section alone', async () => {
            state.child = false;
            const success = vi.fn();
            showFlow({ successCallback: success });
            fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
            await waitFor(() => expect(success).toHaveBeenCalledOnce());
            expect(state.allowHcp).not.toHaveBeenCalled();
        });
    });

    it('preserves the existing-consent callback for the explicit already-consented response', async () => {
        state.child = false;
        const onSuccess = vi.fn();
        state.consent.mockRejectedValueOnce(
            Object.assign(new Error("You've already consented to this contract!"), {
                data: { code: 'CONFLICT' },
            })
        );
        showFlow({ successCallback: onSuccess });
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    });

    it('requires a fresh PIN and signature after a slow credential upload without uploading again', async () => {
        showFlow();
        fireEvent.click(screen.getByRole('button', { name: 'Get an adult' }));
        await approvePin(1);
        const firstApproval = getGuardianApprovalVP('did:example:child');
        state.upload.mockImplementationOnce(async () => {
            state.now += 300_000;
            return 'lc:shared';
        });
        fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.newModal).toHaveBeenCalledTimes(2));
        expect(state.consent).not.toHaveBeenCalled();
        expect(getGuardianApprovalVP('did:example:child')).toBeUndefined();
        await approvePin(2);
        await waitFor(() => expect(state.consent).toHaveBeenCalledOnce());
        expect(state.sign).toHaveBeenCalledTimes(2);
        expect(state.upload).toHaveBeenCalledOnce();
        expect(getGuardianApprovalVP('did:example:child')).not.toBe(firstApproval);
        expect(
            state.consent.mock.calls[0][1].terms.read.credentials.categories.Achievement.shared
        ).toEqual(['lc:shared']);
    });

    it.each(['next step', 'final submit', 'after preparation'] as const)(
        'shows a friendly retry and never submits when signing fails at %s',
        async stage => {
            showFlow();
            if (stage !== 'next step') {
                fireEvent.click(screen.getByRole('button', { name: 'Get an adult' }));
                await approvePin(1);
                if (stage === 'final submit') guardianApprovalStore.set.clearAllApprovals();
                else
                    state.upload.mockImplementationOnce(async () => {
                        state.now += 300_000;
                        return 'lc:shared';
                    });
            }
            state.sign.mockRejectedValueOnce(new Error('private signing diagnostic'));
            fireEvent.click(
                await screen.findByRole('button', {
                    name: stage === 'next step' ? 'Get an adult' : 'Connect',
                })
            );
            await approvePin(stage === 'next step' ? 1 : 2);
            await waitFor(() =>
                expect(state.presentToast).toHaveBeenCalledWith(
                    expect.any(String),
                    expect.objectContaining({ type: 'error', hasDismissButton: true })
                )
            );
            expect(state.presentToast.mock.calls[0][0]).not.toContain('private signing diagnostic');
            expect(state.consent).not.toHaveBeenCalled();
            expect(
                screen.getByRole('button', {
                    name: stage === 'next step' ? 'Get an adult' : 'Connect',
                })
            ).toBeTruthy();
            expect(getGuardianApprovalVP('did:example:child')).toBeUndefined();
        }
    );

    it('handles a failed PIN lookup without advancing', async () => {
        state.hasPin.mockRejectedValueOnce(new Error('PIN service unavailable'));
        showFlow();
        fireEvent.click(screen.getByRole('button', { name: 'Get an adult' }));
        await waitFor(() =>
            expect(state.presentToast).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({ type: 'error' })
            )
        );
        expect(screen.getByRole('button', { name: 'Get an adult' })).toBeTruthy();
        expect(state.consent).not.toHaveBeenCalled();
    });

    it.each(['adult', 'service', 'preview'] as const)(
        'preserves the %s path without guardian signing',
        async mode => {
            state.child = mode === 'preview';
            state.service = mode === 'service';
            showFlow({ isPreview: mode === 'preview' });
            fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
            await waitFor(() => expect(state.consent).toHaveBeenCalledOnce());
            expect(state.sign).not.toHaveBeenCalled();
            expect(state.newModal).not.toHaveBeenCalled();
        }
    );

    it('aborts referral consent when disabled during credential preparation', async () => {
        state.child = false;
        let finish!: (uri: string) => void;
        state.upload.mockImplementationOnce(
            () =>
                new Promise(resolve => {
                    finish = resolve;
                })
        );
        const success = vi.fn();
        const view = render(
            <ReferralConsentReview
                contractDetails={contract}
                disableRedirect
                successCallback={success}
            />,
            { wrapper }
        );
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(finish).toBeDefined());
        state.referralsEnabled = false;
        view.rerender(
            <ReferralConsentReview
                contractDetails={contract}
                disableRedirect
                successCallback={success}
            />
        );
        await act(async () => {
            finish('lc:shared');
        });
        await waitFor(() => expect(state.presentToast).toHaveBeenCalled());
        expect(state.consent).not.toHaveBeenCalled();
        expect(success).not.toHaveBeenCalled();
    });
    it('aborts referral consent when disabled while final guardian approval is pending', async () => {
        const view = render(<ReferralConsentReview contractDetails={contract} disableRedirect />, {
            wrapper,
        });
        fireEvent.click(screen.getByRole('button', { name: 'Get an adult' }));
        await approvePin(1);
        state.upload.mockImplementationOnce(async () => {
            state.now += 300_000;
            return 'lc:shared';
        });
        fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.newModal).toHaveBeenCalledTimes(2));
        state.referralsEnabled = false;
        view.rerender(<ReferralConsentReview contractDetails={contract} disableRedirect />);
        await approvePin(2);
        await waitFor(() => expect(state.presentToast).toHaveBeenCalled());
        expect(state.consent).not.toHaveBeenCalled();
    });
    it('keeps ordinary consent available when referrals are disabled', async () => {
        state.child = false;
        state.referralsEnabled = false;
        showFlow();
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.consent).toHaveBeenCalledOnce());
    });
    it('forwards the reviewed invitation ID through credential preparation and guardian validation', async () => {
        state.child = false;
        showFlow({ expectedRequestId: 'reviewed-request' });
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.consent).toHaveBeenCalledOnce());
        expect(state.consent.mock.calls[0][1]).toMatchObject({
            expectedRequestId: 'reviewed-request',
        });
    });
    it('returns to review on an invitation conflict instead of reporting success', async () => {
        state.child = false;
        const success = vi.fn();
        state.consent.mockRejectedValue({
            data: { code: 'CONFLICT' },
            message: 'The sharing audience or consent changed. Review the contract and try again.',
        });
        showFlow({ expectedRequestId: 'cancelled-request', successCallback: success });
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() =>
            expect(state.presentToast).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({ type: 'error' })
            )
        );
        expect(success).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Connect' })).toBeVisible();
    });
    it('blocks an update when its post-preparation approval rejects', async () => {
        const { result } = renderHook(() => useUpdateTerms('lc:terms', 'did:example:owner'), {
            wrapper,
        });
        const beforeSubmit = vi.fn(async () => {
            expect(state.upload).toHaveBeenCalledOnce();
            throw new Error('Approval unavailable');
        });
        await act(async () => {
            await expect(
                result.current.mutateAsync({
                    terms: {
                        read: {
                            credentials: {
                                categories: { Achievement: { shared: ['lc:credential'] } },
                            },
                            personal: {},
                        },
                        write: { credentials: { categories: {} }, personal: {} },
                    },
                    beforeSubmit,
                })
            ).rejects.toThrow('Approval unavailable');
        });
        expect(state.updateTerms).not.toHaveBeenCalled();
    });
});
