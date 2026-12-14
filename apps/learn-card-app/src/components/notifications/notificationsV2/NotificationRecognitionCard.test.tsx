import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationType } from '@learncard/lca-api-plugin';

import { NotificationRecognitionCard } from './NotificationRecognitionCard';

const { markRead, closeAllModals } = vi.hoisted(() => ({
    markRead: vi.fn(),
    closeAllModals: vi.fn(),
}));

vi.mock('./types', () => ({ notificationCardStyles: {} }));
vi.mock('learn-card-base', async () => ({
    resolveNotificationRoute: (await import('learn-card-base/helpers/pushNotificationHelpers'))
        .resolveNotificationRoute,
    useMarkNotificationRead: () => ({ mutate: markRead }),
    useModal: () => ({ closeAllModals }),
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
        fireEvent.click(screen.getByRole('button', { name: label }));

        expect(markRead).toHaveBeenCalledWith({ notificationId: 'notice' });
        expect(closeAllModals).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId('notification-route')).toHaveTextContent(path);
    });

    it('does not expose an action for malformed metadata', () => {
        show('RECOGNITION_CLAIM_READY', { recognitionDraftId: `${draftId}/bad` });
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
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
