import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

const hcpMutateAsync = vi.fn().mockResolvedValue({});

vi.mock('learn-card-base/hcp/useHcp', () => ({
    useHcpChange: () => ({ mutateAsync: hcpMutateAsync, isPending: false }),
}));

vi.mock('learn-card-base', async () => {
    const actual = await vi.importActual<typeof import('learn-card-base')>('learn-card-base');
    return {
        ...actual,
        useGetCurrentLCNUser: () => ({ currentLCNUser: { displayName: 'Taylor', profileId: 't' } }),
        useModal: () => ({ newModal: vi.fn(), closeModal: vi.fn() }),
        useWallet: () => ({ initWallet: vi.fn() }),
        useToast: () => ({ presentToast: vi.fn() }),
    };
});

import type { ActivityItem, ConnectedApp } from './dataSharingModel';
import { resolveDrawerPrivacyGates } from './DataSharingDrawer';
import { ActivityDetailDialog } from './ActivityDetailDialog';
import { ActivityView } from './ActivityView';
import { HomeView } from './HomeView';

const wrap = (node: React.ReactNode) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return <QueryClientProvider client={qc}>{node}</QueryClientProvider>;
};

describe('Review regressions (Findings 3, 6, 7, 9)', () => {
    it('Finding 3: enforces age-based minor gate and shareMultipleEnabled flag', () => {
        // Age-classified minor on a regular (non-child) profile
        const minorDob = String(new Date().getFullYear() - 10) + '-06-15';
        const minorGates = resolveDrawerPrivacyGates({
            profileType: 'parent',
            dob: minorDob,
            country: 'US',
            shareMultipleEnabled: true,
        });
        expect(minorGates.isMinor).toBe(true);
        expect(minorGates.showViewStats).toBe(false);

        // Adult with shareMultipleEnabled disabled
        const adultDisabled = resolveDrawerPrivacyGates({
            profileType: 'parent',
            dob: '1990-01-01',
            country: 'US',
            shareMultipleEnabled: false,
        });
        expect(adultDisabled.isMinor).toBe(false);
        expect(adultDisabled.showOwnerLinks).toBe(false);
        expect(adultDisabled.showViewStats).toBe(true);
    });

    it('Finding 6: confirms current readers before restoring a removed memory from Activity and clears snapshot', async () => {
        hcpMutateAsync.mockClear();
        const onMemoryRestored = vi.fn();
        const onClose = vi.fn();
        const app = {
            id: 'did:key:claude',
            name: 'Claude Code',
            status: 'active',
            memoryReadAreas: ['myWork'],
        } as unknown as ConnectedApp;
        const item: ActivityItem = {
            id: 'act-1',
            tab: 'action',
            initiator: 'user',
            actorName: 'You',
            message: 'Removed a memory from My work',
            timestamp: Date.parse('2026-12-18T19:00:00.000Z'),
            dateOnly: false,
            withdrawnEntryId: 'entry-1',
        };
        const removed = new Map([
            [
                'entry-1',
                { entryId: 'entry-1', areaId: 'myWork' as const, text: 'I work on LearnCard' },
            ],
        ]);

        render(
            wrap(
                <ActivityDetailDialog
                    item={item}
                    apps={[app]}
                    removedMemories={removed}
                    onMemoryRestored={onMemoryRestored}
                    onClose={onClose}
                    onOpenAppDetail={vi.fn()}
                />
            )
        );

        fireEvent.click(screen.getByRole('button', { name: 'Undo removal' }));
        expect(hcpMutateAsync).not.toHaveBeenCalled();
        expect(screen.getByText(/Restoring this memory will share it with:/)).toBeTruthy();
        expect(screen.getByText('Claude Code')).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));
        await waitFor(() => expect(hcpMutateAsync).toHaveBeenCalledTimes(1));
        expect(onMemoryRestored).toHaveBeenCalledWith('entry-1');
    });

    it('Finding 7: gates My Portable Memory entry point on hcpEnabled', () => {
        const baseProps = {
            apps: [],
            pendingRequests: [],
            memoryCount: 3,
            areasWithMemoriesCount: 2,
            unreadActivityCount: 0,
            appsExpanded: false,
            onToggleAppsExpanded: vi.fn(),
            onOpenMemory: vi.fn(),
            onOpenActivity: vi.fn(),
            onOpenSingleRequest: vi.fn(),
            onOpenAppDetail: vi.fn(),
            onOpenPrivacySubview: vi.fn(),
            publicProfile: { checked: true, disabled: false, onToggle: vi.fn() },
            aiFeatures: { checked: true, disabled: false, onToggle: vi.fn() },
            isMinor: false,
        };

        const { rerender } = render(<HomeView {...baseProps} hcpEnabled={false} />);
        expect(screen.queryByText('My Portable Memory')).toBeNull();

        rerender(<HomeView {...baseProps} hcpEnabled={true} />);
        expect(screen.getByText('My Portable Memory')).toBeTruthy();
    });

    it('Finding 9: renders Load older activity button when more audit pages exist', () => {
        const onLoadMore = vi.fn();
        render(
            wrap(
                <ActivityView
                    items={[]}
                    apps={[]}
                    removedMemories={new Map()}
                    hasMoreActivity={true}
                    isLoadingMoreActivity={false}
                    onLoadMoreActivity={onLoadMore}
                    onOpenAppDetail={vi.fn()}
                />
            )
        );

        const btn = screen.getByRole('button', { name: 'Load older activity' });
        fireEvent.click(btn);
        expect(onLoadMore).toHaveBeenCalledTimes(1);
    });
});
