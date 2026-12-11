import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import RecognitionBatchReviewPage from './RecognitionBatchReviewPage';

const review = vi.hoisted(() => ({
    reviewBatch: { query: vi.fn() },
    approveBatch: { mutate: vi.fn() },
    authorizeCardApproval: { mutate: vi.fn() },
}));

vi.mock('learn-card-base', () => ({
    currentUserStore: { useTracked: { currentUser: () => ({ uid: 'reviewer' }) } },
    switchedProfileStore: { use: { switchedDid: () => undefined } },
    useWallet: () => ({
        initWallet: async () => ({ invoke: { getLCNClient: () => ({ recognition: review }) } }),
    }),
}));
vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: { use: { networkUrl: () => 'http://localhost:4000/trpc' } },
}));

const batchId = 'a'.repeat(64);
const challenge = 'b'.repeat(64);
const draftId = '29cb50f1-7b3f-4bfd-9089-9934909ea024';
const otherDraftId = '08994f93-e124-4c16-9fd5-56a35985346a';
const reviewDigest = 'c'.repeat(64);

const openReview = (selected: string, cardChallenge?: string) =>
    render(
        <MemoryRouter
            initialEntries={[
                `/recognition/review/${batchId}#${new URLSearchParams({
                    selected,
                    ...(cardChallenge ? { cardChallenge } : {}),
                })}`,
            ]}
        >
            <Routes>
                <Route
                    path="/recognition/review/:batchId"
                    element={<RecognitionBatchReviewPage />}
                />
            </Routes>
        </MemoryRouter>
    );

beforeEach(() => {
    vi.resetAllMocks();
    review.reviewBatch.query.mockResolvedValue({
        batchId,
        issuerName: 'Engineering',
        nominations: [
            {
                status: 'pending',
                draftId,
                recipientProfileId: 'first-learner',
                evidenceRefs: ['Reviewed evidence'],
                badgeName: 'L4 Reliability',
                reviewDigest,
            },
            {
                status: 'pending',
                draftId: otherDraftId,
                recipientProfileId: 'second-learner',
                evidenceRefs: [],
                badgeName: 'L3 Reliability',
                reviewDigest: 'd'.repeat(64),
            },
        ],
    });
});

it('connects exactly the selected nominations and leaves approval to the ChatGPT card', async () => {
    review.authorizeCardApproval.mutate.mockResolvedValue({ expiresAt: '2027-01-01T00:00:00Z' });
    openReview(draftId, challenge);

    const connect = await screen.findByRole('button', { name: 'Connect to ChatGPT' });
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
    expect(screen.getAllByRole('checkbox')[1]).toBeDisabled();
    fireEvent.click(connect);

    expect(await screen.findByText(/Return to ChatGPT to approve/)).toBeVisible();
    expect(review.authorizeCardApproval.mutate).toHaveBeenCalledWith({
        batchId,
        challenge,
        selected: [{ draftId, reviewDigest }],
    });
    expect(review.approveBatch.mutate).not.toHaveBeenCalled();
});

it('disables card authorization when the linked selection is no longer available', async () => {
    openReview('c8c89f3d-2fb3-411c-9746-c4a9a746b7a4', challenge);
    expect(await screen.findByRole('alert')).toHaveTextContent('The selection changed');
    expect(screen.getByRole('button', { name: 'Connect to ChatGPT' })).toBeDisabled();
    expect(review.authorizeCardApproval.mutate).not.toHaveBeenCalled();
});

it('rejects a malformed ChatGPT card link before loading nominations', () => {
    openReview(draftId, 'invalid-challenge');

    expect(screen.getByText('This review link is unavailable.')).toBeVisible();
    expect(review.reviewBatch.query).not.toHaveBeenCalled();
});

it('keeps direct approval available for review notices opened in LearnCard', async () => {
    review.approveBatch.mutate.mockResolvedValue({ results: [] });
    openReview(draftId);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve selected (1)' }));
    await vi.waitFor(() =>
        expect(review.approveBatch.mutate).toHaveBeenCalledWith({
            batchId,
            selected: [{ draftId, reviewDigest }],
        })
    );
    expect(review.authorizeCardApproval.mutate).not.toHaveBeenCalled();
});
