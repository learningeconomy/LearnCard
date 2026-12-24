import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ConsentFlowContractDetails, ConsentFlowTerms } from '@learncard/types';
import ConsentFlowPrivacyAndData from './ConsentFlowPrivacyAndData';
import { grantDurationLabel, grantUntilText } from '../hcp/GrantDurationPicker';

const state = vi.hoisted(() => ({
    updateTerms: vi.fn(),
    directUpdateTerms: vi.fn(),
    allowHcp: vi.fn(),
    cannotUse: vi.fn(),
    presentToast: vi.fn(),
    invalidateQueries: vi.fn(),
    grants: [] as unknown[],
    grantsPending: false,
    grantsError: false,
    consentedContract: undefined as { expiresAt?: string } | undefined,
}));

vi.mock('learn-card-base', () => ({
    ModalTypes: { Right: 'right', FullScreen: 'fullscreen' },
    useModal: () => ({ closeModal: vi.fn() }),
    useToast: () => ({ presentToast: state.presentToast }),
    ToastTypeEnum: { Success: 'success', Error: 'error' },
    useWallet: () => ({ initWallet: vi.fn() }),
    useCurrentUser: () => ({}),
    useUpdateTerms: () => ({ mutateAsync: state.directUpdateTerms, isPending: false }),
}));
vi.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: state.invalidateQueries }),
}));
vi.mock('learn-card-base/hcp/allowFromTerms', () => ({
    allowHcpFromTerms: state.allowHcp,
    categoriesTheAppCannotUse: (...args: unknown[]) => state.cannotUse(...args),
}));
vi.mock('learn-card-base/hcp/useHcp', () => ({
    useHcpGrants: () => ({
        data: state.grantsError ? undefined : state.grants,
        isPending: state.grantsPending,
        isError: state.grantsError,
    }),
}));
vi.mock('learn-card-base/config/TenantConfigProvider', () => ({
    useBrandingConfig: () => ({ name: 'LearnCard' }),
}));
vi.mock('./useConsentFlow', () => ({
    default: () => ({
        updateTerms: state.updateTerms,
        updatingTerms: false,
        consentedContract: state.consentedContract,
    }),
}));
vi.mock('../../hooks/useGuardianGate', () => ({
    default: () => ({ guardedAction: async (action: () => unknown) => action() }),
}));
vi.mock('../../helpers/contract.helpers', () => ({
    getPrivacyAndDataInfo: () => ({ name: 'Learning Economy' }),
    isVerifiableDataContractCategory: () => false,
    VERIFIABLE_DATA_CONTRACT_CATEGORIES: [],
}));
vi.mock('../../i18n/TransP', () => ({ default: () => null }));
vi.mock('./PrivacyAndDataHeader', () => ({ default: () => null }));
vi.mock('./ContractPermissionsAndDetailsText', () => ({ default: () => null }));
vi.mock('./ConsentFlowReadSharing', () => ({ default: () => null }));
vi.mock('./ConsentFlowWriteSharing', () => ({ default: () => null }));
vi.mock('./ConsentFlowVerifiableDataSharingItem', () => ({ default: () => null }));
vi.mock('./ConsentFlowFooter', () => ({
    default: ({
        actionButtonText,
        actionButtonDisabled,
        onActionButtonClick,
    }: {
        actionButtonText: string;
        actionButtonDisabled: boolean;
        onActionButtonClick: () => void;
    }) => (
        <button disabled={actionButtonDisabled} onClick={onActionButtonClick}>
            {actionButtonText}
        </button>
    ),
}));

const contractDetails = {
    uri: 'lc:contract:insights',
    name: 'Learning Economy',
    owner: { did: 'did:example:owner' },
    contract: {
        read: { credentials: { categories: {} }, personal: {} },
        write: {
            credentials: {
                categories: {
                    Achievement: { required: false },
                    'AI Insight': { required: true },
                },
            },
            personal: {},
        },
    },
} as ConsentFlowContractDetails;

