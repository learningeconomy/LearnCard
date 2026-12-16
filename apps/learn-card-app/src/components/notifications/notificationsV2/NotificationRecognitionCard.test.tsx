import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationType } from '@learncard/lca-api-plugin';

import { NotificationRecognitionCard } from './NotificationRecognitionCard';

const { markRead, closeAllModals, updateNotification, presentToast } = vi.hoisted(() => ({
    markRead: vi.fn(),
    closeAllModals: vi.fn(),
    updateNotification: vi.fn(),
    presentToast: vi.fn(),
}));

vi.mock('./types', () => ({
    notificationCardStyles: { primaryButton: 'notification-claim-btn' },
    NotificationTypeEnum: { SocialBadges: 'socialBadge' },
    NotificationTypeStyles: {
        socialBadge: {
            iconCircleStyles: 'bg-blue-700',
            textStyles: 'text-blue-700',
            unclaimedButtonStyles: 'bg-blue-700 text-white',
        },
    },
}));
vi.mock('learn-card-base', async () => ({
    resolveNotificationRoute: (await import('learn-card-base/helpers/pushNotificationHelpers'))
        .resolveNotificationRoute,
    ToastTypeEnum: { Error: 'error' },
    useMarkNotificationRead: () => ({ mutate: markRead }),
    useModal: () => ({ closeAllModals }),
    useToast: () => ({ presentToast }),
    useUpdateNotification: () => ({ mutateAsync: updateNotification, isPending: false }),
}));

const CurrentRoute = () => {
    const { pathname } = useLocation();
    return <output data-testid="notification-route">{pathname}</output>;
};

const show = (
    type: NotificationType['type'],
    metadata: Record<string, unknown>,
    overrides: Partial<NotificationType> = {}
) => {
    const notification = {
        _id: 'notice',
        type,
        from: 'did:key:synthetic-issuer',
        to: { did: 'did:key:synthetic-recipient' },
        data: { metadata, reviewUrl: 'https://elsewhere.example/' },
        read: false,
        archived: false,
        ...overrides,
    } as NotificationType;

    return render(
        <MemoryRouter initialEntries={['/notifications']}>
            <NotificationRecognitionCard notification={notification} />
            <CurrentRoute />
        </MemoryRouter>
    );
};

const draftId = '29cb50f1-7b3f-4bfd-9089-9934909ea024';
const batchId = 'a'.repeat(64);

describe('Recognition notifications', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        updateNotification.mockResolvedValue(true);
    });

    it.each([
        [
            'RECOGNITION_REVIEW_PENDING',
            { recognitionBatchId: batchId },
            'Review nomination',
            `/recognition/review/${batchId}`,
        ],
        [
            'RECOGNITION_AUTOMATIC_APPROVALS',
            { recognitionBatchId: batchId },
            'View approvals',
            `/recognition/review/${batchId}`,
        ],
        [
            'RECOGNITION_CLAIM_READY',
            { recognitionDraftId: draftId },
            'Claim badge',
            `/recognition/claim/${draftId}`,
        ],
    ] as const)('opens the configured entry for %s', (type, metadata, label, path) => {
        show(type, metadata);
        if (type === 'RECOGNITION_AUTOMATIC_APPROVALS') {
            expect(
                screen.getByRole('article', {
                    name: 'Scheduled badge nominations approved automatically',
                })
            ).toBeInTheDocument();
        }
        const button = screen.getByRole('button', { name: label });
        if (type === 'RECOGNITION_CLAIM_READY') {
            expect(button).toHaveClass('notification-claim-btn');
            expect(screen.getByText('Badge')).toBeInTheDocument();
        }
        fireEvent.click(button);

        expect(markRead).toHaveBeenCalledWith({ notificationId: 'notice' });
        expect(closeAllModals).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId('notification-route')).toHaveTextContent(path);
    });

    it('does not expose an action for malformed metadata', () => {
        show('RECOGNITION_CLAIM_READY', { recognitionDraftId: `${draftId}/bad` });
        expect(screen.queryByRole('button', { name: 'Claim badge' })).not.toBeInTheDocument();
    });

    it.each([
        [false, 'Archive'],
        [true, 'Restore'],
    ])('updates archive state without opening the claim (archived=%s)', (archived, action) => {
        show('RECOGNITION_CLAIM_READY', { recognitionDraftId: draftId }, { archived });
        fireEvent.click(screen.getByRole('button', { name: action }));

        expect(updateNotification).toHaveBeenCalledWith({
            notificationId: 'notice',
            payload: { archived: !archived, read: true },
        });
        expect(closeAllModals).not.toHaveBeenCalled();
        expect(screen.getByTestId('notification-route')).toHaveTextContent('/notifications');
    });

    it.each(['false result', 'rejection'] as const)(
        'shows an error after the card unmounts when the update has a %s',
        async failure => {
            let finish!: (value: boolean) => void;
            let fail!: (error: Error) => void;
            updateNotification.mockReturnValueOnce(
                new Promise<boolean>((resolve, reject) => {
                    finish = resolve;
                    fail = reject;
                })
            );
            const { unmount } = show('RECOGNITION_CLAIM_READY', {
                recognitionDraftId: draftId,
            });

            fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
            unmount(); // The optimistic archive removes the card from the active list.
            await act(async () => {
                if (failure === 'false result') finish(false);
                else fail(new Error('Update failed'));
            });

            expect(presentToast).toHaveBeenCalledWith(expect.any(String), {
                type: 'error',
                hasDismissButton: true,
            });
        }
    );

    it('does not show an error when the archive succeeds', async () => {
        show('RECOGNITION_CLAIM_READY', { recognitionDraftId: draftId });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Archive' })));
        expect(presentToast).not.toHaveBeenCalled();
    });

    it('shows the timestamp and unread state on the recognition alert', () => {
        const sent = '2026-12-09T15:00:00.000Z';
        show('RECOGNITION_REVIEW_PENDING', { recognitionBatchId: batchId }, { sent });

        const card = screen.getByRole('article', {
            name: 'A badge nomination is ready for review',
        });
        expect(card.querySelector('time')).toHaveAttribute('datetime', sent);
        expect(screen.getByText('New')).toBeInTheDocument();
    });

    it('opens an archived, already read alert without writing read status again', () => {
        show(
            'RECOGNITION_CLAIM_READY',
            { recognitionDraftId: draftId },
            { archived: true, read: true, sent: 'invalid-date' }
        );

        const card = screen.getByRole('article', { name: 'Your badge is ready' });
        expect(card.querySelector('time')).not.toBeInTheDocument();
        expect(screen.queryByText('New')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Claim badge' }));
        expect(markRead).not.toHaveBeenCalled();
        expect(closeAllModals).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId('notification-route')).toHaveTextContent(
            `/recognition/claim/${draftId}`
        );
    });
});
