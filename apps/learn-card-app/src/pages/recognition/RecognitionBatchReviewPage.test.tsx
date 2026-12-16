import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import type { RecognitionScheduleApprovalSettings } from '@learncard/types';

import RecognitionBatchReviewPage from './RecognitionBatchReviewPage';
import {
    RecognitionScheduleApprovalSettingsPage,
    recognitionApprovalSettingsPath,
} from './RecognitionScheduleApprovalSettings';

const review = vi.hoisted(() => ({
    reviewBatch: { query: vi.fn() },
    approveBatch: { mutate: vi.fn() },
    authorizeCardApproval: { mutate: vi.fn() },
    getScheduleApprovalPolicy: vi.fn(),
    setScheduleApprovalPolicy: vi.fn(),
}));

vi.mock('../../i18n', () => ({ useLocale: () => 'en' }));
vi.mock('learn-card-base', () => ({
    currentUserStore: { useTracked: { currentUser: () => ({ uid: 'reviewer' }) } },
    switchedProfileStore: { use: { switchedDid: () => undefined } },
    useWallet: () => ({
        initWallet: async () => ({
            invoke: {
                getLCNClient: () => ({ recognition: review }),
                getRecognitionScheduleApprovalSettings: review.getScheduleApprovalPolicy,
                setRecognitionScheduleApprovalPolicy: review.setScheduleApprovalPolicy,
            },
        }),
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
const templateUri = 'lc:network:example:boost:badge-template';
const policyRevision = '2605f909-80c6-4585-a008-32ad68966f8e';
const nextPolicyRevision = 'f02d4c8d-41e7-42cf-80eb-a01f549b8c52';
const templateReviewDigest = 'a'.repeat(64);
const recipientReviewDigest = 'b'.repeat(64);
const template = {
    uri: templateUri,
    name: 'L4 Reliability',
    description: 'Leads incident response.',
    criteria: 'Demonstrates a safe operational recovery.',
    reviewDigest: templateReviewDigest,
    needsReview: true,
};
const recipient = {
    profileId: 'second-learner',
    displayName: 'Second Learner',
    reviewDigest: recipientReviewDigest,
    needsReview: true,
};
const ownerSettings = (
    overrides: Partial<RecognitionScheduleApprovalSettings> = {}
): RecognitionScheduleApprovalSettings => ({
    canManage: true,
    policy: null,
    revision: null,
    nextTemplateCursor: null,
    eligibleTemplates: [template],
    eligibleRecipients: [recipient],
    ...overrides,
});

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
    review.getScheduleApprovalPolicy.mockResolvedValue(
        ownerSettings({ canManage: false, eligibleTemplates: [], eligibleRecipients: [] })
    );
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

it('labels automatic approvals in the signed-in batch', async () => {
    const claim = {
        boostUri: templateUri,
        challenge: 'private-claim-challenge',
        expiresAt: '2027-01-01T00:00:00Z',
    };
    review.reviewBatch.query.mockResolvedValue({
        batchId,
        issuerName: 'Engineering',
        nominations: [
            {
                status: 'approved',
                draftId,
                recipientProfileId: 'auto-approved-learner',
                badgeName: 'L4 Reliability',
                automatic: true,
                claim,
            },
            {
                status: 'approved',
                draftId: otherDraftId,
                recipientProfileId: 'manually-approved-learner',
                badgeName: 'L3 Reliability',
                claim,
            },
        ],
    });
    openReview('');

    const nominations = await screen.findByRole('list', { name: 'Badge nominations' });
    const [automatic, manual] = within(nominations).getAllByRole('listitem');
    expect(automatic).toHaveTextContent('L4 Reliability');
    expect(automatic).toHaveTextContent('auto-approved-learner');
    expect(within(automatic!).getByText('Approved automatically')).toBeInTheDocument();
    expect(within(manual!).getByText('Approved', { exact: true })).toBeInTheDocument();
});

it('connects exactly the selected nominations and leaves approval to the chat card', async () => {
    review.authorizeCardApproval.mutate.mockResolvedValue({ expiresAt: '2027-01-01T00:00:00Z' });
    openReview(draftId, challenge);

    const connect = await screen.findByRole('button', { name: 'Connect to chat' });
    expect(screen.getByRole('list', { name: 'Batch summary' })).toHaveTextContent('2 pending');
    expect(screen.getByRole('list', { name: 'Batch summary' })).toHaveTextContent('1 selected');
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
    expect(screen.getAllByRole('checkbox')[1]).toBeDisabled();
    fireEvent.click(connect);

    expect(await screen.findByRole('status')).toHaveTextContent(
        'Return to your chat to approve the selected nominations.'
    );
    expect(screen.queryByRole('button', { name: 'Connect to chat' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy chat prompt' })).not.toBeInTheDocument();
    expect(review.authorizeCardApproval.mutate).toHaveBeenCalledWith({
        batchId,
        challenge,
        selected: [{ draftId, reviewDigest }],
    });
    expect(review.approveBatch.mutate).not.toHaveBeenCalled();
});

it('shows the chat selection first and retains the rest for review', async () => {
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
    expect(screen.getByRole('button', { name: 'Connect to chat' })).toBeDisabled();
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

it('copies a plain chat prompt from the direct review with no approval side effect', async () => {
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
        openReview(draftId);
        const copy = await screen.findByRole('button', { name: 'Copy chat prompt' });
        fireEvent.click(copy);

        expect(await screen.findByRole('status')).toHaveTextContent('Chat prompt copied.');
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

it('rejects a malformed chat card link before loading nominations', () => {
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
    expect(screen.queryByRole('heading', { name: 'Scheduled approval settings' })).toBeNull();
});

it('defaults to human approval and lets the owner save a bounded policy for future scheduled runs', async () => {
    const templateCursor = '8bb56370-1798-40d5-ac77-554fc9423b4c';
    review.getScheduleApprovalPolicy
        .mockResolvedValueOnce(ownerSettings({ nextTemplateCursor: templateCursor }))
        .mockResolvedValueOnce(
            ownerSettings({
                eligibleTemplates: [
                    { ...template, uri: templateUri + '-later', name: 'Later badge' },
                ],
            })
        );
    const policy = {
        mode: 'automatic',
        templateUris: [templateUri],
        recipientProfileIds: ['second-learner'],
        weeklyLimit: 3,
    };
    review.setScheduleApprovalPolicy
        .mockResolvedValueOnce({ policy, revision: policyRevision })
        .mockResolvedValueOnce({
            policy: { ...policy, weeklyLimit: 4 },
            revision: nextPolicyRevision,
        });
    openReview(draftId);

    const settings = await screen.findByRole('region', { name: 'Scheduled approval settings' });
    const toggle = within(settings).getByRole('checkbox', { name: 'Require human approval' });
    const save = within(settings).getByRole('button', { name: 'Save settings' });
    expect(toggle).toBeChecked();
    expect(save).toBeDisabled();
    expect(within(settings).getByRole('link', { name: 'Open settings page' })).toHaveAttribute(
        'href',
        recognitionApprovalSettingsPath
    );

    fireEvent.click(toggle);
    expect(save).toBeDisabled();
    const badge = within(settings).getByRole('checkbox', { name: 'L4 Reliability' });
    const recipientCheckbox = within(settings).getByRole('checkbox', { name: /@second-learner/ });
    fireEvent.click(badge);
    fireEvent.click(recipientCheckbox);
    expect(within(settings).getByText(template.description)).toBeVisible();
    expect(within(settings).getByText(template.criteria)).toBeVisible();
    const cap = within(settings).getByRole('spinbutton', { name: 'Maximum badges per week' });
    fireEvent.change(cap, { target: { value: '51' } });
    expect(save).toBeDisabled();
    fireEvent.change(cap, { target: { value: '3' } });
    expect(save).toBeDisabled();
    fireEvent.click(
        within(settings).getByRole('button', { name: 'Confirm badge details for L4 Reliability' })
    );
    expect(save).toBeDisabled();
    fireEvent.click(
        within(settings).getByRole('button', { name: 'Confirm identity for @second-learner' })
    );
    fireEvent.click(within(settings).getByRole('button', { name: 'Load more badge templates' }));
    expect(
        await within(settings).findByRole('checkbox', { name: 'Later badge' })
    ).not.toBeChecked();
    expect(badge).toBeChecked();
    expect(recipientCheckbox).toBeChecked();
    expect(review.getScheduleApprovalPolicy).toHaveBeenLastCalledWith({
        batchId,
        templateCursor,
    });
    expect(save).toBeEnabled();
    fireEvent.click(save);

    expect(await within(settings).findByRole('status')).toHaveTextContent('settings saved');
    expect(save).toBeDisabled();
    expect(review.setScheduleApprovalPolicy).toHaveBeenCalledExactlyOnceWith({
        batchId,
        policy,
        expectedRevision: null,
        templateReviews: [{ uri: templateUri, reviewDigest: templateReviewDigest }],
        recipientReviews: [{ profileId: 'second-learner', reviewDigest: recipientReviewDigest }],
    });
    fireEvent.change(cap, { target: { value: '4' } });
    fireEvent.click(save);
    expect(await within(settings).findByRole('status')).toHaveTextContent('settings saved');
    expect(review.setScheduleApprovalPolicy).toHaveBeenLastCalledWith({
        batchId,
        policy: { ...policy, weeklyLimit: 4 },
        expectedRevision: policyRevision,
    });
    expect(screen.getByRole('button', { name: 'Approve selected (1)' })).toBeEnabled();
    expect(review.approveBatch.mutate).not.toHaveBeenCalled();
});

it('checks whether a manual opt-out was saved after losing the response', async () => {
    review.getScheduleApprovalPolicy
        .mockResolvedValueOnce(
            ownerSettings({
                policy: {
                    mode: 'automatic',
                    templateUris: [templateUri],
                    recipientProfileIds: ['saved-learner'],
                    weeklyLimit: 4,
                },
                revision: policyRevision,
                eligibleTemplates: [{ ...template, needsReview: false }],
                eligibleRecipients: [
                    {
                        ...recipient,
                        profileId: 'saved-learner',
                        displayName: 'Saved Learner',
                        reviewDigest: null,
                        needsReview: false,
                    },
                ],
            })
        )
        .mockResolvedValueOnce(
            ownerSettings({ policy: { mode: 'manual' }, revision: nextPolicyRevision })
        );
    review.setScheduleApprovalPolicy.mockRejectedValueOnce(new Error('Connection lost'));
    render(
        <MemoryRouter initialEntries={[recognitionApprovalSettingsPath]}>
            <RecognitionScheduleApprovalSettingsPage />
        </MemoryRouter>
    );

    const toggle = await screen.findByRole('checkbox', { name: 'Require human approval' });
    expect(toggle).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /@saved-learner/ })).toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Reload settings');
    expect(screen.queryByRole('checkbox', { name: 'Require human approval' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reload settings' }));
    expect(await screen.findByRole('checkbox', { name: 'Require human approval' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled();
    expect(review.setScheduleApprovalPolicy).toHaveBeenCalledExactlyOnceWith({
        policy: { mode: 'manual' },
        expectedRevision: policyRevision,
    });
    expect(review.getScheduleApprovalPolicy).toHaveBeenCalledTimes(2);
    expect(review.getScheduleApprovalPolicy).toHaveBeenLastCalledWith({}, expect.any(AbortSignal));
});

it('opens the separate session approval settings and can turn off the session policy', async () => {
    const policy = {
        mode: 'automatic' as const,
        templateUris: [templateUri],
        recipientProfileIds: [recipient.profileId],
        weeklyLimit: 1,
    };
    review.getScheduleApprovalPolicy.mockResolvedValue(
        ownerSettings({
            source: 'session',
            policy,
            revision: policyRevision,
        })
    );
    review.setScheduleApprovalPolicy.mockResolvedValue({
        policy: { mode: 'manual' },
        revision: nextPolicyRevision,
    });
    render(
        <MemoryRouter initialEntries={[`${recognitionApprovalSettingsPath}?source=session`]}>
            <RecognitionScheduleApprovalSettingsPage />
        </MemoryRouter>
    );

    const settings = await screen.findByRole('region', { name: 'Session award settings' });
    expect(review.getScheduleApprovalPolicy).toHaveBeenCalledWith(
        { source: 'session' },
        expect.any(AbortSignal)
    );
    const manual = within(settings).getByRole('checkbox', { name: 'Require human approval' });
    expect(manual).not.toBeChecked();
    fireEvent.click(manual);
    fireEvent.click(within(settings).getByRole('button', { name: 'Save settings' }));
    expect(await within(settings).findByRole('status')).toHaveTextContent('settings saved');
    expect(review.setScheduleApprovalPolicy).toHaveBeenCalledWith({
        source: 'session',
        policy: { mode: 'manual' },
        expectedRevision: policyRevision,
    });
});

it('explains how to change a session selection when alternatives are disabled', async () => {
    review.getScheduleApprovalPolicy.mockResolvedValue(
        ownerSettings({
            source: 'session',
            policy: {
                mode: 'automatic',
                templateUris: [templateUri],
                recipientProfileIds: [recipient.profileId],
                weeklyLimit: 1,
            },
            revision: policyRevision,
            eligibleRecipients: [
                recipient,
                { ...recipient, profileId: 'other-learner', displayName: 'Other Learner' },
            ],
        })
    );
    render(
        <MemoryRouter initialEntries={[`${recognitionApprovalSettingsPath}?source=session`]}>
            <RecognitionScheduleApprovalSettingsPage />
        </MemoryRouter>
    );

    const recipients = within(await screen.findByRole('group', { name: 'Eligible recipients' }));
    const current = recipients.getByRole('checkbox', { name: /Second Learner/ });
    const alternative = recipients.getByRole('checkbox', { name: /Other Learner/ });
    const hint = 'Clear your current choice to select another.';

    expect(current).toBeChecked();
    expect(alternative).toBeDisabled();
    expect(recipients.getByText(hint)).toBeVisible();

    fireEvent.click(current);

    expect(alternative).toBeEnabled();
    expect(recipients.queryByText(hint)).not.toBeInTheDocument();
});

it('preserves the previously confirmed badge when only the cap changes', async () => {
    const policy = {
        mode: 'automatic' as const,
        templateUris: [templateUri],
        recipientProfileIds: [recipient.profileId],
        weeklyLimit: 3,
    };
    review.getScheduleApprovalPolicy.mockResolvedValue(
        ownerSettings({
            policy,
            revision: policyRevision,
            eligibleRecipients: [{ ...recipient, needsReview: false }],
        })
    );
    review.setScheduleApprovalPolicy.mockResolvedValue({
        policy: { ...policy, weeklyLimit: 4 },
        revision: nextPolicyRevision,
    });
    openReview(draftId);

    const settings = await screen.findByRole('region', { name: 'Scheduled approval settings' });
    const confirm = within(settings).getByRole('button', {
        name: 'Confirm badge details for L4 Reliability',
    });
    const save = within(settings).getByRole('button', { name: 'Save settings' });
    fireEvent.change(within(settings).getByRole('spinbutton'), { target: { value: '4' } });
    fireEvent.click(save);

    expect(await within(settings).findByRole('status')).toHaveTextContent('settings saved');
    expect(review.setScheduleApprovalPolicy).toHaveBeenCalledExactlyOnceWith({
        batchId,
        expectedRevision: policyRevision,
        policy: { ...policy, weeklyLimit: 4 },
    });

    fireEvent.click(confirm);
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await vi.waitFor(() =>
        expect(review.setScheduleApprovalPolicy).toHaveBeenLastCalledWith({
            batchId,
            expectedRevision: nextPolicyRevision,
            policy: { ...policy, weeklyLimit: 4 },
            templateReviews: [{ uri: templateUri, reviewDigest: templateReviewDigest }],
        })
    );
});

it.each([
    { source: undefined, title: 'Scheduled approval settings', other: 'Session award settings' },
    {
        source: 'session' as const,
        title: 'Session award settings',
        other: 'Scheduled approval settings',
    },
])(
    'opens $title after an expired review only for an authorized owner',
    async ({ source, title, other }) => {
        review.reviewBatch.query.mockRejectedValue(new Error('expired'));
        review.getScheduleApprovalPolicy.mockImplementation(async (input: { source?: 'session' }) =>
            ownerSettings({
                source: input.source,
                canManage: input.source === source,
            })
        );
        openReview(draftId);

        expect(await screen.findByRole('link', { name: title })).toHaveAttribute(
            'href',
            source
                ? `${recognitionApprovalSettingsPath}?source=session`
                : recognitionApprovalSettingsPath
        );
        expect(review.getScheduleApprovalPolicy).toHaveBeenCalledWith({}, expect.any(AbortSignal));
        expect(review.getScheduleApprovalPolicy).toHaveBeenCalledWith(
            { source: 'session' },
            expect.any(AbortSignal)
        );
        expect(screen.queryByRole('link', { name: other })).toBeNull();
        expect(screen.queryByRole('checkbox', { name: 'Require human approval' })).toBeNull();
    }
);

it('keeps the session settings link when inline access to the original review expires', async () => {
    review.getScheduleApprovalPolicy
        .mockResolvedValueOnce(
            ownerSettings({
                source: 'session',
                policy: {
                    mode: 'automatic',
                    templateUris: [templateUri],
                    recipientProfileIds: [recipient.profileId],
                    weeklyLimit: 1,
                },
                revision: policyRevision,
            })
        )
        .mockResolvedValueOnce(ownerSettings({ canManage: false }));
    review.setScheduleApprovalPolicy.mockRejectedValueOnce(new Error('Review expired'));
    openReview(draftId);

    const settings = await screen.findByRole('region', { name: 'Session award settings' });
    fireEvent.click(within(settings).getByRole('checkbox', { name: 'Require human approval' }));
    fireEvent.click(within(settings).getByRole('button', { name: 'Save settings' }));
    fireEvent.click(await within(settings).findByRole('button', { name: 'Reload settings' }));

    expect(
        await screen.findByText('Approval settings are unavailable from this review.')
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open settings page' })).toHaveAttribute(
        'href',
        `${recognitionApprovalSettingsPath}?source=session`
    );
});

it('reloads a newer manual policy after a conflict without resubmitting the stale choices', async () => {
    const policy = {
        mode: 'automatic' as const,
        templateUris: [templateUri],
        recipientProfileIds: ['second-learner'],
        weeklyLimit: 3,
    };
    review.getScheduleApprovalPolicy
        .mockResolvedValueOnce(ownerSettings({ policy, revision: policyRevision }))
        .mockResolvedValueOnce(
            ownerSettings({ policy: { mode: 'manual' }, revision: nextPolicyRevision })
        );
    review.setScheduleApprovalPolicy.mockRejectedValueOnce({ data: { code: 'CONFLICT' } });
    openReview(draftId);

    const settings = await screen.findByRole('region', { name: 'Scheduled approval settings' });
    expect(
        within(settings).getByRole('checkbox', { name: 'Require human approval' })
    ).not.toBeChecked();
    fireEvent.change(
        within(settings).getByRole('spinbutton', { name: 'Maximum badges per week' }),
        {
            target: { value: '4' },
        }
    );
    const save = within(settings).getByRole('button', { name: 'Save settings' });
    fireEvent.click(save);

    expect(await within(settings).findByRole('alert')).toHaveTextContent('Reload settings');
    expect(save).toBeDisabled();
    fireEvent.click(within(settings).getByRole('button', { name: 'Reload settings' }));

    const toggle = await screen.findByRole('checkbox', { name: 'Require human approval' });
    expect(toggle).toBeChecked();
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled();
    expect(review.getScheduleApprovalPolicy).toHaveBeenCalledTimes(2);
    expect(review.setScheduleApprovalPolicy).toHaveBeenCalledExactlyOnceWith({
        batchId,
        policy: { ...policy, weeklyLimit: 4 },
        expectedRevision: policyRevision,
    });
});

it('recovers a failed inline settings load while keeping the nominations review available', async () => {
    let batchLoads = 0;
    review.getScheduleApprovalPolicy.mockImplementation(
        async (input: { batchId?: string; source?: 'session' }) => {
            if (input.batchId && batchLoads++ === 0) throw new Error('Connection lost');
            return ownerSettings({
                source: input.source,
                canManage: input.source === 'session' || Boolean(input.batchId),
            });
        }
    );
    openReview(draftId);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load approval settings.');
    expect(screen.getByRole('button', { name: 'Approve selected (1)' })).toBeEnabled();
    expect(await screen.findByRole('link', { name: 'Session award settings' })).toHaveAttribute(
        'href',
        `${recognitionApprovalSettingsPath}?source=session`
    );
    expect(screen.queryByRole('link', { name: 'Scheduled approval settings' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry settings' }));

    expect(await screen.findByRole('checkbox', { name: 'Require human approval' })).toBeChecked();
    expect(review.reviewBatch.query).toHaveBeenCalledTimes(1);
    expect(batchLoads).toBe(2);
});
