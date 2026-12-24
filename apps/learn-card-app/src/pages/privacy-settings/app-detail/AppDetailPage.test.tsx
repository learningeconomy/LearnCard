import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { ConsentFlowTerms } from '@learncard/types';
import { curriedStateSlice } from '@learncard/helpers';
import type { Updater } from 'use-immer';

import AppDetailPage from './AppDetailPage';
import { appDetailPath } from './appDetailRoute';
import { untilText } from './appDetailModel';

const state = vi.hoisted(() => ({
    records: [] as unknown[],
    updateTerms: vi.fn(),
    withdraw: vi.fn(),
    cannotUse: vi.fn(),
    allowHcp: vi.fn(),
    setGrantDuration: vi.fn(),
    presentToast: vi.fn(),
    modal: null as React.ReactNode,
    closeModal: vi.fn(),
    reviewAudience: vi.fn(),
    grants: [] as unknown[],
    grantsPending: false,
    events: [] as unknown[],
    grantsFailed: [] as string[],
    refetchGrants: vi.fn(),
    // One refetch per status, stable across renders as react-query's is.
    refetchBy: {} as Record<string, () => void>,
    // Per status lists and when each loaded, when a test needs them to differ.
    grantsByStatus: {} as Record<string, unknown[]>,
    grantsUpdatedAt: {} as Record<string, number>,
    activityHasMore: false,
    // The props the personal-data editor modal was opened with.
    fullEditor: null as null | {
        terms: ConsentFlowTerms;
        onSubmitTerms: (edited: ConsentFlowTerms, initial: ConsentFlowTerms) => Promise<boolean>;
        onSaved: () => void;
    },
    // What live sync fills in for a category, as getTermsWithSharedUrisForWallet does.
    liveUris: {} as Record<string, string[]>,
    // The read setter from the first render, as the AI sessions modal keeps it.
    setRead: null as Updater<ConsentFlowTerms['read']> | null,
    audience: {
        uri: 'lc:network:localhost%3A4000/trpc:contract:claude',
        owner: { did: 'did:web:owner' },
        recipients: [{ did: 'did:web:partner' }],
        audienceVersion: 1,
    },
}));

