import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Switch, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import RecognitionClaimPage from './RecognitionClaimPage';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock('@ionic/react', () => ({
    IonContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    IonPage: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('learn-card-base', () => ({
    currentUserStore: { useTracked: { currentUser: () => ({ uid: 'synthetic-profile' }) } },
    switchedProfileStore: { use: { switchedDid: () => undefined } },
    useWallet: () => ({
        initWallet: async () => ({
            invoke: { getLCNClient: () => ({ recognition: { getMyRecognitionClaim: { query } } }) },
        }),
    }),
}));
vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: { use: { networkUrl: () => 'http://localhost:4000/trpc' } },
}));

const draftId = '29cb50f1-7b3f-4bfd-9089-9934909ea024';

const NormalClaimDestination = () => {
    const { search } = useLocation();
    return <output data-testid="claim-query">{search}</output>;
};

const openClaim = (id = draftId) =>
    render(
        <MemoryRouter initialEntries={[`/recognition/claim/${id}`]}>
            <Switch>
                <Route path="/recognition/claim/:draftId" component={RecognitionClaimPage} />
                <Route path="/claim/boost" component={NormalClaimDestination} />
            </Switch>
        </MemoryRouter>
    );

describe('Recognition claim entry', () => {
    beforeEach(() => {
        query.mockReset();
    });

    it('looks up the receipt using only the draft ID and opens the usual claim flow', async () => {
        const claim = {
            boostUri: 'lc:network:localhost%3A4000/trpc:boost:synthetic',
            challenge: 'recognition-v1.4be6548b-76aa-49ad-ae0e-5560f198224d',
            expiresAt: '2027-01-01T00:00:00.000Z',
        };
        query.mockResolvedValueOnce(claim);
        openClaim();

        const destination = await screen.findByTestId('claim-query');
        expect(query).toHaveBeenCalledWith({ draftId }, { signal: expect.any(AbortSignal) });
        expect(Object.fromEntries(new URLSearchParams(destination.textContent ?? ''))).toEqual({
            boostUri: claim.boostUri,
            challenge: claim.challenge,
        });
    });

    it('rejects a malformed draft ID without calling the claim API', () => {
        openClaim('invalid');
        expect(screen.getByText('This badge claim is unavailable.')).toBeVisible();
        expect(query).not.toHaveBeenCalled();
    });

    it('allows retry after a lookup failure and shows an unavailable receipt without opening it', async () => {
        query.mockRejectedValueOnce(new Error('connection')).mockResolvedValueOnce(null);
        openClaim();

        expect(await screen.findByRole('alert')).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await waitFor(() => expect(query).toHaveBeenCalledTimes(2));
        expect(await screen.findByText('This badge claim is unavailable.')).toBeVisible();
        expect(screen.queryByTestId('claim-query')).not.toBeInTheDocument();
    });
});