const showPrivacyAndData = (categories: Record<string, boolean>, direct = false) => {
    const terms: ConsentFlowTerms = {
        read: { credentials: { categories: {} }, personal: {} },
        write: { credentials: { categories }, personal: {} },
    };

    return render(
        <ConsentFlowPrivacyAndData
            contractDetails={contractDetails}
            terms={terms}
            setTerms={vi.fn()}
            isPostConsent
            termsUri={direct ? 'lc:terms:insights' : undefined}
        />
    );
};

describe('ConsentFlowPrivacyAndData write permissions', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        state.updateTerms.mockResolvedValue(undefined);
        state.directUpdateTerms.mockResolvedValue(undefined);
    });

    afterEach(cleanup);

    it.each([
        { categories: { Achievement: true, 'AI Insight': true }, checked: true },
        { categories: { Achievement: false, 'AI Insight': false }, checked: false },
        { categories: { Achievement: false, 'AI Insight': true }, checked: false },
    ])('opens with Allow All checked=$checked', ({ categories, checked }) => {
        showPrivacyAndData(categories);

        expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', String(checked));
        const toggleRow = screen.getByRole('switch').parentElement!;
        expect(within(toggleRow).getByText(checked ? 'Active' : 'Off')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    it.each([false, true])(
        'leaves expiresAt out when saving, so a time-limited consent keeps its expiry (LC-2462, direct update=%s)',
        async direct => {
            const until = '2999-01-01T00:00:00.000Z';
            state.consentedContract = { expiresAt: until };
            showPrivacyAndData({ Achievement: false, 'AI Insight': true }, direct);
            fireEvent.click(screen.getByRole('switch'));
            fireEvent.click(screen.getByRole('button', { name: 'Save' }));

            const update = direct ? state.directUpdateTerms : state.updateTerms;
            await waitFor(() => expect(update).toHaveBeenCalledOnce());
            if (direct) expect(update.mock.calls[0][0]).not.toHaveProperty('expiresAt');
            else expect(update).toHaveBeenCalledOnce();
            state.consentedContract = undefined;
        }
    );

    it.each([
        { direct: false, enabled: false },
        { direct: false, enabled: true },
        { direct: true, enabled: false },
        { direct: true, enabled: true },
    ])(
        'toggles Allow All from $enabled and saves required access (direct update=$direct)',
        async ({ direct, enabled }) => {
            showPrivacyAndData({ Achievement: enabled, 'AI Insight': true }, direct);

            fireEvent.click(screen.getByRole('switch'));
            expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', String(!enabled));
            fireEvent.click(screen.getByRole('button', { name: 'Save' }));

            const update = direct ? state.directUpdateTerms : state.updateTerms;
            await waitFor(() => expect(update).toHaveBeenCalledOnce());
            const savedTerms = direct ? update.mock.calls[0][0].terms : update.mock.calls[0][0];
            expect(savedTerms.write.credentials.categories).toEqual({
                Achievement: !enabled,
                'AI Insight': true,
            });
            // LC-2423: a category Allow All turns on starts as Suggest only.
            expect(savedTerms.write.credentials.canWrite).toEqual(
                enabled ? undefined : { Achievement: false }
            );
        }
    );
});

describe('ConsentFlowPrivacyAndData HCP access (LC-2421)', () => {
    const hcpDetails = {
        ...contractDetails,
        contract: {
            read: { credentials: { categories: {} }, personal: {} },
            write: { credentials: { categories: {} }, personal: {} },
            hcp: {
                agents: ['did:key:z6MkAgent'],
                categories: ['goals_and_constraints', 'health_context'],
                actions: ['read'],
                purposes: [{ code: 'https://purpose.example/x', description: 'Tutoring' }],
                duration: 'ongoing',
            },
        },
    } as unknown as ConsentFlowContractDetails;

    const showHcp = (chosen: string[] | undefined, details = hcpDetails) =>
        render(
            <ConsentFlowPrivacyAndData
                contractDetails={details}
                terms={{
                    read: { credentials: { categories: {} }, personal: {} },
                    write: { credentials: { categories: {} }, personal: {} },
                    ...(chosen ? { hcp: { categories: chosen } } : {}),
                }}
                setTerms={vi.fn()}
                isPostConsent
            />
        );

    beforeEach(() => {
        vi.clearAllMocks();
        state.updateTerms.mockResolvedValue(undefined);
        state.allowHcp.mockResolvedValue({ granted: 1 });
        state.cannotUse.mockResolvedValue([]);
        state.grants = [];
        state.grantsPending = false;
        state.grantsError = false;
    });
    afterEach(cleanup);

    it('hands the edit to onSubmitTerms instead of saving it itself', async () => {
        const onSubmitTerms = vi.fn().mockResolvedValue(true);
        const onSaved = vi.fn();
        const initial = {
            read: { credentials: { categories: {} }, personal: {} },
            write: { credentials: { categories: {} }, personal: {} },
            hcp: { categories: ['goals_and_constraints', 'health_context'] },
        };
        render(
            <ConsentFlowPrivacyAndData
                contractDetails={hcpDetails}
                terms={initial}
                setTerms={vi.fn()}
                isPostConsent
                embedded
                onSaved={onSaved}
                onSubmitTerms={onSubmitTerms}
            />
        );
        fireEvent.click(screen.getByRole('switch', { name: 'Health' }));
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
        const [edited, from] = onSubmitTerms.mock.calls[0];
        expect(edited.hcp).toEqual({ categories: ['goals_and_constraints'] });
        expect(from).toEqual(initial);
        expect(state.updateTerms).not.toHaveBeenCalled();
        expect(state.allowHcp).not.toHaveBeenCalled();
    });

    it('shows the handed-off save as saving, once, with the form locked until it settles', async () => {
        let settle = (_saved: boolean) => {};
        const onSubmitTerms = vi.fn(
            () =>
                new Promise<boolean>(resolve => {
                    settle = resolve;
                })
        );
        const onSaved = vi.fn();
        render(
            <ConsentFlowPrivacyAndData
                contractDetails={hcpDetails}
                terms={{
                    read: { credentials: { categories: {} }, personal: {} },
                    write: { credentials: { categories: {} }, personal: {} },
                    hcp: { categories: ['goals_and_constraints', 'health_context'] },
                }}
                setTerms={vi.fn()}
                isPostConsent
                embedded
                onSaved={onSaved}
                onSubmitTerms={onSubmitTerms}
            />
        );
        fireEvent.click(screen.getByRole('switch', { name: 'Health' }));
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        const saving = await screen.findByRole('button', { name: /Saving/ });
        expect(saving).toBeDisabled();
        fireEvent.click(saving);
        expect(onSubmitTerms).toHaveBeenCalledOnce();
        const form = screen.getByTestId('consent-privacy-and-data').querySelector('[aria-busy]')!;
        expect(form).toHaveAttribute('inert');

        // A failed save unlocks the form and keeps the edit for another try.
        act(() => settle(false));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
        expect(form).not.toHaveAttribute('inert');
        expect(screen.getByRole('switch', { name: 'Health' })).not.toBeChecked();
        expect(onSaved).not.toHaveBeenCalled();
    });

    describe('for how long (LC-2462)', () => {
        const grant = (
            contractUri: string,
            expiresAt: string | null,
            client = { id: 'did:key:z6MkAgent', name: 'Demo Tutor' }
        ) => ({
            source: { type: 'consentflow', contractUri },
            expiresAt,
            client,
        });
        const howLong = () =>
            within(screen.getByTestId('consent-hcp-access')).getByText('For how long')
                .nextElementSibling;

        it("shows when the person's live grant ends, not the contract's most", () => {
            const end = '2026-12-15T05:00:00.000Z';
            state.grants = [grant('lc:contract:other', null), grant(hcpDetails.uri, end)];
            showHcp(['goals_and_constraints']);
            expect(howLong()).toHaveTextContent(grantUntilText(end));
            expect(howLong()).not.toHaveTextContent(grantDurationLabel('ongoing'));
        });

        it('shows until they stop sharing for an ongoing grant', () => {
            state.grants = [grant(hcpDetails.uri, null)];
            showHcp(['goals_and_constraints']);
            expect(howLong()).toHaveTextContent(grantUntilText(null));
        });

        it("shows each app's own end when two apps hold grants with different expiries", () => {
            const soon = '2026-12-15T05:00:00.000Z';
            const later = '2026-12-16T05:00:00.000Z';
            state.grants = [
                grant(hcpDetails.uri, soon, { id: 'did:key:z6MkAgent', name: 'Demo Tutor' }),
                grant(hcpDetails.uri, later, { id: 'did:key:z6MkOther', name: 'Other App' }),
            ];
            showHcp(['goals_and_constraints']);
            const lines = within(howLong() as HTMLElement).getAllByRole('listitem');
            expect(lines.map(line => line.textContent)).toEqual([
                'Demo Tutor: ' + grantUntilText(soon),
                'Other App: ' + grantUntilText(later),
            ]);
        });

        describe("each grant's effective end (LC-2462 review 6359145494)", () => {
            const grantEnd = '2026-12-15T05:00:00.000Z';
            const consentEnd = '2026-12-14T20:00:00.000Z';
            const contractEnd = '2026-12-16T00:00:00.000Z';
            const withContractEnd = {
                ...hcpDetails,
                expiresAt: contractEnd,
            } as ConsentFlowContractDetails;

            afterEach(() => {
                state.consentedContract = undefined;
            });

            it('a persistent grant under an expiring consent shows the consent end', () => {
                state.consentedContract = { expiresAt: consentEnd };
                state.grants = [grant(hcpDetails.uri, null)];
                showHcp(['goals_and_constraints']);
                expect(howLong()).toHaveTextContent(grantUntilText(consentEnd));
                expect(howLong()).not.toHaveTextContent(grantUntilText(null));
            });

            it('a persistent grant under an expiring contract shows the contract end', () => {
                state.grants = [grant(hcpDetails.uri, null)];
                showHcp(['goals_and_constraints'], withContractEnd);
                expect(howLong()).toHaveTextContent(grantUntilText(contractEnd));
                expect(howLong()).not.toHaveTextContent(grantUntilText(null));
            });

            it('a temporary grant ending before the consent shows the grant end', () => {
                state.consentedContract = { expiresAt: '2026-12-20T00:00:00.000Z' };
                state.grants = [grant(hcpDetails.uri, grantEnd)];
                showHcp(['goals_and_constraints'], withContractEnd);
                expect(howLong()).toHaveTextContent(grantUntilText(grantEnd));
            });

            it('shows until they stop sharing only when the grant, consent and contract have no end', () => {
                state.grants = [grant(hcpDetails.uri, null)];
                showHcp(['goals_and_constraints']);
                expect(howLong()).toHaveTextContent(grantUntilText(null));
            });

            it('two apps each show their own effective end', () => {
                state.consentedContract = { expiresAt: consentEnd };
                const later = '2026-12-14T18:00:00.000Z';
                state.grants = [
                    grant(hcpDetails.uri, grantEnd, {
                        id: 'did:key:z6MkAgent',
                        name: 'Demo Tutor',
                    }),
                    grant(hcpDetails.uri, later, { id: 'did:key:z6MkOther', name: 'Other App' }),
                ];
                showHcp(['goals_and_constraints']);
                const lines = within(howLong() as HTMLElement).getAllByRole('listitem');
                expect(lines.map(line => line.textContent)).toEqual([
                    'Demo Tutor: ' + grantUntilText(consentEnd),
                    'Other App: ' + grantUntilText(later),
                ]);
            });
        });

        it("does not show the contract's most while the grants load", () => {
            state.grantsPending = true;
            showHcp(['goals_and_constraints']);
            expect(howLong()).toHaveTextContent('Loading...');
            expect(howLong()).not.toHaveTextContent(grantDurationLabel('ongoing'));
        });

        it("does not show the contract's most when the grants fail to load", () => {
            state.grantsError = true;
            showHcp(['goals_and_constraints']);
            expect(howLong()).toHaveTextContent('Unknown');
            expect(howLong()).not.toHaveTextContent(grantDurationLabel('ongoing'));
        });

        it("does not show the contract's most when no app holds a live grant", () => {
            showHcp(['goals_and_constraints']);
            expect(howLong()).toHaveTextContent('No apps can see your info');
            expect(howLong()).not.toHaveTextContent(grantDurationLabel('ongoing'));
        });
    });

    it('saves a category switched off without issuing another grant', async () => {
        showHcp(['goals_and_constraints', 'health_context']);
        fireEvent.click(screen.getByRole('switch', { name: 'Health' }));
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(state.updateTerms).toHaveBeenCalledOnce());
        expect(state.updateTerms.mock.calls[0][0].hcp).toEqual({
            categories: ['goals_and_constraints'],
        });
        expect(state.allowHcp).not.toHaveBeenCalled();
    });

    it('issues the grant from the saved terms when a category is switched on', async () => {
        showHcp(['goals_and_constraints']);
        fireEvent.click(screen.getByRole('switch', { name: 'Health' }));
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(state.allowHcp).toHaveBeenCalledOnce());
        expect(state.updateTerms.mock.calls[0][0].hcp).toEqual({
            categories: ['goals_and_constraints', 'health_context'],
        });
        // Only agents that already hold a grant: never the contract's other agents.
        expect(state.allowHcp.mock.calls[0][1]).toEqual({
            contractUri: 'lc:contract:insights',
            existingOnly: true,
        });
        expect(state.updateTerms.mock.invocationCallOrder[0]).toBeLessThan(
            state.allowHcp.mock.invocationCallOrder[0]
        );
        expect(state.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['hcp'] });
    });

    describe('an OAuth app stays connected (LC-2461)', () => {
        const oauthDetails = {
            ...hcpDetails,
            name: 'Claude Code',
            uri: 'lc:network:brain.example/trpc:contract:hcp-oauth-0123456789abcdef0123456789abcdef',
        } as unknown as ConsentFlowContractDetails;

        it('keeps the same grant when the app asked for the category: no new grant, no prompt', async () => {
            state.cannotUse.mockResolvedValue([]);
            showHcp(['goals_and_constraints'], oauthDetails);
            fireEvent.click(screen.getByRole('switch', { name: 'Health' }));
            fireEvent.click(screen.getByRole('button', { name: 'Save' }));

            await waitFor(() => expect(state.updateTerms).toHaveBeenCalledOnce());
            expect(state.updateTerms.mock.calls[0][0].hcp).toEqual({
                categories: ['goals_and_constraints', 'health_context'],
            });
            expect(state.cannotUse.mock.calls[0][1]).toEqual({
                contractUri: oauthDetails.uri,
                categories: ['health_context'],
            });
            // A new grant would supersede the one the host's token is bound to.
            expect(state.allowHcp).not.toHaveBeenCalled();
            await waitFor(() =>
                expect(state.presentToast).toHaveBeenCalledWith('Successfully updated!', {
                    type: 'success',
                })
            );
        });

        it('does not enable a category the app cannot use, and prompts to reconnect it', async () => {
            state.cannotUse.mockResolvedValue(['health_context']);
            showHcp(['goals_and_constraints'], oauthDetails);
            fireEvent.click(screen.getByRole('switch', { name: 'Health' }));
            fireEvent.click(screen.getByRole('button', { name: 'Save' }));

            await waitFor(() => expect(state.updateTerms).toHaveBeenCalledTimes(2));
            // The category is saved back off, never marked enabled for this app.
            expect(state.updateTerms.mock.calls[1][0].hcp).toEqual({
                categories: ['goals_and_constraints'],
            });
            expect(state.allowHcp).not.toHaveBeenCalled();
            expect(state.presentToast).toHaveBeenCalledWith(
                "Claude Code can't use Health yet. Sign in to Claude Code again to add it.",
                expect.objectContaining({ type: 'error' })
            );
            expect(state.presentToast).not.toHaveBeenCalledWith(
                'Successfully updated!',
                expect.anything()
            );
            expect(screen.getByRole('switch', { name: 'Health' })).not.toBeChecked();
        });
    });

    it('does not offer Save while an HCP-only contract has nothing switched on', () => {
        showHcp(['goals_and_constraints']);
        fireEvent.click(screen.getByRole('switch', { name: 'Goals' }));
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    it('treats terms with no hcp as everything on', async () => {
        showHcp(undefined);
        expect(screen.getByRole('switch', { name: 'Goals' })).toBeChecked();
        expect(screen.getByRole('switch', { name: 'Health' })).toBeChecked();
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });
});