vi.mock('learn-card-base', () => ({
    ModalTypes: { Center: 'center', BottomSheet: 'bottom-sheet', Right: 'right' },
    ToastTypeEnum: { Success: 'success', Error: 'error' },
    getLogger: () => ({ error: vi.fn(), debug: vi.fn() }),
    isLearnCardAiPassportContractUri: () => false,
    useModal: () => ({
        newModal: (node: React.ReactNode) => {
            state.modal = node;
        },
        closeModal: state.closeModal,
    }),
    useToast: () => ({ presentToast: state.presentToast }),
    useWallet: () => ({ initWallet: async () => ({}) }),
    useWithdrawConsent: () => ({ mutateAsync: state.withdraw }),
    // Like the real hook: the recipient review (the page's, else the default) runs before
    // the terms are written, and a cancelled review stops the save.
    useUpdateTerms: (
        _terms: string,
        _owner: string,
        _contract?: string,
        options: { reviewAudience?: (contract: unknown) => Promise<unknown> } = {}
    ) => ({
        mutateAsync: async (input: {
            terms: ConsentFlowTerms;
            shareAllCategories?: string[];
            onSubmitted?: (terms: ConsentFlowTerms) => void;
        }) => {
            await (options.reviewAudience ?? state.reviewAudience)(state.audience);
            // Live sync fills in the shared URIs of a category that turned live.
            const written = structuredClone(input.terms);
            for (const category of input.shareAllCategories ?? []) {
                written.read.credentials.categories[category].shared =
                    state.liveUris[category] ?? [];
            }
            const accepted = await state.updateTerms(input);
            if (accepted) input.onSubmitted?.(written);
            return accepted;
        },
    }),
}));
vi.mock('learn-card-base/hooks/useConsentAudienceReview', () => ({
    useConsentAudienceReview: () => state.reviewAudience,
}));
vi.mock('learn-card-base/hooks/useConsentedContracts', () => ({
    useConsentedContracts: () => ({
        data: state.records,
        isPending: false,
        isError: false,
        refetch: vi.fn(),
    }),
}));
vi.mock('learn-card-base/hcp/allowFromTerms', () => ({
    allowHcpFromTerms: (...args: unknown[]) => state.allowHcp(...args),
    categoriesTheAppCannotUse: (...args: unknown[]) => state.cannotUse(...args),
    setHcpGrantDuration: (...args: unknown[]) => state.setGrantDuration(...args),
}));
vi.mock('learn-card-base/config/TenantConfigProvider', () => ({
    useBrandingConfig: () => ({ name: 'LearnCard' }),
}));
vi.mock('learn-card-base/ui/chrome', () => ({
    AppPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    AppContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('../../../hooks/useGuardianGate', () => ({
    default: () => ({ guardedAction: async (action: () => unknown) => action() }),
}));
vi.mock('../../../hooks/useAiConsentToggle', () => ({
    useAiConsentToggle: () => ({ handleAiToggle: vi.fn() }),
}));
vi.mock('../../../hooks/useContractCategoryInfo', () => ({
    useContractCategoryInfo: (category: string) => ({ title: category }),
}));
vi.mock('../../../helpers/contract.helpers', () => ({
    isVerifiableDataContractCategory: (category: string) => category.startsWith('VerifiableData:'),
}));
vi.mock('../../hcp/useHcpEnabled', () => ({ useHcpEnabled: () => true }));
vi.mock('learn-card-base/hcp/useHcp', () => ({
    useHcpGrants: (status: string) => {
        const failed = state.grantsFailed.includes(status);
        return {
            data: failed ? undefined : (state.grantsByStatus[status] ?? state.grants),
            isPending: state.grantsPending,
            isSuccess: !failed && !state.grantsPending,
            isError: failed,
            dataUpdatedAt: state.grantsUpdatedAt[status] ?? 0,
            refetch: (state.refetchBy[status] ??= () => state.refetchGrants(status)),
        };
    },
    useHcpActivity: () => ({
        data: { pages: [{ events: state.events, nextCursor: null }] },
        isPending: false,
        isError: false,
        hasNextPage: state.activityHasMore,
        isFetchingNextPage: false,
        fetchNextPage: vi.fn(),
    }),
}));
vi.mock('../../consentFlow/ConsentFlowReadSharing', () => ({
    default: ({ setState }: { setState: Updater<ConsentFlowTerms['read']> }) => {
        state.setRead ??= setState;
        return null;
    },
}));
vi.mock('../../consentFlow/ConsentFlowPrivacyAndData', () => ({
    default: (props: unknown) => {
        state.fullEditor = props as typeof state.fullEditor;
        return null;
    },
}));
vi.mock('../../../components/data-sharing/XApiDataFeedModal', () => ({ default: () => null }));
vi.mock('../../../components/contract-requests/AddReferralOutcomeButton', () => ({
    AddReferralOutcomeButton: () => null,
}));

const TERMS_URI = 'lc:network:localhost%3A4000/trpc:terms:claude';

const record = ({
    hcp = ['general_preferences'],
    write = { Achievement: false } as Record<string, boolean>,
    canWrite,
    oauth = false,
    reads = [],
    liveSync = true,
    categoryActions,
    expiresAt,
}: {
    hcp?: string[];
    write?: Record<string, boolean>;
    canWrite?: Record<string, boolean>;
    oauth?: boolean;
    /** Credential categories the contract reads; the terms share each one. */
    reads?: string[];
    /** Whether the terms share each read category with live sync, or not at all. */
    liveSync?: boolean;
    categoryActions?: Record<string, ('read' | 'write')[]>;
    expiresAt?: string;
} = {}) => ({
    uri: TERMS_URI,
    status: 'live',
    expiresAt,
    contract: {
        uri: oauth
            ? 'lc:network:localhost%3A4000/trpc:contract:hcp-oauth-abc'
            : 'lc:network:localhost%3A4000/trpc:contract:claude',
        name: 'Claude Code',
        owner: { did: 'did:web:owner' },
        contract: {
            read: {
                credentials: {
                    categories: Object.fromEntries(reads.map(c => [c, { required: false }])),
                },
                personal: {},
            },
            write: {
                credentials: { categories: { Achievement: { required: false } } },
                personal: {},
            },
            hcp: {
                agents: ['did:web:agent'],
                categories: [
                    'general_preferences',
                    'education_learner_profile',
                    'coordination_context',
                    'purchase_history_preferences',
                    'health_context',
                ],
                actions: ['read', 'write'],
                categoryActions,
                purposes: [{ id: 'p', description: 'Use your info in Claude Code' }],
                duration: '24h',
            },
        },
    },
    terms: {
        read: {
            credentials: {
                categories: Object.fromEntries(
                    reads.map(c => [c, { sharing: liveSync, shareAll: liveSync, shared: [] }])
                ),
            },
            personal: {},
        },
        write: { credentials: { categories: write, canWrite }, personal: {} },
        hcp: { categories: hcp },
    } as ConsentFlowTerms,
});

const show = (uri = TERMS_URI, before: string[] = []) =>
    render(
        <MemoryRouter initialEntries={[...before, appDetailPath(uri)]} initialIndex={before.length}>
            <Routes>
                <Route path="/privacy-and-data/apps/:id" element={<AppDetailPage />} />
                <Route path="/privacy-and-data" element={<p>Privacy hub</p>} />
            </Routes>
        </MemoryRouter>
    );

const areaSwitch = (name: string) => screen.getByRole('switch', { name: new RegExp(`^${name}`) });
const submitted = (call = 0) => state.updateTerms.mock.calls[call][0].terms as ConsentFlowTerms;

describe('AppDetailPage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        state.modal = null;
        state.setRead = null;
        state.grants = [];
        state.grantsPending = false;
        state.fullEditor = null;
        state.events = [];
        state.grantsFailed = [];
        state.liveUris = {};
        state.records = [record()];
        state.updateTerms.mockResolvedValue(true);
        state.reviewAudience.mockResolvedValue(undefined);
        state.audience = { ...state.audience, recipients: [{ did: 'did:web:partner' }] };
        state.cannotUse.mockResolvedValue([]);
        state.withdraw.mockResolvedValue(true);
        state.allowHcp.mockResolvedValue(undefined);
    });
    afterEach(cleanup);

    it('lists all eight areas with the agreed names, Private on wellbeing, and no Shopping', () => {
        show();
        expect(screen.getByRole('heading', { name: 'Claude Code', level: 1 })).toBeInTheDocument();
        const card = screen.getByTestId('app-detail-your-info');
        const names = within(card)
            .getAllByRole('switch')
            .map(toggle => toggle.getAttribute('aria-label'));
        expect(names).toEqual([
            'How I like to talk for Claude Code',
            'Goals & limits for Claude Code',
            'How I learn for Claude Code',
            'My work for Claude Code',
            'What I care about for Claude Code',
            'My schedule for Claude Code',
            'Where I am for Claude Code',
            'Access & wellbeing, private, for Claude Code',
        ]);
        expect(within(card).getByText('Private')).toBeInTheDocument();
        expect(screen.queryByText(/shopping/i)).not.toBeInTheDocument();
        expect(areaSwitch('How I like to talk')).toHaveAttribute('aria-checked', 'true');
        expect(areaSwitch('My schedule')).toHaveAttribute('aria-checked', 'false');
    });

    it('disables areas the app never asked for', () => {
        show();
        expect(areaSwitch('My work')).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getAllByText("Claude Code didn't ask for this")).toHaveLength(4);
    });

    it('saves an area as soon as it is switched on, then confirms', async () => {
        show();
        fireEvent.click(areaSwitch('My schedule'));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledOnce());
        expect(submitted().hcp?.categories).toEqual([
            'general_preferences',
            'coordination_context',
        ]);
        // The grant keeps its duration: no expiresAt or oneTime goes with the change.
        expect(state.updateTerms.mock.calls[0][0]).not.toHaveProperty('expiresAt');
        expect(state.updateTerms.mock.calls[0][0]).not.toHaveProperty('oneTime');
        expect(state.allowHcp).toHaveBeenCalledWith(expect.anything(), {
            contractUri: 'lc:network:localhost%3A4000/trpc:contract:claude',
            existingOnly: true,
        });
        await waitFor(() =>
            expect(state.presentToast).toHaveBeenCalledWith('Updated what Claude Code can see', {
                type: 'success',
            })
        );
    });

    it('saves an area switched off and keeps a hidden Shopping choice', async () => {
        state.records = [record({ hcp: ['general_preferences', 'purchase_history_preferences'] })];
        show();
        fireEvent.click(areaSwitch('How I like to talk'));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledOnce());
        expect(submitted().hcp?.categories).toEqual(['purchase_history_preferences']);
        expect(state.allowHcp).not.toHaveBeenCalled();
    });

    it('turns an area an OAuth app cannot use back off and says to sign in again', async () => {
        state.records = [record({ oauth: true })];
        state.cannotUse.mockResolvedValue(['coordination_context']);
        show();
        fireEvent.click(areaSwitch('My schedule'));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(2));
        expect(submitted(1).hcp?.categories).toEqual(['general_preferences']);
        expect(state.presentToast).toHaveBeenCalledWith(
            "Claude Code can't use My schedule yet. Sign in to Claude Code again to add it.",
            { type: 'error', hasDismissButton: true }
        );
    });

    it('reverts the switch and shows an error when saving fails', async () => {
        state.updateTerms.mockRejectedValue(new Error('offline'));
        show();
        fireEvent.click(areaSwitch('My schedule'));
        await waitFor(() =>
            expect(state.presentToast).toHaveBeenCalledWith(
                'Something went wrong. Please try again.',
                { type: 'error', hasDismissButton: true }
            )
        );
        expect(areaSwitch('My schedule')).toHaveAttribute('aria-checked', 'false');
    });

    it('puts the terms back when the grant step after them fails', async () => {
        state.allowHcp.mockRejectedValue(new Error('grant failed'));
        show();
        fireEvent.click(areaSwitch('My schedule'));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(2));
        expect(submitted(0).hcp?.categories).toEqual([
            'general_preferences',
            'coordination_context',
        ]);
        expect(submitted(1).hcp?.categories).toEqual(['general_preferences']);
        await waitFor(() =>
            expect(state.presentToast).toHaveBeenCalledWith(
                'Something went wrong. Please try again.',
                { type: 'error', hasDismissButton: true }
            )
        );
    });

    it('moves focus with arrow keys without saving an access level', () => {
        show();
        const group = screen.getByRole('radiogroup', { name: 'How this app can add Achievement' });
        const [off, suggest] = within(group).getAllByRole('radio');
        fireEvent.keyDown(off, { key: 'ArrowRight' });
        expect(suggest).toHaveFocus();
        fireEvent.keyDown(suggest, { key: 'ArrowRight' });
        expect(off).toHaveFocus();
        expect(state.updateTerms).not.toHaveBeenCalled();
    });

    it('offers Off and Suggest only for credentials and saves the access level', async () => {
        show();
        const group = screen.getByRole('radiogroup', { name: 'How this app can add Achievement' });
        expect(
            within(group)
                .getAllByRole('radio')
                .map(radio => radio.textContent)
        ).toEqual(['Off', 'Suggest only']);
        fireEvent.click(within(group).getByRole('radio', { name: 'Suggest only' }));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledOnce());
        expect(submitted().write.credentials.categories.Achievement).toBe(true);
        expect(submitted().write.credentials.canWrite?.Achievement).toBe(false);
    });

    it('keeps Add directly visible only when it already applies', () => {
        state.records = [record({ write: { Achievement: true } })];
        show();
        const group = screen.getByRole('radiogroup', { name: 'How this app can add Achievement' });
        expect(within(group).getByRole('radio', { name: 'Add directly' })).toHaveAttribute(
            'aria-checked',
            'true'
        );
    });

    it('shows how the app can add to Your info without letting it change', () => {
        show();
        const group = screen.getByRole('radiogroup', { name: 'How this app can add Your info' });
        expect(within(group).getByRole('radio', { name: 'Suggest only' })).toBeDisabled();
        expect(screen.queryByRole('radio', { name: 'Add directly' })).not.toBeInTheDocument();
        expect(
            screen.getByText('Suggestions wait in Your info until you accept them.')
        ).toBeInTheDocument();
    });

    it('leaves a For how long section for the duration', () => {
        show();
        expect(
            within(screen.getByTestId('app-detail-duration')).getByText('Until you stop sharing')
        ).toBeInTheDocument();
    });

    it('stops sharing after the confirm and returns to Privacy & Data', async () => {
        show();
        fireEvent.click(screen.getByRole('button', { name: 'Stop sharing' }));
        const { unmount } = render(<>{state.modal}</>);
        expect(
            screen.getByText(
                "Stop sharing with Claude Code? It won't see anything new, but it may keep what it already saw."
            )
        ).toBeInTheDocument();
        fireEvent.click(
            within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Stop sharing' })
        );
        await waitFor(() => expect(state.withdraw).toHaveBeenCalledWith(TERMS_URI));
        expect(state.presentToast).toHaveBeenCalledWith('Stopped sharing with Claude Code', {
            type: 'success',
        });
        unmount();
        expect(await screen.findByText('Privacy hub')).toBeInTheDocument();
    });

    it('shows how many referral outcomes the app has', () => {
        const base = record() as { terms: ConsentFlowTerms };
        state.records = [{ ...base, terms: { ...base.terms, outcomes: ['lc:outcome:1'] } }];
        show();
        expect(screen.getByText('Selected outcomes: 1')).toBeInTheDocument();
    });

    it('leaves out What it can see when the app reads nothing', () => {
        const base = record() as { contract: { contract: Record<string, unknown> } };
        const { hcp: _hcp, ...noHcp } = base.contract.contract;
        state.records = [{ ...base, contract: { ...base.contract, contract: noHcp } }];
        show();
        expect(screen.getByRole('heading', { name: 'Claude Code', level: 1 })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'What it can see' })).not.toBeInTheDocument();
        expect(screen.queryByTestId('app-detail-your-info')).not.toBeInTheDocument();
    });

    it('shows What it can see when the app reads Your info', () => {
        show();
        expect(screen.getByRole('heading', { name: 'What it can see' })).toBeInTheDocument();
    });

    it('goes to Privacy & Data on Back when the page was opened from an outside link', () => {
        // The browser has history from another site, but the app has none.
        const length = vi.spyOn(window.history, 'length', 'get').mockReturnValue(3);
        show();
        fireEvent.click(screen.getByRole('button', { name: 'Privacy & Data' }));
        expect(screen.getByText('Privacy hub')).toBeInTheDocument();
        length.mockRestore();
    });

    it('goes back within the app on Back when it came from Privacy & Data', () => {
        show(TERMS_URI, ['/privacy-and-data']);
        fireEvent.click(screen.getByRole('button', { name: 'Privacy & Data' }));
        expect(screen.getByText('Privacy hub')).toBeInTheDocument();
    });

    it('shows the recipient review on the first save of a visit only', async () => {
        const view = show();
        fireEvent.click(areaSwitch('My schedule'));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(1));
        expect(state.reviewAudience).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(areaSwitch('Access & wellbeing')).not.toBeDisabled());
        fireEvent.click(areaSwitch('Access & wellbeing'));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(2));
        expect(state.reviewAudience).toHaveBeenCalledTimes(1);
        // A new visit asks again.
        view.unmount();
        show();
        fireEvent.click(areaSwitch('My schedule'));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(3));
        expect(state.reviewAudience).toHaveBeenCalledTimes(2);
    });

    it('shows the review again when the recipients change during a visit', async () => {
        show();
        fireEvent.click(areaSwitch('My schedule'));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(1));
        state.audience = { ...state.audience, recipients: [{ did: 'did:web:someone-new' }] };
        await waitFor(() => expect(areaSwitch('Access & wellbeing')).not.toBeDisabled());
        fireEvent.click(areaSwitch('Access & wellbeing'));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(2));
        expect(state.reviewAudience).toHaveBeenCalledTimes(2);
    });

    it('reverts quietly when the recipient review is cancelled', async () => {
        state.reviewAudience.mockRejectedValue(new Error('Sharing canceled.'));
        show();
        fireEvent.click(areaSwitch('My schedule'));
        await waitFor(() => expect(state.reviewAudience).toHaveBeenCalledOnce());
        await waitFor(() =>
            expect(areaSwitch('My schedule')).toHaveAttribute('aria-checked', 'false')
        );
        await waitFor(() => expect(areaSwitch('My schedule')).not.toBeDisabled());
        expect(state.updateTerms).not.toHaveBeenCalled();
        expect(state.presentToast).not.toHaveBeenCalled();
        // Cancelling isn't confirming: the next save asks again.
        state.reviewAudience.mockResolvedValue(undefined);
        fireEvent.click(areaSwitch('My schedule'));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledOnce());
        expect(state.reviewAudience).toHaveBeenCalledTimes(2);
    });

    it('says when the app is not connected anymore', () => {
        state.records = [];
        show();
        expect(screen.getByText("This app isn't connected anymore")).toBeInTheDocument();
    });

    describe('AI sessions: changes from one modal', () => {
        const AI = ['AI Summary', 'AI Topic'];
        const OFF = { shareAll: false, sharing: false, shared: [] };
        // The setter the modal holds for one category, built as ConsentFlowReadSharing builds
        // it, from the read setter of the render when the modal opened.
        const modalSetter = (category: string) => {
            const updateSlice = curriedStateSlice(state.setRead!);
            const updateCredentials = updateSlice('credentials');
            const updateCategories = curriedStateSlice(updateCredentials)('categories');
            return curriedStateSlice(updateCategories)(category);
        };
        const sharing = (terms: ConsentFlowTerms) =>
            Object.fromEntries(AI.map(c => [c, terms.read.credentials.categories[c]?.sharing]));
        const current = () => (state.records[0] as { terms: ConsentFlowTerms }).terms;
        // Like the real save: the record is refetched before updateTerms resolves.
        const persist = (input: { terms: ConsentFlowTerms }) => {
            state.records = [{ ...(state.records[0] as object), terms: input.terms }];
            return true;
        };

        beforeEach(() => {
            state.records = [record({ reads: AI })];
            state.updateTerms.mockImplementation(async input => persist(input));
        });

        it('keeps both when two are turned off one after the other', async () => {
            show();
            const [summary, topic] = AI.map(modalSetter);
            act(() => summary(OFF));
            await waitFor(() => expect(state.presentToast).toHaveBeenCalledTimes(1));
            act(() => topic(OFF));
            await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(2));
            expect(sharing(submitted(1))).toEqual({ 'AI Summary': false, 'AI Topic': false });
            expect(sharing(current())).toEqual({ 'AI Summary': false, 'AI Topic': false });
        });

        it('keeps both when the second is turned off while the first is saving', async () => {
            let release = () => {};
            state.updateTerms.mockImplementationOnce(async input => {
                await new Promise<void>(resolve => {
                    release = resolve;
                });
                return persist(input);
            });
            show();
            const [summary, topic] = AI.map(modalSetter);
            act(() => summary(OFF));
            await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(1));
            act(() => topic(OFF));
            // One save at a time: the second waits for the first.
            await new Promise(resolve => setTimeout(resolve, 20));
            expect(state.updateTerms).toHaveBeenCalledTimes(1);
            release();
            await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(2));
            expect(sharing(submitted(0))).toEqual({ 'AI Summary': false, 'AI Topic': true });
            expect(sharing(submitted(1))).toEqual({ 'AI Summary': false, 'AI Topic': false });
            expect(sharing(current())).toEqual({ 'AI Summary': false, 'AI Topic': false });
        });

        it('keeps the URIs live sync filled in when another change follows', async () => {
            state.records = [record({ reads: ['Achievement', ...AI], liveSync: false })];
            state.liveUris = { Achievement: ['urn:cred:1', 'urn:cred:2'] };
            show();
            const achievement = modalSetter('Achievement');
            const [summary] = AI.map(modalSetter);
            act(() => achievement({ shareAll: true, sharing: true, shared: [] }));
            act(() => summary(OFF));
            await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(2));
            expect(state.updateTerms.mock.calls[0][0].shareAllCategories).toEqual(['Achievement']);
            expect(submitted(1).read.credentials.categories.Achievement).toEqual({
                shareAll: true,
                sharing: true,
                shared: ['urn:cred:1', 'urn:cred:2'],
            });
        });

        it('closes the modal when a change from it does not save', async () => {
            state.updateTerms.mockRejectedValueOnce(new Error('offline'));
            show();
            const [summary, topic] = AI.map(modalSetter);
            act(() => summary(OFF));
            await waitFor(() => expect(state.closeModal).toHaveBeenCalledOnce());
            act(() => topic(OFF));
            await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(2));
            await waitFor(() => expect(state.presentToast).toHaveBeenCalledTimes(2));
            expect(state.closeModal).toHaveBeenCalledOnce();
        });

        it('closes the modal when the recipient review is cancelled', async () => {
            state.reviewAudience.mockRejectedValueOnce(new Error('Sharing canceled.'));
            show();
            const [summary] = AI.map(modalSetter);
            act(() => summary(OFF));
            await waitFor(() => expect(state.closeModal).toHaveBeenCalledOnce());
            expect(state.updateTerms).not.toHaveBeenCalled();
        });

        it('saves the second on its own when the first fails', async () => {
            state.updateTerms.mockRejectedValueOnce(new Error('offline'));
            show();
            const [summary, topic] = AI.map(modalSetter);
            act(() => summary(OFF));
            act(() => topic(OFF));
            await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(2));
            expect(sharing(submitted(1))).toEqual({ 'AI Summary': true, 'AI Topic': false });
            expect(sharing(current())).toEqual({ 'AI Summary': true, 'AI Topic': false });
            await waitFor(() =>
                expect(state.presentToast).toHaveBeenCalledWith(
                    'Something went wrong. Please try again.',
                    {
                        type: 'error',
                        hasDismissButton: true,
                    }
                )
            );
        });
    });

    describe('For how long', () => {
        const CONTRACT = 'lc:network:localhost%3A4000/trpc:contract:claude';
        const duration = () => screen.getByTestId('app-detail-duration');

        it('shows when the HCP grant ends for an ongoing consent with a 4-hour grant', () => {
            const grantEnds = '2026-12-15T21:00:00.000Z';
            state.grants = [
                {
                    grantId: 'g0',
                    client: { id: 'did:web:agent', name: 'Claude Code' },
                    source: { type: 'consentflow', contractUri: CONTRACT },
                    expiresAt: grantEnds,
                },
            ];
            show();
            expect(within(duration()).getByText(untilText(grantEnds))).toBeInTheDocument();
            expect(within(duration()).queryByText('Until you stop sharing')).toBeNull();
        });

        it("shows the consent's end for an ongoing grant under a time-limited consent", () => {
            const consentEnds = '2027-01-01T00:00:00.000Z';
            state.records = [record({ expiresAt: consentEnds })];
            state.grants = [
                {
                    grantId: 'g0',
                    client: { id: 'did:web:agent', name: 'Claude Code' },
                    source: { type: 'consentflow', contractUri: CONTRACT },
                    expiresAt: null,
                },
            ];
            show();
            expect(within(duration()).getByText(untilText(consentEnds))).toBeInTheDocument();
        });

        it('shows when the contract ends for an ongoing consent and grant', () => {
            const contractEnds = '2026-12-20T00:00:00.000Z';
            const base = record();
            state.records = [{ ...base, contract: { ...base.contract, expiresAt: contractEnds } }];
            state.grants = [
                {
                    grantId: 'g0',
                    client: { id: 'did:web:agent', name: 'Claude Code' },
                    source: { type: 'consentflow', contractUri: CONTRACT },
                    expiresAt: null,
                },
            ];
            show();
            expect(within(duration()).getByText(untilText(contractEnds))).toBeInTheDocument();
        });

        it('shows whichever ends first, the consent or a temporary grant', () => {
            const consentEnds = '2026-12-15T19:00:00.000Z';
            state.records = [record({ expiresAt: consentEnds })];
            state.grants = [
                {
                    grantId: 'g0',
                    client: { id: 'did:web:agent', name: 'Claude Code' },
                    source: { type: 'consentflow', contractUri: CONTRACT },
                    expiresAt: '2026-12-15T21:00:00.000Z',
                },
            ];
            show();
            expect(within(duration()).getByText(untilText(consentEnds))).toBeInTheDocument();
        });

        it('claims no end while the grants load', () => {
            state.grantsPending = true;
            show();
            expect(within(duration()).queryByText(/^Until/)).toBeNull();
        });

        it("uses the consent's end when no grant comes from this contract", () => {
            const consentEnds = '2027-01-01T00:00:00.000Z';
            state.records = [record({ expiresAt: consentEnds })];
            state.grants = [
                {
                    grantId: 'g0',
                    client: { id: 'did:web:agent', name: 'Claude Code' },
                    source: { type: 'consentflow', contractUri: 'lc:other:contract:x' },
                    expiresAt: '2026-12-15T21:00:00.000Z',
                },
                {
                    grantId: 'g0',
                    client: { id: 'did:web:agent', name: 'Claude Code' },
                    source: { type: 'direct' },
                    expiresAt: null,
                },
            ];
            show();
            expect(within(duration()).getByText(untilText(consentEnds))).toBeInTheDocument();
        });
    });

    describe('reading and suggesting', () => {
        it('never shows a suggest-only area as on under What it can see', () => {
            state.records = [
                record({
                    hcp: ['general_preferences', 'coordination_context'],
                    categoryActions: { coordination_context: ['write'] },
                }),
            ];
            show();
            expect(areaSwitch('My schedule')).toHaveAttribute('aria-checked', 'false');
            expect(areaSwitch('My schedule')).toHaveAttribute('aria-disabled', 'true');
            expect(
                screen.getByText('Claude Code can only suggest additions here')
            ).toBeInTheDocument();
            // Its choice still stands, so the app can still suggest there.
            expect(
                screen.getByText('Suggestions wait in Your info until you accept them.')
            ).toBeInTheDocument();
        });

        it('leaves a suggest-only area chosen when another area is turned off', async () => {
            state.records = [
                record({
                    hcp: ['general_preferences', 'coordination_context'],
                    categoryActions: { coordination_context: ['write'] },
                }),
            ];
            show();
            fireEvent.click(areaSwitch('How I like to talk'));
            await waitFor(() => expect(state.updateTerms).toHaveBeenCalledOnce());
            expect(submitted().hcp?.categories).toEqual(['coordination_context']);
        });

        it('says that turning off an area the app also suggests to stops both', () => {
            show();
            expect(
                screen.getByText(
                    'Turning an area off also stops Claude Code suggesting additions to it.'
                )
            ).toBeInTheDocument();
        });

        it('says nothing about suggestions when the app only reads', () => {
            const readOnly = Object.fromEntries(
                [
                    'general_preferences',
                    'education_learner_profile',
                    'coordination_context',
                    'purchase_history_preferences',
                    'health_context',
                ].map(c => [c, ['read' as const]])
            );
            state.records = [record({ categoryActions: readOnly })];
            show();
            expect(screen.queryByText(/also stops Claude Code suggesting/)).toBeNull();
        });
    });
});

