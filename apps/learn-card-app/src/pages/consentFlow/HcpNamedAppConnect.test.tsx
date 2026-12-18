import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ConsentFlowContractDetails, ConsentFlowTerms } from '@learncard/types';
import type { HcpGrant } from 'learn-card-base/hcp/useHcp';

import HcpNamedAppConnect from './HcpNamedAppConnect';
import { namedHcpApp } from './hcpNamedApp';

const state = vi.hoisted(() => ({
    grants: [] as unknown[],
    grantsPending: false,
    grantsError: false,
    allowHcp: vi.fn(),
    presentToast: vi.fn(),
    invalidateQueries: vi.fn(),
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
vi.mock('learn-card-base/hcp/useHcp', () => ({
    useHcpGrants: () => ({
        isPending: state.grantsPending,
        isError: state.grantsError,
        data: state.grantsError ? undefined : state.grants,
    }),
}));
vi.mock('learn-card-base', () => ({
    useWallet: () => ({ initWallet: async () => ({}) }),
    useToast: () => ({ presentToast: state.presentToast }),
    ToastTypeEnum: { Error: 'error', Success: 'success' },
}));
vi.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: state.invalidateQueries }),
}));

const CONTRACT = 'lc:network:localhost%3A4324/trpc:contract:tutor';
const TUTOR = 'did:key:z6MkDemoTutor';
const OTHER = 'did:key:z6MkOtherApp';

const contractDetails = {
    uri: CONTRACT,
    name: 'Demo Tutor',
    contract: {
        hcp: {
            agents: [TUTOR, OTHER],
            categories: ['goals_and_constraints'],
            actions: ['read'],
            purposes: [{ code: 'https://purpose.example/tutoring', description: 'Tutoring' }],
            duration: 'ongoing',
        },
    },
} as unknown as ConsentFlowContractDetails;

const terms = { hcp: { categories: ['goals_and_constraints'] } } as unknown as ConsentFlowTerms;

const grant = (client: string, contractUri = CONTRACT, status = 'active') =>
    ({
        grantId: `grant-${client}`,
        client: { id: client, name: 'App' },
        status,
        source: { type: 'consentflow', contractUri, contractVersion: 1, termsUri: 'lc:terms' },
    }) as unknown as HcpGrant;

const show = (client = TUTOR) =>
    render(<HcpNamedAppConnect contractDetails={contractDetails} terms={terms} client={client} />);

beforeEach(() => {
    state.grants = [];
    state.grantsPending = false;
    state.grantsError = false;
    state.allowHcp.mockReset().mockResolvedValue({ granted: 1 });
    state.presentToast.mockReset();
    state.invalidateQueries.mockReset();
});
afterEach(cleanup);

describe('Connect for the named HCP app in the existing-terms view', () => {
    it('existing terms with no grant: offers Connect, which creates the grant for that app only', async () => {
        show();
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.allowHcp).toHaveBeenCalledOnce());
        expect(state.allowHcp.mock.calls[0][1]).toEqual({
            contractUri: CONTRACT,
            client: TUTOR,
            duration: '1h',
        });
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull());
    });

    it('grant creation failed after saving terms, then a reload: Connect is offered again and works', async () => {
        state.allowHcp.mockRejectedValueOnce(new Error('HCP is down'));
        const first = show();
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() =>
            expect(state.presentToast).toHaveBeenCalledWith(
                "Couldn't allow access. Please try again.",
                expect.objectContaining({ type: 'error' })
            )
        );
        // Still offered, so the person can retry in place.
        expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy();
        first.unmount();

        // Reload: the terms are saved, the grant is still missing.
        show();
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.allowHcp).toHaveBeenCalledTimes(2));
        expect(state.allowHcp.mock.calls[1][1]).toEqual({
            contractUri: CONTRACT,
            client: TUTOR,
            duration: '1h',
        });
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull());
    });

    it('shows no Connect when the named app already has an active grant under this contract', () => {
        state.grants = [grant(TUTOR)];
        show();
        expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
    });

    it("ignores other apps' grants, and grants under another contract", () => {
        state.grants = [grant(OTHER), grant(TUTOR, 'lc:network:other/contract')];
        show();
        expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy();
    });

    it('waits for the grants before deciding', () => {
        state.grantsPending = true;
        show();
        expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
    });
});

describe('Connect picks how long the new grant lasts (LC-2462 review)', () => {
    const withMax = (duration: string) =>
        ({
            ...contractDetails,
            contract: {
                ...contractDetails.contract,
                hcp: { ...contractDetails.contract.hcp, duration },
            },
        }) as unknown as ConsentFlowContractDetails;
    const radios = () => screen.getAllByRole('radio').map(radio => radio.textContent);

    it('an expired one-hour grant under an ongoing contract: Connect starts on 1 hour and issues 1 hour', async () => {
        // The expired grant is not active, so Connect is offered again.
        state.grants = [grant(TUTOR, CONTRACT, 'expired')];
        render(
            <HcpNamedAppConnect contractDetails={withMax('ongoing')} terms={terms} client={TUTOR} />
        );
        expect(screen.getByRole('radio', { name: '1 hour' })).toHaveAttribute(
            'aria-checked',
            'true'
        );
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.allowHcp).toHaveBeenCalledOnce());
        expect(state.allowHcp.mock.calls[0][1]).toEqual({
            contractUri: CONTRACT,
            client: TUTOR,
            duration: '1h',
        });
    });

    it('retry after a failed grant sends the duration the person picked', async () => {
        state.allowHcp.mockRejectedValueOnce(new Error('HCP is down'));
        render(
            <HcpNamedAppConnect contractDetails={withMax('ongoing')} terms={terms} client={TUTOR} />
        );
        fireEvent.click(screen.getByRole('radio', { name: '4 hours' }));
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.presentToast).toHaveBeenCalled());
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.allowHcp).toHaveBeenCalledTimes(2));
        expect(state.allowHcp.mock.calls[1][1]).toMatchObject({ duration: '4h' });
    });

    it('until they stop sharing is only issued when the person picks it', async () => {
        render(
            <HcpNamedAppConnect contractDetails={withMax('ongoing')} terms={terms} client={TUTOR} />
        );
        fireEvent.click(screen.getByRole('radio', { name: 'Until you stop sharing' }));
        fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
        await waitFor(() => expect(state.allowHcp).toHaveBeenCalledOnce());
        expect(state.allowHcp.mock.calls[0][1]).toMatchObject({ duration: 'ongoing' });
    });

    it("offers nothing longer than the contract's duration", () => {
        render(<HcpNamedAppConnect contractDetails={withMax('4h')} terms={terms} client={TUTOR} />);
        expect(radios()).toEqual(['1 hour', '4 hours']);
    });

    it('shows no picker when the named app already has an active grant', () => {
        state.grants = [grant(TUTOR)];
        show();
        expect(screen.queryByRole('radiogroup')).toBeNull();
    });
});

describe('namedHcpApp', () => {
    it('is the app the link picked, or the only agent the contract names', () => {
        expect(namedHcpApp(OTHER, [TUTOR, OTHER])).toBe(OTHER);
        expect(namedHcpApp(null, [TUTOR])).toBe(TUTOR);
        expect(namedHcpApp(null, [TUTOR, OTHER])).toBeNull();
        expect(namedHcpApp('did:key:z6MkStranger', [TUTOR])).toBeNull();
    });
});
