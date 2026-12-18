import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { createTestHistory, TestRouter } from 'learn-card-base/test-utils/testRouter';
import type { ConsentFlowContractDetails, ConsentFlowTermsStatus } from '@learncard/types';
import useConsentFlow from './useConsentFlow';

const state = vi.hoisted(() => ({
    status: 'live' as ConsentFlowTermsStatus,
    closeAllModals: vi.fn(),
    newModal: vi.fn(),
    updateTermsMutation: vi.fn(),
}));
const contract = {
    uri: 'lc:contract',
    name: 'Partner request',
    owner: { did: 'did:example:partner' },
} as ConsentFlowContractDetails;
vi.mock('learn-card-base', () => ({
    useModal: () => ({ newModal: state.newModal, closeAllModals: state.closeAllModals }),
    useContract: () => ({}),
    useConsentedContracts: () => ({
        data: [{ uri: 'lc:terms', contract, status: state.status }],
    }),
    useUpdateTerms: () => ({ mutateAsync: state.updateTermsMutation }),
    ModalTypes: { Cancel: 'cancel', FullScreen: 'fullscreen' },
    getLogger: () => ({ info: vi.fn() }),
}));
vi.mock('./FullScreenConsentFlow', () => ({ default: () => null }));
vi.mock('./GameFlow/FullScreenGameFlow', () => ({ default: () => null }));

const Launcher = () => {
    const { openConsentFlowModal } = useConsentFlow(contract);
    return <button onClick={() => openConsentFlowModal()}>Open request</button>;
};

beforeEach(() => {
    vi.clearAllMocks();
    state.status = 'live';
});
afterEach(cleanup);

it.each(['needs_reconsent', 'suspended'] as const)(
    'opens the required review for a %s connection before showing ordinary consent',
    async status => {
        state.status = status;
        const history = createTestHistory({ initialEntries: ['/consent-flow'] });
        render(
            <TestRouter history={history}>
                <Launcher />
            </TestRouter>
        );
        fireEvent.click(screen.getByRole('button', { name: 'Open request' }));
        await waitFor(() => expect(history.location.pathname).toBe('/consent-flow/review'));
        expect(new URLSearchParams(history.location.search).get('uri')).toBe(contract.uri);
        expect(state.closeAllModals).toHaveBeenCalledOnce();
        expect(state.newModal).not.toHaveBeenCalled();
    }
);

it('keeps an already approved connection on the ordinary consent path', async () => {
    const history = createTestHistory({ initialEntries: ['/consent-flow'] });
    render(
        <TestRouter history={history}>
            <Launcher />
        </TestRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open request' }));
    await waitFor(() => expect(state.newModal).toHaveBeenCalledOnce());
    expect(history.location.pathname).toBe('/consent-flow');
    expect(state.closeAllModals).not.toHaveBeenCalled();
});

const Editor = () => {
    const { updateTerms } = useConsentFlow(contract);
    return (
        <button
            onClick={() =>
                void updateTerms(
                    { read: { credentials: { categories: {} }, personal: {} } } as never,
                    { oneTimeShare: false, customDuration: '' }
                )
            }
        >
            Save
        </button>
    );
};

it('saving terms from Privacy & data leaves expiresAt out, so the consent keeps its expiry (LC-2462)', async () => {
    state.updateTermsMutation.mockResolvedValue(true);
    const history = createTestHistory({ initialEntries: ['/consent-flow'] });
    render(
        <TestRouter history={history}>
            <Editor />
        </TestRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.updateTermsMutation).toHaveBeenCalledOnce());
    expect(state.updateTermsMutation.mock.calls[0][0]).not.toHaveProperty('expiresAt');
});