describe('AppDetailPage personal-data editor', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        state.fullEditor = null;
        state.grants = [];
        state.updateTerms.mockResolvedValue(true);
        state.reviewAudience.mockResolvedValue(undefined);
        state.cannotUse.mockResolvedValue([]);
        state.allowHcp.mockResolvedValue(undefined);
    });
    afterEach(cleanup);

    it('keeps an area turned off while saving when the editor saves a profile change', async () => {
        const base = record({ hcp: ['general_preferences', 'coordination_context'] });
        base.contract.contract.read.personal = { name: { required: false } } as never;
        state.records = [base];
        let release = () => {};
        state.updateTerms.mockImplementationOnce(
            () =>
                new Promise(resolve => {
                    release = () => resolve(true);
                })
        );
        show();
        fireEvent.click(areaSwitch('How I like to talk'));
        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(1));

        // While that saves, open the editor and save a profile change in it.
        fireEvent.click(screen.getByRole('button', { name: /personal/i }));
        render(<>{state.modal}</>);
        const opened = state.fullEditor!;
        const edited = structuredClone(opened.terms);
        edited.read.personal = { name: 'Ada' };
        const saving = act(() => opened.onSubmitTerms(edited, opened.terms));
        release();
        await saving;

        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(2));
        expect(submitted(1).hcp?.categories).toEqual(['coordination_context']);
        expect(submitted(1).read.personal).toEqual({ name: 'Ada' });
    });
});

