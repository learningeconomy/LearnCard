// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ClassLinkAwareModals } from './ClassLinkAwareModals';

const mocks = vi.hoisted(() => ({
    modals: [] as { id: number; generation: number; open: boolean }[],
    forceCloseModalByToken: vi.fn(),
}));
vi.mock('learn-card-base', () => ({
    Modals: () => <div data-testid="modal-host" />,
    useModalsContext: () => ({ modals: mocks.modals }),
    useModal: () => ({ forceCloseModalByToken: mocks.forceCloseModalByToken }),
}));

describe('ClassLinkAwareModals', () => {
    it('keeps ordinary modal lifecycle mounted, then suspends and dismisses the old stack for a handoff', () => {
        mocks.modals = [{ id: 1, generation: 2, open: true }];
        const { rerender } = render(<ClassLinkAwareModals suspended={false} />);
        expect(screen.queryByTestId('modal-host')).not.toBeNull();
        expect(mocks.forceCloseModalByToken).not.toHaveBeenCalled();

        rerender(<ClassLinkAwareModals suspended />);
        expect(screen.queryByTestId('modal-host')).toBeNull();
        expect(mocks.forceCloseModalByToken).toHaveBeenCalledWith({ id: 1, generation: 2 });

        // The old stack is still finishing its normal exit animation.
        mocks.modals = [{ id: 1, generation: 2, open: false }];
        rerender(<ClassLinkAwareModals suspended={false} />);
        expect(screen.queryByTestId('modal-host')).toBeNull();

        mocks.modals = [];
        rerender(<ClassLinkAwareModals suspended={false} />);
        expect(screen.queryByTestId('modal-host')).not.toBeNull();
    });
});
