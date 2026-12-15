import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ConsentFlowTerms } from '@learncard/types';
import { clearGuardianVerification } from '../../../hooks/useGuardianGate';
import { useAppGrantEditor } from './useAppGrantEditor';
import type { ConsentedContract } from '../../../components/data-sharing/ConsentedContractRow';

/**
 * LC-2462: one save on the app page, run through the real guardian gate for a supervised
 * (child) profile with a parent PIN. Counts how many times the PIN is asked for.
 */
const state = vi.hoisted(() => ({
    pinPrompts: 0,
    sign: vi.fn(),
    hasPin: vi.fn(),
    updateTerms: vi.fn(),
    allowHcp: vi.fn(),
    cannotUse: vi.fn(),
    presentToast: vi.fn(),
}));

vi.mock('learn-card-base', () => ({
    getLogger: () => ({ warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
    switchedProfileStore: {
        use: { isSwitchedProfile: () => true, profileType: () => 'child' },
        get: { switchedDid: () => 'did:example:child' },
    },
    currentUserStore: {
        use: { parentUserDid: () => 'did:example:parent' },
        get: { parentUser: () => ({ privateKey: 'local-test-key' }) },
    },
    useModal: () => ({
        // Each newModal from the gate is one PIN prompt; the guardian enters the PIN.
        newModal: (node: React.ReactElement<{ handleOnSubmit: () => Promise<void> }>) => {
            state.pinPrompts += 1;
            queueMicrotask(() => void node.props.handleOnSubmit());
        },
        closeModal: vi.fn(),
    }),
    useWallet: () => ({
        initWallet: async () => ({
            invoke: { hasPin: state.hasPin, getDidAuthVp: state.sign },
        }),
    }),
    useGetCurrentLCNUser: () => ({ currentLCNUser: null }),
    calculateAge: () => NaN,
    ModalTypes: { FullScreen: 'FullScreen', Cancel: 'Cancel' },
    ToastTypeEnum: { Success: 'success', Error: 'error' },
    useToast: () => ({ presentToast: state.presentToast }),
    // Like the real hook: beforeSubmit runs right before the terms are written.
    useUpdateTerms: () => ({
        mutateAsync: async (input: { beforeSubmit?: () => Promise<void> }) => {
            await input.beforeSubmit?.();
            return state.updateTerms(input);
        },
    }),
}));
vi.mock('../../../components/familyCMS/FamilyBoostPreview/FamilyPin/FamilyPinWrapper', () => ({
    FamilyPinViewModeEnum: { edit: 'edit' },
    FamilyPinWrapper: () => null,
}));
vi.mock('learn-card-base/hooks/useConsentAudienceReview', () => ({
    useConsentAudienceReview: () => async () => undefined,
}));
vi.mock('learn-card-base/hcp/allowFromTerms', () => ({
    allowHcpFromTerms: (...args: unknown[]) => state.allowHcp(...args),
    categoriesTheAppCannotUse: (...args: unknown[]) => state.cannotUse(...args),
}));
vi.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('../../hcp/HcpStates', () => ({ formatWhen: (value: string) => value }));

const terms = (hcp: string[]): ConsentFlowTerms =>
    ({
        read: { credentials: { categories: {} }, personal: {} },
        write: { credentials: { categories: {} }, personal: {} },
        hcp: { categories: hcp },
    }) as ConsentFlowTerms;

const record = (oauth = false) =>
    ({
        uri: 'lc:network:localhost%3A4000/trpc:terms:app',
        status: 'live',
        contract: {
            uri: oauth
                ? 'lc:network:localhost%3A4000/trpc:contract:hcp-oauth-app'
                : 'lc:network:localhost%3A4000/trpc:contract:app',
            name: 'App',
            owner: { did: 'did:web:owner' },
            contract: {
                read: { credentials: { categories: {} }, personal: {} },
                write: { credentials: { categories: {} }, personal: {} },
                hcp: {
                    agents: ['did:web:agent'],
                    categories: ['general_preferences', 'coordination_context'],
                    actions: ['read'],
                },
            },
        },
        terms: terms(['general_preferences']),
    }) as unknown as ConsentedContract;

describe('app page save under the guardian gate', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        clearGuardianVerification();
        state.pinPrompts = 0;
        state.hasPin.mockResolvedValue(true);
        state.sign.mockImplementation(
            async ({ challenge }: { challenge: string }) => 'vp:' + challenge
        );
        state.updateTerms.mockResolvedValue(true);
        state.allowHcp.mockResolvedValue(undefined);
        state.cannotUse.mockResolvedValue([]);
    });

    it('asks a supervised account for the PIN once per save', async () => {
        const { result } = renderHook(() => useAppGrantEditor(record()));
        await act(() =>
            result.current.save(() => terms(['general_preferences', 'coordination_context']))
        );
        expect(state.updateTerms).toHaveBeenCalledOnce();
        expect(state.allowHcp).toHaveBeenCalledOnce();
        expect(state.pinPrompts).toBe(1);
        expect(state.sign).toHaveBeenCalledOnce();
    });

    it('asks once even when an OAuth app turns an area back off with a second write', async () => {
        state.cannotUse.mockResolvedValue(['coordination_context']);
        const { result } = renderHook(() => useAppGrantEditor(record(true)));
        await act(() =>
            result.current.save(() => terms(['general_preferences', 'coordination_context']))
        );
        expect(state.updateTerms).toHaveBeenCalledTimes(2);
        expect(state.pinPrompts).toBe(1);
    });

    it('asks once when the terms are put back after the grant step fails', async () => {
        state.allowHcp.mockRejectedValue(new Error('grant failed'));
        const { result } = renderHook(() => useAppGrantEditor(record()));
        await act(() =>
            result.current.save(() => terms(['general_preferences', 'coordination_context']))
        );
        expect(state.updateTerms).toHaveBeenCalledTimes(2);
        expect(state.pinPrompts).toBe(1);
    });
});