describe('AppDetailPage HCP activity', () => {
    const CONTRACT = 'lc:network:localhost%3A4000/trpc:contract:claude';
    const read = (eventId: string, grantId: string) => ({
        eventId,
        eventType: 'context.read',
        timestamp: '2026-12-15T18:00:00.000Z',
        participants: {
            initiator: { role: 'context-client', id: 'did:web:agent' },
            authorizingPrincipal: { id: 'did:web:me' },
            provider: { id: 'did:web:lc' },
        },
        entryId: null,
        categories: ['general_preferences'],
        purpose: null,
        purposeDescription: null,
        grantId,
        data: {},
    });

    beforeEach(() => {
        vi.clearAllMocks();
        state.records = [record()];
        state.grantsPending = false;
        state.grants = [
            {
                grantId: 'mine',
                client: { id: 'did:web:agent', name: 'Claude Code' },
                source: { type: 'consentflow', contractUri: CONTRACT, contractVersion: 1 },
                expiresAt: null,
            },
            {
                grantId: 'theirs',
                client: { id: 'did:web:other', name: 'Other App' },
                source: {
                    type: 'consentflow',
                    contractUri: 'lc:other:contract',
                    contractVersion: 1,
                },
                expiresAt: null,
            },
        ];
    });
    afterEach(() => {
        cleanup();
        state.grantsByStatus = {};
        state.grantsUpdatedAt = {};
        state.activityHasMore = false;
    });

    it('does not say the app never used Your info while older history is still to load', () => {
        state.events = [read('e2', 'theirs')];
        state.activityHasMore = true;
        show();
        const card = screen.getByTestId('app-detail-hcp-activity');
        expect(
            within(card).getByText('No activity from Claude Code in what has loaded so far.')
        ).toBeInTheDocument();
        expect(card).not.toHaveTextContent("hasn't used Your info");
        expect(within(card).getByRole('button', { name: 'Show more' })).toBeInTheDocument();
    });

    it('fetches a stopped list again when a grant ran out while it loaded', () => {
        // The expired list loaded before the active one settled 'mine' as expired, so
        // neither holds it and its read matches no grant.
        const [mine, theirs] = state.grants;
        state.events = [read('e1', 'mine')];
        state.grantsByStatus = { active: [theirs], revoked: [], expired: [] };
        // The revoked list loaded after it, so only the expired one is fetched again.
        state.grantsUpdatedAt = { active: 2, revoked: 3, expired: 1 };
        show();
        let card = screen.getByTestId('app-detail-hcp-activity');
        expect(card).not.toHaveTextContent("hasn't used Your info");
        expect(card).toHaveTextContent('No activity from Claude Code in what has loaded so far.');
        expect(state.refetchGrants.mock.calls.map(([status]) => status)).toEqual(['expired']);

        // Fetched again, the expired list has it: its read shows, with no further fetch.
        cleanup();
        state.refetchGrants.mockClear();
        state.grantsByStatus = { active: [theirs], revoked: [], expired: [mine] };
        state.grantsUpdatedAt = { active: 2, revoked: 3, expired: 3 };
        show();
        card = screen.getByTestId('app-detail-hcp-activity');
        expect(within(card).getAllByRole('listitem')).toHaveLength(1);
        expect(state.refetchGrants).not.toHaveBeenCalled();
    });

    it("lists this app's HCP audit events and keeps the xAPI activity link", () => {
        state.events = [read('e1', 'mine'), read('e2', 'theirs')];
        show();
        const card = screen.getByTestId('app-detail-hcp-activity');
        const items = within(card).getAllByRole('listitem');
        expect(items).toHaveLength(1);
        expect(items[0]).toHaveTextContent('Claude Code');
        expect(card).not.toHaveTextContent('Other App');
        expect(
            screen.getByRole('button', { name: 'See all Claude Code activity' })
        ).toBeInTheDocument();
    });

    it('says when the app has not used Your info', () => {
        state.events = [read('e2', 'theirs')];
        show();
        expect(
            within(screen.getByTestId('app-detail-hcp-activity')).getByText(
                "Claude Code hasn't used Your info yet."
            )
        ).toBeInTheDocument();
    });

    it('waits for the grant lists before saying anything about the activity', () => {
        state.events = [read('e1', 'mine')];
        state.grantsPending = true;
        show();
        const card = screen.getByTestId('app-detail-hcp-activity');
        expect(within(card).getByRole('status')).toHaveTextContent('Loading');
        expect(within(card).queryByRole('listitem')).toBeNull();
        expect(card).not.toHaveTextContent("hasn't used Your info");
    });

    it("says the history is incomplete, with a retry, when an event's grant lookup fails", () => {
        // The app's grant was revoked, and the revoked list fails to load.
        state.grants = [];
        state.grantsFailed = ['revoked'];
        state.events = [read('e1', 'mine')];
        show();
        const card = screen.getByTestId('app-detail-hcp-activity');
        expect(card).not.toHaveTextContent("hasn't used Your info");
        expect(within(card).getByRole('status')).toHaveTextContent(
            "Some of Claude Code's activity couldn't load"
        );
        fireEvent.click(within(card).getByRole('button', { name: 'Try Again' }));
        expect(state.refetchGrants).toHaveBeenCalledExactlyOnceWith('revoked');
    });

    it('shows no HCP activity for an app without Your info access', () => {
        const base = record();
        const { hcp: _hcp, ...noHcp } = base.contract.contract;
        state.records = [{ ...base, contract: { ...base.contract, contract: noHcp } }];
        show();
        expect(screen.queryByTestId('app-detail-hcp-activity')).toBeNull();
    });
});

