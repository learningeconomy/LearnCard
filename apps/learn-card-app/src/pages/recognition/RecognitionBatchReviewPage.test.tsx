import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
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
const evidenceUrl = 'https://github.com/example/engineering/pull/42';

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
                evidenceRefs: ['Reviewed evidence', evidenceUrl, 'javascript:alert(1)'],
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
    expect(screen.getByRole('list', { name: 'Batch summary' })).toHaveTextContent('2 pending');
    expect(screen.getByRole('list', { name: 'Batch summary' })).toHaveTextContent('1 selected');
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
    expect(screen.getAllByRole('checkbox')[1]).toBeDisabled();
    fireEvent.click(connect);

    expect(await screen.findByRole('status')).toHaveTextContent(
        'Return to ChatGPT to approve the selected nominations.'
    );
    expect(screen.queryByRole('button', { name: 'Connect to ChatGPT' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy ChatGPT prompt' })).not.toBeInTheDocument();
    expect(review.authorizeCardApproval.mutate).toHaveBeenCalledWith({
        batchId,
        challenge,
        selected: [{ draftId, reviewDigest }],
    });
    expect(review.approveBatch.mutate).not.toHaveBeenCalled();
});

it('shows the ChatGPT selection first and retains the rest for review', async () => {
    openReview(otherDraftId, challenge);
    const nominations = await screen.findByRole('list', { name: 'Badge nominations' });
    const checkboxes = within(nominations).getAllByRole('checkbox');

    expect(checkboxes[0]).toHaveAccessibleName(/L3 Reliability/);
    expect(checkboxes[0]).toBeChecked();
    expect(checkboxes[0]).toBeDisabled();
    expect(checkboxes[1]).toHaveAccessibleName(/L4 Reliability/);
    expect(checkboxes[1]).not.toBeChecked();
    expect(checkboxes[1]).toBeDisabled();
});

it('links web evidence and renders other references as text', async () => {
    openReview(draftId);

    expect(await screen.findByRole('link', { name: evidenceUrl })).toHaveAttribute(
        'rel',
        'noopener noreferrer'
    );
    expect(screen.getByText('Reviewed evidence')).toBeVisible();
    expect(screen.getByText('javascript:alert(1)')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'javascript:alert(1)' })).not.toBeInTheDocument();
});

it('disables card authorization when the linked selection is no longer available', async () => {
    openReview('c8c89f3d-2fb3-411c-9746-c4a9a746b7a4', challenge);
    expect(await screen.findByRole('alert')).toHaveTextContent('The selection changed');
    expect(screen.getByRole('button', { name: 'Connect to ChatGPT' })).toBeDisabled();
    expect(review.authorizeCardApproval.mutate).not.toHaveBeenCalled();
});

it('shows the loading and request-failure states without a stale-selection alert', async () => {
    review.reviewBatch.query.mockRejectedValueOnce(new Error('unavailable'));
    openReview(draftId, challenge);

    expect(screen.getByRole('status')).toHaveTextContent('Loading nominations');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const error = await screen.findByRole('alert');
    expect(error).toHaveTextContent('Could not load this batch');
    expect(error).not.toHaveTextContent('The selection changed');
});

it('requires a successful refresh before enabling approval again', async () => {
    openReview(draftId);
    expect(await screen.findByRole('button', { name: 'Approve selected (1)' })).toBeEnabled();

    review.reviewBatch.query.mockRejectedValueOnce(new Error('temporarily unavailable'));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh nominations' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this batch');
    expect(screen.queryByRole('list', { name: 'Badge nominations' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve selected (1)' })).not.toBeInTheDocument();
    expect(review.approveBatch.mutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Approve selected (1)' })).toBeEnabled();
});

it('copies a plain ChatGPT prompt from the direct review with no approval side effect', async () => {
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
        openReview(draftId);
        const copy = await screen.findByRole('button', { name: 'Copy ChatGPT prompt' });
        fireEvent.click(copy);

        expect(await screen.findByRole('status')).toHaveTextContent('ChatGPT prompt copied.');
        expect(writeText).toHaveBeenCalledExactlyOnceWith(
            `Open the Recognition badge nomination review card for batch ${batchId}.`
        );
        expect(screen.getByRole('button', { name: 'Approve selected (1)' })).toBeEnabled();
        expect(review.authorizeCardApproval.mutate).not.toHaveBeenCalled();
        expect(review.approveBatch.mutate).not.toHaveBeenCalled();
    } finally {
        if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
        else Reflect.deleteProperty(navigator, 'clipboard');
    }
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
