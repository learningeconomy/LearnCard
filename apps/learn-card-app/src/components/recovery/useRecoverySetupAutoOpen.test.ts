import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ modals: [] as unknown[] }));
vi.mock('learn-card-base', () => ({ useModalsContext: () => ({ modals: mocks.modals }) }));

import { markProtectStepOffered } from './protectStepFlag';
import { ESCROW_ANSWER_WAIT_MS, useRecoverySetupAutoOpen } from './useRecoverySetupAutoOpen';

const did = 'did:key:z6MkAutoOpen';
const base = {
    did,
    recoverySupported: true,
    recoveryMethodCount: 0 as number | null,
    escrowEnrollment: 'not-enrolled' as string | undefined,
};

describe('useRecoverySetupAutoOpen', () => {
    beforeEach(() => {
        localStorage.clear();
        mocks.modals = [];
    });

    it('opens setup once for an account onboarding left with no way back in', () => {
        markProtectStepOffered(did);
        const open = vi.fn();
        const { rerender } = renderHook(p => useRecoverySetupAutoOpen(p), {
            initialProps: { ...base, openRecoverySetup: open },
        });
        expect(open).toHaveBeenCalledExactlyOnceWith({ reason: 'no-way-back-in' });
        rerender({ ...base, openRecoverySetup: open });
        renderHook(() => useRecoverySetupAutoOpen({ ...base, openRecoverySetup: open }));
        expect(open).toHaveBeenCalledTimes(1);
    });

    it('waits for no open modal, then opens', () => {
        markProtectStepOffered(did);
        mocks.modals = [{}];
        const open = vi.fn();
        const { rerender } = renderHook(p => useRecoverySetupAutoOpen(p), {
            initialProps: { ...base, openRecoverySetup: open },
        });
        expect(open).not.toHaveBeenCalled();
        mocks.modals = [];
        rerender({ ...base, openRecoverySetup: open });
        expect(open).toHaveBeenCalledTimes(1);
    });

    it('opens once for an enrolled account whose school contact is now shared', () => {
        const open = vi.fn();
        renderHook(() =>
            useRecoverySetupAutoOpen({
                ...base,
                escrowEnrollment: 'enrolled',
                contactShared: true,
                openRecoverySetup: open,
            })
        );
        expect(open).toHaveBeenCalledExactlyOnceWith({ reason: 'shared-contact' });
    });

    it('opens after a bounded wait when escrow never reports (failed enrollment check)', () => {
        vi.useFakeTimers();
        try {
            markProtectStepOffered(did);
            const open = vi.fn();
            renderHook(() =>
                useRecoverySetupAutoOpen({
                    ...base,
                    escrowEnrollment: undefined,
                    openRecoverySetup: open,
                })
            );
            expect(open).not.toHaveBeenCalled();
            act(() => {
                vi.advanceTimersByTime(ESCROW_ANSWER_WAIT_MS);
            });
            expect(open).toHaveBeenCalledExactlyOnceWith({ reason: 'no-way-back-in' });
        } finally {
            vi.useRealTimers();
        }
    });

    it('still opens for a shared address after the earlier setup prompt was dismissed', () => {
        markProtectStepOffered(did);
        const open = vi.fn();
        const { rerender } = renderHook(p => useRecoverySetupAutoOpen(p), {
            initialProps: { ...base, contactShared: false, openRecoverySetup: open },
        });
        expect(open).toHaveBeenLastCalledWith({ reason: 'no-way-back-in' });
        // Later: enrolled, then the sealed school address becomes shared.
        rerender({
            ...base,
            escrowEnrollment: 'enrolled',
            contactShared: true,
            openRecoverySetup: open,
        });
        expect(open).toHaveBeenCalledTimes(2);
        expect(open).toHaveBeenLastCalledWith({ reason: 'shared-contact' });
    });

    it.each([
        ['onboarding did not flag the account', { flagged: false }],
        ['escrow is still being checked', { escrowEnrollment: undefined }],
        ['escrow is enrolled', { escrowEnrollment: 'enrolled' }],
        ['a recovery method exists', { recoveryMethodCount: 1 }],
        ['the method count is loading', { recoveryMethodCount: null }],
        ['recovery is unsupported', { recoverySupported: false }],
    ])('does not open when %s', (_label, override) => {
        const { flagged = true, ...rest } = override as { flagged?: boolean };
        if (flagged) markProtectStepOffered(did);
        const open = vi.fn();
        renderHook(() => useRecoverySetupAutoOpen({ ...base, ...rest, openRecoverySetup: open }));
        expect(open).not.toHaveBeenCalled();
    });
});