describe('AppDetailPage time limit picker', () => {
    const CONTRACT = 'lc:network:localhost%3A4000/trpc:contract:claude';
    const issuedAt = new Date(Date.now() - 10 * 60_000).toISOString();
    const held = (contractUri = CONTRACT, hours = 1, duration: string | null = null) => ({
        grantId: 'g1',
        client: { id: 'did:web:agent', name: 'Claude Code' },
        source: { type: 'consentflow', contractUri, contractVersion: 1 },
        grantType: 'temporary',
        issuedAt,
        expiresAt: new Date(Date.parse(issuedAt) + hours * 3600_000).toISOString(),
        duration,
    });
    const picker = () =>
        within(screen.getByTestId('app-detail-duration')).queryByRole('radiogroup');

    beforeEach(() => {
        vi.clearAllMocks();
        state.records = [record()];
        state.grantsPending = false;
        state.grantsFailed = [];
        state.events = [];
        state.allowHcp.mockResolvedValue({ granted: 1 });
        state.setGrantDuration.mockResolvedValue(undefined);
    });
    afterEach(cleanup);

    it('starts from the duration the grant keeps, not the span a re-issue left it', () => {
        // Re-issued 10 minutes ago with its 4 hour predecessor's end 30 minutes away: the
        // span alone reads as 1 hour.
        state.grants = [held(CONTRACT, 40 / 60, '4h')];
        show();
        expect(within(picker()!).getByRole('radio', { name: '4 hours' })).toHaveAttribute(
            'aria-checked',
            'true'
        );
    });

    it("shows the app's current length, up to the contract's, and re-issues its grant for a new one", async () => {
        state.grants = [held()];
        show();
        const group = picker()!;
        const options = within(group).getAllByRole('radio');
        expect(options.map(option => option.textContent)).toEqual([
            '1 hour',
            '4 hours',
            '24 hours',
        ]);
        expect(within(group).getByRole('radio', { name: '1 hour' })).toHaveAttribute(
            'aria-checked',
            'true'
        );

        fireEvent.click(within(group).getByRole('radio', { name: '24 hours' }));
        await waitFor(() => expect(state.allowHcp).toHaveBeenCalledOnce());
        expect(state.allowHcp.mock.calls[0][1]).toEqual({
            contractUri: CONTRACT,
            client: 'did:web:agent',
            duration: '24h',
            // The grant shown, so one stopped meanwhile is not brought back.
            replaces: 'g1',
        });
        expect(state.updateTerms).not.toHaveBeenCalled();
    });

    it('offers no pick when the app holds no grant under this contract', () => {
        state.grants = [held('lc:other:contract')];
        show();
        expect(picker()).toBeNull();
    });

    it("changes an OAuth app's sign-in grant in place, with no new sign-in", async () => {
        state.records = [record({ oauth: true })];
        state.grants = [held('lc:network:localhost%3A4000/trpc:contract:hcp-oauth-abc', 1, '1h')];
        show();
        const group = picker()!;
        expect(within(group).getByRole('radio', { name: '1 hour' })).toHaveAttribute(
            'aria-checked',
            'true'
        );
        fireEvent.click(within(group).getByRole('radio', { name: '24 hours' }));
        await waitFor(() => expect(state.setGrantDuration).toHaveBeenCalledOnce());
        expect(state.setGrantDuration.mock.calls[0][1]).toEqual({
            grantId: 'g1',
            duration: '24h',
        });
        expect(state.allowHcp).not.toHaveBeenCalled();
    });
});
