import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EscrowHoldRestartThrottledError } from '@learncard/sss-key-manager';
import { EscrowSharedContactError } from '@learncard/types';
import { EscrowRecoveryPanel, formatTimeRemaining } from './EscrowRecoveryPanel';
import {
    clearPendingEscrowRecovery,
    loadPendingEscrowRecovery,
    savePendingEscrowRecovery,
} from './escrowRecoveryStorage';

const logError = vi.hoisted(() => vi.fn());
vi.mock('learn-card-base', () => ({ getLogger: () => ({ error: logError }) }));

vi.mock('./escrowRecoveryStorage', () => ({
    isEscrowRecoveryStorageAvailable: () => true,
    loadPendingEscrowRecovery: vi.fn().mockResolvedValue(undefined),
    savePendingEscrowRecovery: vi.fn().mockResolvedValue(undefined),
    clearPendingEscrowRecovery: vi.fn().mockResolvedValue(undefined),
}));

describe('EscrowRecoveryPanel', () => {
    it('defaults to delayed recovery when PIN availability is unknown', async () => {
        render(
            <EscrowRecoveryPanel
                view="start"
                available
                onStart={vi.fn()}
                onStatus={vi.fn()}
                onRecover={vi.fn()}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );
        expect(screen.queryByLabelText('PIN digit 1')).not.toBeInTheDocument();
        expect(await screen.findByText('Start a 7-day recovery')).toBeInTheDocument();
    });

    it('only runs the hold: PIN sign-in lives on the first screen', async () => {
        const onUsePin = vi.fn();
        render(
            <EscrowRecoveryPanel
                view="start"
                available
                pinAvailable
                onUsePin={onUsePin}
                onStart={vi.fn()}
                onStatus={vi.fn()}
                onRecover={vi.fn()}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );
        expect(await screen.findByText('Start a 7-day recovery')).toBeInTheDocument();
        expect(screen.queryByLabelText('PIN digit 1')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Use my recovery PIN instead' }));
        expect(onUsePin).toHaveBeenCalledOnce();
    });

    it('explains a refused reset for a shared school email and hides the 7-day option', async () => {
        const onUsePin = vi.fn();
        render(
            <EscrowRecoveryPanel
                view="start"
                available
                pinAvailable
                onUsePin={onUsePin}
                onStart={vi.fn().mockRejectedValue(new EscrowSharedContactError())}
                onStatus={vi.fn()}
                onRecover={vi.fn()}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );
        fireEvent.click(await screen.findByText('Start a 7-day recovery'));
        expect(
            await screen.findByText(/Your school email is also used by another account/)
        ).toBeInTheDocument();
        expect(screen.queryByText('Start a 7-day recovery')).not.toBeInTheDocument();
        expect(
            screen.queryByText('Something went wrong. Please try again.')
        ).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Use my recovery PIN instead' }));
        expect(onUsePin).toHaveBeenCalledOnce();
    });

    it('offers no PIN link without a PIN', async () => {
        render(
            <EscrowRecoveryPanel
                view="start"
                available
                onStart={vi.fn()}
                onStatus={vi.fn()}
                onRecover={vi.fn()}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );
        expect(await screen.findByText('Start a 7-day recovery')).toBeInTheDocument();
        expect(screen.queryByText('Use my recovery PIN instead')).not.toBeInTheDocument();
    });

    describe('email sender note (app brand differs from the enclave brand)', () => {
        const emailSender = { sender: 'LearnCard', brand: 'VetPass', mixed: false };
        const codeNote =
            "We'll email you a code from LearnCard, the service that secures your VetPass account.";
        const updatesNote =
            'Some emails about this request come from LearnCard, the service that secures your VetPass account.';
        const pendingHold = (confirmed: boolean) => {
            const releaseAfter = new Date(Date.now() + 86400000).toISOString();
            vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
                holdId: 'hold-confirm-1',
                resumeToken: 'token',
                clientEphemeralPrivateKey: 'key',
                releaseAfter,
                requiresConfirmation: true,
                expectations: {
                    tenant: 'learncard',
                    did: 'did:key:z6Mkexample',
                    holdId: 'hold-confirm-1',
                    clientEphemeralPublicKey: 'ephemeral-pub',
                    blobHash: 'blob-hash',
                    authorityGeneration: 'generation-1',
                    holdDigest: 'hold-digest',
                    ledgerPublicKey: 'ledger-pub',
                    keyId: 'key-1',
                },
            });
            return vi.fn().mockResolvedValue({ status: 'pending', confirmed, releaseAfter });
        };
        const panel = (props: Partial<React.ComponentProps<typeof EscrowRecoveryPanel>> = {}) => (
            <EscrowRecoveryPanel
                view="start"
                available
                onStart={vi.fn()}
                onStatus={vi.fn()}
                onRecover={vi.fn()}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
                {...props}
            />
        );

        it('names the sender before a 7-day recovery starts', async () => {
            render(panel({ emailSender }));
            expect(await screen.findByText('Start a 7-day recovery')).toBeInTheDocument();
            expect(screen.getByText(codeNote)).toBeInTheDocument();
        });

        it('shows nothing when the brands match (no emailSender)', async () => {
            render(panel());
            expect(await screen.findByText('Start a 7-day recovery')).toBeInTheDocument();
            expect(screen.queryByText(/the service that secures your/)).not.toBeInTheDocument();
        });

        it('names the sender on the confirm-code step', async () => {
            render(panel({ view: 'status', emailSender, onStatus: pendingHold(false) }));
            expect(await screen.findByText('Check your email')).toBeInTheDocument();
            expect(screen.getByText(codeNote)).toBeInTheDocument();
        });

        it('names the sender of hold updates while the 7 days run', async () => {
            render(panel({ view: 'status', emailSender, onStatus: pendingHold(true) }));
            expect(await screen.findByText('Recovery in progress')).toBeInTheDocument();
            expect(screen.getByText(updatesNote)).toBeInTheDocument();
        });

        // D21: with the app brand sealed, the stored blob may still carry either brand.
        describe('when this app seals its own brand (mixed)', () => {
            const mixed = { ...emailSender, mixed: true };
            const codeMixed =
                'Your code may come from VetPass or from LearnCard, the service that secures your VetPass account.';
            const updatesMixed =
                'Some emails about this request may come from VetPass or from LearnCard, the service that secures your VetPass account.';

            it('says the code may come from either brand', async () => {
                render(panel({ emailSender: mixed }));
                expect(await screen.findByText('Start a 7-day recovery')).toBeInTheDocument();
                expect(screen.getByText(codeMixed)).toBeInTheDocument();
                expect(screen.queryByText(codeNote)).not.toBeInTheDocument();
            });

            it('says hold updates may come from either brand', async () => {
                render(panel({ view: 'status', emailSender: mixed, onStatus: pendingHold(true) }));
                expect(await screen.findByText('Recovery in progress')).toBeInTheDocument();
                expect(screen.getByText(updatesMixed)).toBeInTheDocument();
            });
        });

        // D21: LearnCard (its own authority brand) names a co-tenant app that may have sealed
        // its brand on a shared DID.
        describe('when another app on the account may have sealed its brand (shared)', () => {
            const shared = { sender: 'VetPass', brand: 'LearnCard', mixed: true, shared: true };
            const codeShared =
                'If you also use VetPass with this account, your code may come from VetPass instead of LearnCard.';
            const updatesShared =
                'If you also use VetPass with this account, some emails about this request may come from VetPass instead of LearnCard.';

            it('says the code may come from the other app', async () => {
                render(panel({ emailSender: shared }));
                expect(await screen.findByText('Start a 7-day recovery')).toBeInTheDocument();
                expect(screen.getByText(codeShared)).toBeInTheDocument();
                expect(screen.queryByText(/the service that secures your/)).not.toBeInTheDocument();
            });

            it('says hold updates may come from the other app', async () => {
                render(panel({ view: 'status', emailSender: shared, onStatus: pendingHold(true) }));
                expect(await screen.findByText('Recovery in progress')).toBeInTheDocument();
                expect(screen.getByText(updatesShared)).toBeInTheDocument();
            });
        });
    });

    const mockOnStart = vi.fn();
    const mockOnStatus = vi.fn();
    const mockOnRecover = vi.fn();
    // Fixture initiating-client bindings for an authority-mode (Nitro) hold;
    // shared so every test that needs a non-legacy `requiresConfirmation`
    // record uses the same shape as production's `EscrowRecoveryExpectations`.
    const expectations = {
        tenant: 'learncard',
        did: 'did:key:z6Mkexample',
        holdId: 'hold-confirm-1',
        clientEphemeralPublicKey: 'ephemeral-pub',
        blobHash: 'blob-hash',
        authorityGeneration: 'generation-1',
        holdDigest: 'hold-digest',
        ledgerPublicKey: 'ledger-pub',
        keyId: 'key-1',
    };

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it.each([false, true])(
        'expires a missing hold on first load (cleanup fails initially: %s)',
        async cleanupFails => {
            vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
                holdId: expectations.holdId,
                resumeToken: 'token',
                clientEphemeralPrivateKey: 'key',
                releaseAfter: new Date(Date.now() + 86400000).toISOString(),
                requiresConfirmation: true,
                expectations,
            });
            if (cleanupFails) {
                vi.mocked(clearPendingEscrowRecovery).mockRejectedValueOnce(
                    new Error('storage unavailable')
                );
            }
            const onStatus = vi.fn().mockResolvedValue(null);
            render(
                <EscrowRecoveryPanel
                    view="status"
                    available
                    onStart={vi.fn()}
                    onStatus={onStatus}
                    onRecover={vi.fn()}
                    onConfirmCode={vi.fn()}
                    onResendCode={vi.fn()}
                />
            );
            if (cleanupFails) {
                expect(
                    await screen.findByText("We couldn't check your request right now.")
                ).toBeVisible();
                expect(screen.queryByText(/This recovery request expired/)).not.toBeInTheDocument();
                expect(logError).toHaveBeenCalledExactlyOnceWith('recovery.storage.clear.failed', {
                    errorType: 'Error',
                });
                fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
            }
            expect(
                await screen.findByText('This recovery request expired. Start a new one.')
            ).toBeVisible();
            expect(clearPendingEscrowRecovery).toHaveBeenCalledWith(expectations.holdId, 'default');
            expect(clearPendingEscrowRecovery).toHaveBeenCalledTimes(cleanupFails ? 2 : 1);
            expect(onStatus).toHaveBeenCalledTimes(cleanupFails ? 2 : 1);
            expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument();
            expect(
                screen.queryByText("We couldn't check your request right now.")
            ).not.toBeInTheDocument();
            expect(logError).not.toHaveBeenCalledWith(
                'recovery.status.load.failed',
                expect.anything()
            );
            if (!cleanupFails) expect(logError).not.toHaveBeenCalled();
        }
    );

    it.each([true, undefined])(
        'clears the retry banner and handles cancellation (confirmation: %s)',
        async requiresConfirmation => {
            const releaseAfter = new Date(Date.now() + 86400000).toISOString();
            vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
                holdId: 'hold-confirm-1',
                resumeToken: 'token',
                clientEphemeralPrivateKey: 'key',
                releaseAfter,
                requiresConfirmation,
                expectations,
            });
            let resolveRetry!: (value: unknown) => void;
            const onStatus = vi
                .fn()
                .mockResolvedValueOnce({ status: 'pending', confirmed: true, releaseAfter })
                .mockRejectedValueOnce(new Error('private failure'))
                .mockImplementationOnce(
                    () =>
                        new Promise(resolve => {
                            resolveRetry = resolve;
                        })
                );
            // Software holds do not read status on mount.
            if (!requiresConfirmation)
                onStatus
                    .mockReset()
                    .mockRejectedValueOnce(new Error('private failure'))
                    .mockImplementationOnce(
                        () =>
                            new Promise(resolve => {
                                resolveRetry = resolve;
                            })
                    );
            render(
                <EscrowRecoveryPanel
                    view="status"
                    available
                    onStart={vi.fn()}
                    onStatus={onStatus}
                    onRecover={vi.fn()}
                    onConfirmCode={vi.fn()}
                    onResendCode={vi.fn()}
                />
            );
            fireEvent.click(await screen.findByRole('button', { name: 'Check status' }));
            fireEvent.click(await screen.findByRole('button', { name: 'Try Again' }));
            expect(screen.queryByRole('alert')).not.toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Checking...' })).toBeDisabled();
            await act(async () => {
                resolveRetry({ status: 'cancelled' });
            });
            expect(await screen.findByText('This recovery request was cancelled.')).toBeVisible();
            expect(clearPendingEscrowRecovery).toHaveBeenCalledWith('hold-confirm-1', 'default');
            expect(screen.queryByText('Recovery in progress')).not.toBeInTheDocument();
            expect(
                screen.queryByText("We couldn't check your request right now.")
            ).not.toBeInTheDocument();
        }
    );

    it('clears stale errors after a failed retry followed by a successful retry', async () => {
        const releaseAfter = new Date(Date.now() + 86400000).toISOString();
        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId: expectations.holdId,
            resumeToken: 'token',
            clientEphemeralPrivateKey: 'key',
            releaseAfter,
            requiresConfirmation: true,
            expectations,
        });
        let resolveRetry!: (value: unknown) => void;
        const onStatus = vi
            .fn()
            .mockRejectedValueOnce(new Error('mount failure'))
            .mockRejectedValueOnce(new Error('retry failure'))
            .mockImplementationOnce(
                () =>
                    new Promise(resolve => {
                        resolveRetry = resolve;
                    })
            );
        render(
            <EscrowRecoveryPanel
                view="status"
                available
                onStart={vi.fn()}
                onStatus={onStatus}
                onRecover={vi.fn()}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );
        fireEvent.click(await screen.findByRole('button', { name: 'Try Again' }));
        await waitFor(() => expect(onStatus).toHaveBeenCalledTimes(2));
        fireEvent.click(await screen.findByRole('button', { name: 'Try Again' }));
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        await act(async () => {
            resolveRetry({ status: 'pending', confirmed: true, releaseAfter });
        });
        expect(await screen.findByRole('button', { name: 'Check status' })).toBeEnabled();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(
            screen.queryByText('Something went wrong. Please try again.')
        ).not.toBeInTheDocument();
    });

    it.each(['cancelled', 'expired', 'completed', 'not found'])(
        'retries failed local cleanup after a %s status result',
        async status => {
            vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
                holdId: 'hold-confirm-1',
                resumeToken: 'private-resume-token',
                clientEphemeralPrivateKey: 'private-key',
                releaseAfter: new Date(Date.now() + 86400000).toISOString(),
                requiresConfirmation: true,
                expectations,
            });
            const onStatus = vi
                .fn()
                .mockRejectedValueOnce(new Error('private status failure'))
                .mockResolvedValue(status === 'not found' ? null : { status });
            vi.mocked(clearPendingEscrowRecovery).mockRejectedValueOnce(
                new TypeError('private@example.com private-resume-token private-key')
            );
            render(
                <EscrowRecoveryPanel
                    view="status"
                    available
                    onStart={vi.fn()}
                    onStatus={onStatus}
                    onRecover={vi.fn()}
                    onConfirmCode={vi.fn()}
                    onResendCode={vi.fn()}
                />
            );
            fireEvent.click(await screen.findByRole('button', { name: 'Try Again' }));
            await waitFor(() => expect(clearPendingEscrowRecovery).toHaveBeenCalledTimes(1));
            const retry = await screen.findByRole('button', { name: 'Try Again' });
            expect(retry).toBeEnabled();
            expect(retry).toHaveClass('rounded-[20px]');
            expect(screen.queryByRole('button', { name: 'Checking...' })).not.toBeInTheDocument();
            expect(screen.getByRole('alert')).toHaveClass('bg-red-50');
            expect(screen.getByText("We couldn't check your request right now.")).toHaveClass(
                'text-red-700'
            );
            expect(logError).toHaveBeenCalledWith('recovery.storage.clear.failed', {
                errorType: 'TypeError',
            });
            expect(JSON.stringify(logError.mock.calls)).not.toContain('private');
            expect(screen.queryByText('Recovery in progress')).not.toBeInTheDocument();

            fireEvent.click(retry);
            await waitFor(() => expect(clearPendingEscrowRecovery).toHaveBeenCalledTimes(2));
            expect(clearPendingEscrowRecovery).toHaveBeenLastCalledWith(
                'hold-confirm-1',
                'default'
            );
            expect(onStatus).toHaveBeenCalledTimes(3);
            expect(screen.getByRole('alert')).toHaveTextContent(
                status === 'cancelled'
                    ? 'This recovery request was cancelled.'
                    : status === 'completed'
                      ? 'This recovery request has already finished. Start a new one.'
                      : 'This recovery request expired. Start a new one.'
            );
            expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: 'Checking...' })).not.toBeInTheDocument();
        }
    );

    it.each(['failure', 'stale', 'superseded failure'])(
        'preserves authoritative confirmation across a post-confirm %s',
        async scenario => {
            const releaseAfter = new Date(Date.now() + 86400000).toISOString();
            const newerReleaseAfter = new Date(Date.now() + 5 * 86400000).toISOString();
            vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
                holdId: 'hold-confirm-1',
                resumeToken: 'token',
                clientEphemeralPrivateKey: 'key',
                releaseAfter,
                requiresConfirmation: true,
                expectations,
            });
            let resolveOld!: (value: unknown) => void;
            let rejectOld!: (reason: Error) => void;
            const onStatus = vi
                .fn()
                .mockResolvedValueOnce({ status: 'pending', confirmed: false, releaseAfter })
                .mockImplementationOnce(
                    () =>
                        new Promise((resolve, reject) => {
                            resolveOld = resolve;
                            rejectOld = reject;
                        })
                );
            render(
                <EscrowRecoveryPanel
                    view="status"
                    available
                    onStart={vi.fn()}
                    onStatus={onStatus}
                    onRecover={vi.fn()}
                    onConfirmCode={vi.fn().mockResolvedValue({ success: true })}
                    onResendCode={vi.fn()}
                />
            );
            await screen.findByText('Check your email');
            fireEvent.paste(screen.getAllByLabelText(/Code digit/)[0], {
                clipboardData: { getData: () => '12345678' },
            });
            await waitFor(() => expect(onStatus).toHaveBeenCalledTimes(2));
            if (scenario !== 'failure') {
                if (scenario === 'stale')
                    onStatus.mockResolvedValueOnce({
                        status: 'pending',
                        confirmed: true,
                        releaseAfter: newerReleaseAfter,
                    });
                else onStatus.mockRejectedValueOnce(new Error('newer failure'));
                fireEvent.click(screen.getByRole('button', { name: 'Check status' }));
                await waitFor(() => expect(onStatus).toHaveBeenCalledTimes(3));
                if (scenario === 'stale')
                    await waitFor(() =>
                        expect(savePendingEscrowRecovery).toHaveBeenCalledWith(
                            expect.objectContaining({ releaseAfter: newerReleaseAfter }),
                            'default'
                        )
                    );
                else await screen.findByText("We couldn't check your request right now.");
            }
            await act(async () => {
                if (scenario === 'stale')
                    resolveOld({ status: 'pending', confirmed: false, releaseAfter });
                else rejectOld(new Error('private refresh failure'));
            });
            expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
            if (scenario === 'superseded failure') {
                expect(screen.getByText("We couldn't check your request right now.")).toBeVisible();
            } else {
                expect(screen.getByText('Recovery in progress')).toBeVisible();
                expect(screen.queryByRole('alert')).not.toBeInTheDocument();
                if (scenario === 'stale')
                    expect(savePendingEscrowRecovery).toHaveBeenCalledTimes(1);
            }
            if (scenario !== 'stale')
                expect(logError).toHaveBeenCalledWith('recovery.status.confirm.failed', {
                    errorType: 'Error',
                });
            expect(JSON.stringify(logError.mock.calls)).not.toContain('private refresh');
        }
    );

    it('hides code entry and countdown after a failed status read, and retries safely', async () => {
        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId: 'hold-confirm-1',
            resumeToken: 'private-resume-token',
            clientEphemeralPrivateKey: 'private-key',
            releaseAfter: new Date(Date.now() + 86400000).toISOString(),
            requiresConfirmation: true,
            expectations,
        });
        const cause = Object.assign(new Error('private@example.com'), {
            name: 'EscrowEvidenceError',
        });
        const onStatus = vi
            .fn()
            .mockRejectedValueOnce(cause)
            .mockResolvedValue({
                status: 'pending',
                confirmed: true,
                releaseAfter: new Date(Date.now() + 86400000).toISOString(),
            });
        render(
            <EscrowRecoveryPanel
                view="status"
                available
                onStart={vi.fn()}
                onStatus={onStatus}
                onRecover={vi.fn()}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );
        expect(await screen.findByText("We couldn't check your request right now.")).toBeVisible();
        expect(screen.queryByLabelText(/Code digit/)).not.toBeInTheDocument();
        expect(screen.queryByText(/Ready in/)).not.toBeInTheDocument();
        expect(logError).toHaveBeenCalledWith('recovery.status.load.failed', {
            errorType: 'EscrowEvidenceError',
        });
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        expect(await screen.findByText('Recovery in progress')).toBeVisible();
        onStatus.mockRejectedValueOnce(cause);
        fireEvent.click(screen.getByRole('button', { name: 'Check status' }));
        expect(await screen.findByText("We couldn't check your request right now.")).toBeVisible();
        expect(screen.queryByText(/Ready in/)).not.toBeInTheDocument();
        expect(logError).toHaveBeenCalledWith('recovery.action.failed', {
            errorType: 'EscrowEvidenceError',
        });
        expect(JSON.stringify(logError.mock.calls)).not.toContain('private@');
    });

    it('shows existing request card when onStart returns null resumeToken', async () => {
        const requestedAt = new Date().toISOString();
        const releaseAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        mockOnStart.mockResolvedValueOnce({
            holdId: 'hold-123',
            resumeToken: null,
            requestedAt,
            releaseAfter,
        });

        render(
            <EscrowRecoveryPanel
                view="start"
                available
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );

        await waitFor(() => expect(screen.getByText('Start a 7-day recovery')).not.toBeDisabled());
        fireEvent.click(screen.getByText('Start a 7-day recovery'));
        expect(mockOnStart).toHaveBeenCalled();

        await waitFor(() => {
            expect(screen.getByText('A recovery request is already waiting')).toBeInTheDocument();
        });

        expect(screen.getByText(/Started .* · ready .*/)).toBeInTheDocument();
        expect(screen.getByText('Lost that browser?')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument(); // No error banner
    });

    it('retains the code step and offers resend after a failed initial send', async () => {
        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce(undefined);
        mockOnStart.mockResolvedValueOnce({
            holdId: expectations.holdId,
            resumeToken: 'resume',
            clientEphemeralPrivateKey: 'private',
            requestedAt: new Date().toISOString(),
            releaseAfter: new Date(Date.now() + 604800000).toISOString(),
            requiresConfirmation: true,
            codeSent: false,
            expectations,
        });
        mockOnStatus.mockResolvedValue({ status: 'pending', confirmed: false });
        const resend = vi.fn().mockResolvedValue({ success: true });
        render(
            <EscrowRecoveryPanel
                view="start"
                available
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={vi.fn()}
                onResendCode={resend}
            />
        );
        fireEvent.click(await screen.findByText('Start a 7-day recovery'));
        expect(
            await screen.findByText("We couldn't send your code. Wait a minute before resending.")
        ).toBeInTheDocument();
        expect(screen.getAllByLabelText(/Code digit/)).toHaveLength(8);
        fireEvent.click(screen.getByText('Resend code'));
        await waitFor(() =>
            expect(resend).toHaveBeenCalledWith({
                holdId: expectations.holdId,
                resumeToken: 'resume',
            })
        );
    });

    it.each([
        ['codeMismatch', "That code isn't right. Try again."],
        ['codeExpired', 'That code has expired. Send a new one.'],
        ['codeLocked', 'Too many tries. Send a new code.'],
    ])('shows actionable copy for %s', async (reason, message) => {
        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId: expectations.holdId,
            resumeToken: 'resume',
            clientEphemeralPrivateKey: 'private',
            requestedAt: new Date().toISOString(),
            releaseAfter: new Date(Date.now() + 604800000).toISOString(),
            requiresConfirmation: true,
            expectations,
        });
        mockOnStatus.mockResolvedValue({ status: 'pending', confirmed: false });
        const confirm = vi.fn().mockRejectedValue({ status: 403, reason, message: 'secret' });
        render(
            <EscrowRecoveryPanel
                view="status"
                available
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={confirm}
                onResendCode={vi.fn()}
            />
        );
        await screen.findByText('Check your email');
        fireEvent.paste(screen.getAllByLabelText(/Code digit/)[0], {
            clipboardData: { getData: () => '12345678' },
        });
        expect(await screen.findByText(message)).toBeInTheDocument();
        expect(screen.queryByText('secret')).not.toBeInTheDocument();
    });

    it('calls onStart with restart: true when clicking Start over', async () => {
        const requestedAt = new Date().toISOString();
        const releaseAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        mockOnStart.mockResolvedValueOnce({
            holdId: 'hold-123',
            resumeToken: null,
            requestedAt,
            releaseAfter,
        });

        render(
            <EscrowRecoveryPanel
                view="start"
                available
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );

        await waitFor(() => expect(screen.getByText('Start a 7-day recovery')).not.toBeDisabled());
        fireEvent.click(screen.getByText('Start a 7-day recovery'));

        await waitFor(() => {
            expect(screen.getByText('Start over')).toBeInTheDocument();
        });

        mockOnStart.mockResolvedValueOnce({
            holdId: 'hold-456',
            resumeToken: 'token-456',
            clientEphemeralPrivateKey: 'key-456',
            requestedAt,
            releaseAfter,
        });

        fireEvent.click(screen.getByText('Start over'));

        await waitFor(() => {
            expect(mockOnStart).toHaveBeenCalledWith({ restart: true });
            expect(screen.getByText('Recovery in progress')).toBeInTheDocument();
        });
    });

    it('shows amber callout on throttled error', async () => {
        const requestedAt = new Date().toISOString();
        const releaseAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        mockOnStart.mockResolvedValueOnce({
            holdId: 'hold-123',
            resumeToken: null,
            requestedAt,
            releaseAfter,
        });

        render(
            <EscrowRecoveryPanel
                view="start"
                available
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );

        await waitFor(() => expect(screen.getByText('Start a 7-day recovery')).not.toBeDisabled());
        fireEvent.click(screen.getByText('Start a 7-day recovery'));

        await waitFor(() => {
            expect(screen.getByText('Start over')).toBeInTheDocument();
        });

        const error = new EscrowHoldRestartThrottledError(
            new Date(Date.now() + 60 * 1000).toISOString()
        );
        mockOnStart.mockRejectedValueOnce(error);

        fireEvent.click(screen.getByText('Start over'));

        await waitFor(() => {
            expect(
                screen.getByText(/A request was started recently. You can start over after/)
            ).toBeInTheDocument();
        });
    });

    it('returns to start state when clicking Back', async () => {
        const requestedAt = new Date().toISOString();
        const releaseAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        mockOnStart.mockResolvedValueOnce({
            holdId: 'hold-123',
            resumeToken: null,
            requestedAt,
            releaseAfter,
        });

        render(
            <EscrowRecoveryPanel
                view="start"
                available
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );

        await waitFor(() => expect(screen.getByText('Start a 7-day recovery')).not.toBeDisabled());
        fireEvent.click(screen.getByText('Start a 7-day recovery'));

        await waitFor(() => {
            expect(screen.getByText('Back')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByText('Back'));

        await waitFor(() => {
            expect(screen.getByText('Start a 7-day recovery')).toBeInTheDocument();
            expect(
                screen.queryByText('A recovery request is already waiting')
            ).not.toBeInTheDocument();
        });
    });

    // [B] releaseAfter can move after the start-time estimate (e.g. an
    // overdue release-warning send advances it, or confirmation corrects
    // it) — the panel must adopt the server's current value on "Check
    // status" rather than keep showing a countdown to the stale one.
    it('[B] refreshes releaseAfter from the server when clicking Check status', async () => {
        const staleReleaseAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        const freshReleaseAfter = new Date(Date.now() - 1000).toISOString();
        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId: 'hold-1',
            resumeToken: 'resume-token',
            clientEphemeralPrivateKey: 'private-key',
            releaseAfter: staleReleaseAfter,
            requestedAt: new Date(Date.now() - 1000).toISOString(),
        });
        mockOnStatus.mockResolvedValue({
            holdId: 'hold-1',
            status: 'pending' as const,
            releasePolicy: 'hold' as const,
            requestedAt: new Date(Date.now() - 1000).toISOString(),
            releaseAfter: freshReleaseAfter,
        });

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );

        expect(await screen.findByText('Check status')).toBeInTheDocument();
        expect(screen.queryByText('Ready to restore')).not.toBeInTheDocument();

        fireEvent.click(screen.getByText('Check status'));

        expect(await screen.findByText('Ready to restore')).toBeInTheDocument();
        expect(savePendingEscrowRecovery).toHaveBeenCalledWith(
            expect.objectContaining({ releaseAfter: freshReleaseAfter }),
            'default'
        );
    });

    // [P2] Confirmation recomputes the deadline server-side, but the load
    // effect only re-runs on `holdId` (which never changes here) — a delayed
    // confirmation must refresh on its own rather than wait for a manual
    // "Check status" click or a remount.
    it('[P2] refreshes the countdown immediately after a delayed confirmation, without remounting', async () => {
        const holdId = 'hold-confirm-1';
        const resumeToken = 'resume-token-1';
        const requestedAt = new Date(Date.now() - 1000).toISOString();
        const creationEstimate = new Date(Date.now() + 1000 * 60 * 60).toISOString();
        const confirmedReleaseAfter = new Date(Date.now() + 1000 * 60 * 60 * 24 * 3).toISOString();

        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'private-key',
            releaseAfter: creationEstimate,
            requestedAt,
            requiresConfirmation: true,
            expectations,
        });
        mockOnStatus
            .mockResolvedValueOnce({
                holdId,
                status: 'pending' as const,
                releasePolicy: 'hold' as const,
                requestedAt,
                releaseAfter: creationEstimate,
                requiresConfirmation: true,
                confirmed: false,
            })
            .mockResolvedValueOnce({
                holdId,
                status: 'pending' as const,
                releasePolicy: 'hold' as const,
                requestedAt,
                releaseAfter: confirmedReleaseAfter,
                confirmed: true,
            });
        const onConfirmCode = vi.fn().mockResolvedValue({ success: true });

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={onConfirmCode}
                onResendCode={vi.fn()}
            />
        );

        expect(await screen.findByText('Check your email')).toBeInTheDocument();

        fireEvent.paste(screen.getAllByLabelText(/Code digit/)[0], {
            clipboardData: { getData: () => '12345678' },
        });

        await waitFor(() => {
            expect(onConfirmCode).toHaveBeenCalledWith({
                holdId,
                resumeToken,
                code: '12345678',
                expectations,
            });
        });

        await waitFor(() => {
            expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
            expect(
                screen.getByText(
                    new Intl.DateTimeFormat(undefined, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                    }).format(new Date(confirmedReleaseAfter))
                )
            ).toBeInTheDocument();
        });
        expect(mockOnStatus).toHaveBeenCalledTimes(2);
    });

    it('waits for the mount-time status before allowing confirmation', async () => {
        const holdId = 'hold-confirm-race-1';
        const resumeToken = 'resume-token-race-1';
        const requestedAt = new Date(Date.now() - 1000).toISOString();
        const creationEstimate = new Date(Date.now() + 1000 * 60 * 60).toISOString();
        const confirmedReleaseAfter = new Date(Date.now() + 1000 * 60 * 60 * 24 * 3).toISOString();

        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'private-key',
            releaseAfter: creationEstimate,
            requestedAt,
            requiresConfirmation: true,
            expectations,
        });

        let resolveMountStatus!: (value: unknown) => void;
        mockOnStatus
            .mockImplementationOnce(
                () =>
                    new Promise(resolve => {
                        resolveMountStatus = resolve;
                    })
            )
            .mockResolvedValueOnce({
                holdId,
                status: 'pending' as const,
                releasePolicy: 'hold' as const,
                requestedAt,
                releaseAfter: confirmedReleaseAfter,
                confirmed: true,
            });
        const onConfirmCode = vi.fn().mockResolvedValue({ success: true });

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={onConfirmCode}
                onResendCode={vi.fn()}
            />
        );

        await waitFor(() => expect(mockOnStatus).toHaveBeenCalledTimes(1));
        expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
        expect(screen.getByText('Checking...')).toBeVisible();
        resolveMountStatus({
            holdId,
            status: 'pending',
            releaseAfter: creationEstimate,
            requiresConfirmation: true,
            confirmed: false,
        });
        expect(await screen.findByText('Check your email')).toBeVisible();

        fireEvent.paste(screen.getAllByLabelText(/Code digit/)[0], {
            clipboardData: { getData: () => '12345678' },
        });

        const confirmedFormatted = new Intl.DateTimeFormat(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
        }).format(new Date(confirmedReleaseAfter));

        // Confirmation and its post-confirm refresh have both landed.
        await waitFor(() => {
            expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
            expect(screen.getByText(confirmedFormatted)).toBeInTheDocument();
        });

        expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
        expect(screen.getByText(confirmedFormatted)).toBeInTheDocument();
    });

    it('loads an already-confirmed hold without showing code entry and adopts a refreshed deadline', async () => {
        const holdId = 'hold-confirm-race-2';
        const resumeToken = 'resume-token-race-2';
        const requestedAt = new Date(Date.now() - 1000).toISOString();
        const creationEstimate = new Date(Date.now() + 1000 * 60 * 60).toISOString();
        const olderReleaseAfter = new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString();
        const newerReleaseAfter = new Date(Date.now() + 1000 * 60 * 60 * 24 * 5).toISOString();

        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'private-key',
            releaseAfter: creationEstimate,
            requestedAt,
            requiresConfirmation: true,
            expectations,
        });

        let resolveMountStatus!: (value: unknown) => void;
        mockOnStatus
            .mockImplementationOnce(
                () =>
                    new Promise(resolve => {
                        resolveMountStatus = resolve;
                    })
            )
            .mockResolvedValueOnce({
                holdId,
                status: 'pending' as const,
                releasePolicy: 'hold' as const,
                requestedAt,
                releaseAfter: newerReleaseAfter,
                confirmed: true,
            });
        const onConfirmCode = vi.fn().mockResolvedValue({ success: true });

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={onConfirmCode}
                onResendCode={vi.fn()}
            />
        );

        await waitFor(() => expect(mockOnStatus).toHaveBeenCalledTimes(1));
        expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
        resolveMountStatus({
            holdId,
            status: 'pending',
            releaseAfter: olderReleaseAfter,
            requiresConfirmation: true,
            confirmed: true,
        });
        expect(await screen.findByText('Recovery in progress')).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Check status' }));

        const newerFormatted = new Intl.DateTimeFormat(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
        }).format(new Date(newerReleaseAfter));
        const olderFormatted = new Intl.DateTimeFormat(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
        }).format(new Date(olderReleaseAfter));

        await waitFor(() => {
            expect(screen.getByText(newerFormatted)).toBeInTheDocument();
        });

        expect(screen.getByText(newerFormatted)).toBeInTheDocument();
        expect(screen.queryByText(olderFormatted)).not.toBeInTheDocument();
    });

    // [P2] checkStatus previously reported "ok to continue" from hold status
    // alone (pending/cancelled/expired/completed), ignoring whether the
    // *refreshed* releaseAfter had moved into the future — an already-open
    // Restore click would call onRecover one tick too early.
    it('[P2] does not call onRecover when the refreshed deadline moves into the future', async () => {
        const holdId = 'hold-restore-1';
        const resumeToken = 'resume-token-restore-1';
        const requestedAt = new Date(Date.now() - 1000 * 60 * 60).toISOString();
        const pastReleaseAfter = new Date(Date.now() - 1000).toISOString();
        const futureReleaseAfter = new Date(Date.now() + 1000 * 60 * 60 * 24 * 2).toISOString();

        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'private-key',
            releaseAfter: pastReleaseAfter,
            requestedAt,
        });
        mockOnStatus.mockResolvedValue({
            holdId,
            status: 'pending' as const,
            releasePolicy: 'hold' as const,
            requestedAt,
            releaseAfter: futureReleaseAfter,
        });

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );

        expect(await screen.findByText('Restore my account')).toBeInTheDocument();

        fireEvent.click(screen.getByText('Restore my account'));

        await waitFor(() => {
            expect(screen.getByText('Recovery in progress')).toBeInTheDocument();
        });
        expect(screen.queryByText('Restore my account')).not.toBeInTheDocument();
        expect(mockOnRecover).not.toHaveBeenCalled();
    });

    it('[P2] calls onRecover once when the refreshed deadline has already passed', async () => {
        const holdId = 'hold-restore-2';
        const resumeToken = 'resume-token-restore-2';
        const requestedAt = new Date(Date.now() - 1000 * 60 * 60).toISOString();
        const pastReleaseAfter = new Date(Date.now() - 1000).toISOString();
        const refreshedPastReleaseAfter = new Date(Date.now() - 500).toISOString();

        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'private-key',
            releaseAfter: pastReleaseAfter,
            requestedAt,
        });
        mockOnStatus.mockResolvedValue({
            holdId,
            status: 'pending' as const,
            releasePolicy: 'hold' as const,
            requestedAt,
            releaseAfter: refreshedPastReleaseAfter,
        });
        mockOnRecover.mockResolvedValue(undefined);

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );

        expect(await screen.findByText('Restore my account')).toBeInTheDocument();

        fireEvent.click(screen.getByText('Restore my account'));

        await waitFor(() => {
            expect(mockOnRecover).toHaveBeenCalledTimes(1);
        });
        expect(mockOnRecover).toHaveBeenCalledWith({
            method: 'escrow',
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'private-key',
        });
    });

    it('[P2] keeps the previous deadline and does not crash when the post-confirm status is malformed', async () => {
        const holdId = 'hold-confirm-2';
        const resumeToken = 'resume-token-2';
        const requestedAt = new Date(Date.now() - 1000).toISOString();
        const creationEstimate = new Date(Date.now() + 1000 * 60 * 60).toISOString();

        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'private-key',
            releaseAfter: creationEstimate,
            requestedAt,
            requiresConfirmation: true,
            expectations,
        });
        mockOnStatus
            .mockResolvedValueOnce({
                holdId,
                status: 'pending' as const,
                releasePolicy: 'hold' as const,
                requestedAt,
                releaseAfter: creationEstimate,
                requiresConfirmation: true,
                confirmed: false,
            })
            .mockResolvedValueOnce({
                holdId,
                status: 'pending' as const,
                releasePolicy: 'hold' as const,
                requestedAt,
                releaseAfter: 'not-a-real-date',
                confirmed: true,
            });
        const onConfirmCode = vi.fn().mockResolvedValue({ success: true });

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={onConfirmCode}
                onResendCode={vi.fn()}
            />
        );

        expect(await screen.findByText('Check your email')).toBeInTheDocument();

        fireEvent.paste(screen.getAllByLabelText(/Code digit/)[0], {
            clipboardData: { getData: () => '12345678' },
        });

        await waitFor(() => {
            expect(onConfirmCode).toHaveBeenCalled();
        });
        await waitFor(() => {
            expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
        });

        expect(
            screen.getByText(
                new Intl.DateTimeFormat(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                }).format(new Date(creationEstimate))
            )
        ).toBeInTheDocument();
    });

    // Nitro escrow recovery binds every status/confirm/restore call to the
    // bindings captured when the hold started; none of those calls' own
    // responses ever carry `expectations`, so the panel must keep passing the
    // *original* value through rather than ever treating a response's absence
    // of the field as "clear it".
    it('[expectations] retains the hold-start expectations across status, confirm, and restore calls', async () => {
        const holdId = 'hold-expect-1';
        const resumeToken = 'resume-expect-1';
        const requestedAt = new Date(Date.now() - 1000).toISOString();
        const pastReleaseAfter = new Date(Date.now() - 1000).toISOString();

        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'private-key',
            releaseAfter: pastReleaseAfter,
            requestedAt,
            requiresConfirmation: true,
            expectations,
        });
        // Mount-time status check (requiresConfirmation effect): not yet confirmed.
        mockOnStatus.mockResolvedValueOnce({
            holdId,
            status: 'pending' as const,
            releasePolicy: 'hold' as const,
            requestedAt,
            releaseAfter: pastReleaseAfter,
            requiresConfirmation: true,
            confirmed: false,
        });
        const onConfirmCode = vi.fn().mockResolvedValue({ success: true });

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={onConfirmCode}
                onResendCode={vi.fn()}
            />
        );

        expect(await screen.findByText('Check your email')).toBeInTheDocument();
        expect(mockOnStatus).toHaveBeenCalledWith(
            expect.objectContaining({ holdId, resumeToken, expectations })
        );

        // Authoritative status refresh triggered by confirmation.
        mockOnStatus.mockResolvedValueOnce({
            holdId,
            status: 'pending' as const,
            releasePolicy: 'hold' as const,
            requestedAt,
            releaseAfter: pastReleaseAfter,
            confirmed: true,
        });

        fireEvent.paste(screen.getAllByLabelText(/Code digit/)[0], {
            clipboardData: { getData: () => '12345678' },
        });

        await waitFor(() => {
            expect(onConfirmCode).toHaveBeenCalledWith(
                expect.objectContaining({ holdId, resumeToken, code: '12345678', expectations })
            );
        });
        await waitFor(() => {
            expect(screen.getByText('Restore my account')).toBeInTheDocument();
        });

        mockOnStatus.mockResolvedValueOnce({
            holdId,
            status: 'pending' as const,
            releasePolicy: 'hold' as const,
            requestedAt,
            releaseAfter: pastReleaseAfter,
            confirmed: true,
        });
        mockOnRecover.mockResolvedValueOnce(undefined);

        fireEvent.click(screen.getByText('Restore my account'));

        await waitFor(() => {
            expect(mockOnRecover).toHaveBeenCalledWith(
                expect.objectContaining({ method: 'escrow', holdId, resumeToken, expectations })
            );
        });
        expect(mockOnStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({ holdId, resumeToken, expectations })
        );
    });

    // Only authority (Nitro) mode ever reports `requiresConfirmation`, and that
    // mode always returns `expectations` alongside a fresh hold (see
    // EscrowRecoveryStart) -- a stored record with the former but not the
    // latter predates this requirement and can never satisfy a Nitro
    // status/confirm call, so it must be dropped rather than resumed.
    it('[expectations] clears a legacy Nitro hold missing expectations and shows the start view', async () => {
        const holdId = 'hold-legacy-1';
        vi.mocked(loadPendingEscrowRecovery).mockResolvedValueOnce({
            holdId,
            resumeToken: 'resume-legacy-1',
            clientEphemeralPrivateKey: 'private-key',
            releaseAfter: new Date(Date.now() + 1000 * 60 * 60).toISOString(),
            requestedAt: new Date().toISOString(),
            requiresConfirmation: true,
        });

        render(
            <EscrowRecoveryPanel
                view="start"
                available
                onStart={mockOnStart}
                onStatus={mockOnStatus}
                onRecover={mockOnRecover}
                onConfirmCode={vi.fn()}
                onResendCode={vi.fn()}
            />
        );

        expect(
            await screen.findByText('This recovery request is no longer valid. Start a new one.')
        ).toBeInTheDocument();
        expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
        await waitFor(() => expect(screen.getByText('Start a 7-day recovery')).not.toBeDisabled());
        expect(clearPendingEscrowRecovery).toHaveBeenCalledWith(holdId, 'default');
        expect(mockOnStatus).not.toHaveBeenCalled();
    });

    it('shows honest fallback error and hides raw error when confirm code fails', async () => {
        const holdId = 'hold-123';
        const resumeToken = 'token-123';
        vi.mocked(loadPendingEscrowRecovery).mockResolvedValue({
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'priv-123',
            releaseAfter: new Date(Date.now() + 100000).toISOString(),
            requestedAt: new Date().toISOString(),
            requiresConfirmation: true,
            expectations,
        });

        const rawErrorText = 'RAW_BACKEND_ERROR_TEXT_DO_NOT_SHOW';
        const onConfirmCode = vi
            .fn()
            .mockRejectedValue(Object.assign(new Error(rawErrorText), { status: 403 }));

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={vi.fn()}
                onStatus={vi.fn().mockResolvedValue({
                    holdId,
                    status: 'pending',
                    releasePolicy: 'hold',
                    requestedAt: new Date().toISOString(),
                    releaseAfter: new Date(Date.now() + 100000).toISOString(),
                    confirmed: false,
                })}
                onRecover={vi.fn()}
                onConfirmCode={onConfirmCode}
                onResendCode={vi.fn()}
            />
        );

        expect(await screen.findByText('Check your email')).toBeInTheDocument();

        fireEvent.paste(screen.getAllByLabelText(/Code digit/)[0], {
            clipboardData: { getData: () => '12345678' },
        });

        await waitFor(() => {
            expect(onConfirmCode).toHaveBeenCalled();
        });

        expect(
            await screen.findByText(
                "That code didn't work or expired. Check it and try again, or tap Resend code for a new one."
            )
        ).toBeInTheDocument();
        expect(screen.queryByText(rawErrorText)).not.toBeInTheDocument();
    });

    it('shows network error and hides raw error when confirm code fails with non-403', async () => {
        const holdId = 'hold-123';
        const resumeToken = 'token-123';
        vi.mocked(loadPendingEscrowRecovery).mockResolvedValue({
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'priv-123',
            releaseAfter: new Date(Date.now() + 100000).toISOString(),
            requestedAt: new Date().toISOString(),
            requiresConfirmation: true,
            expectations,
        });

        const rawErrorText = 'RAW_BACKEND_ERROR_TEXT_DO_NOT_SHOW';
        const onConfirmCode = vi.fn().mockRejectedValue(new Error(rawErrorText));

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={vi.fn()}
                onStatus={vi.fn().mockResolvedValue({
                    holdId,
                    status: 'pending',
                    releasePolicy: 'hold',
                    requestedAt: new Date().toISOString(),
                    releaseAfter: new Date(Date.now() + 100000).toISOString(),
                    confirmed: false,
                })}
                onRecover={vi.fn()}
                onConfirmCode={onConfirmCode}
                onResendCode={vi.fn()}
            />
        );

        expect(await screen.findByText('Check your email')).toBeInTheDocument();

        fireEvent.paste(screen.getAllByLabelText(/Code digit/)[0], {
            clipboardData: { getData: () => '12345678' },
        });

        await waitFor(() => {
            expect(onConfirmCode).toHaveBeenCalled();
        });

        expect(
            await screen.findByText('Something went wrong. Check your connection and try again.')
        ).toBeInTheDocument();
        expect(screen.queryByText(rawErrorText)).not.toBeInTheDocument();
    });

    it('shows honest fallback error and hides raw error when resend code fails', async () => {
        const holdId = 'hold-123';
        const resumeToken = 'token-123';
        vi.mocked(loadPendingEscrowRecovery).mockResolvedValue({
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'priv-123',
            releaseAfter: new Date(Date.now() + 100000).toISOString(),
            requestedAt: new Date().toISOString(),
            requiresConfirmation: true,
            expectations,
        });

        const rawErrorText = 'RAW_BACKEND_ERROR_TEXT_DO_NOT_SHOW';
        const onResendCode = vi
            .fn()
            .mockRejectedValue(Object.assign(new Error(rawErrorText), { status: 403 }));

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={vi.fn()}
                onStatus={vi.fn().mockResolvedValue({
                    holdId,
                    status: 'pending',
                    releasePolicy: 'hold',
                    requestedAt: new Date().toISOString(),
                    releaseAfter: new Date(Date.now() + 100000).toISOString(),
                    confirmed: false,
                })}
                onRecover={vi.fn()}
                onConfirmCode={vi.fn()}
                onResendCode={onResendCode}
            />
        );

        expect(await screen.findByText('Check your email')).toBeInTheDocument();

        fireEvent.click(screen.getByText('Resend code'));

        await waitFor(() => {
            expect(onResendCode).toHaveBeenCalled();
        });

        expect(
            await screen.findByText(
                "You've asked for several codes recently. Please wait a bit and try again."
            )
        ).toBeInTheDocument();
        expect(screen.queryByText(rawErrorText)).not.toBeInTheDocument();
    });

    it('shows network error and hides raw error when resend code fails with non-403', async () => {
        const holdId = 'hold-123';
        const resumeToken = 'token-123';
        vi.mocked(loadPendingEscrowRecovery).mockResolvedValue({
            holdId,
            resumeToken,
            clientEphemeralPrivateKey: 'priv-123',
            releaseAfter: new Date(Date.now() + 100000).toISOString(),
            requestedAt: new Date().toISOString(),
            requiresConfirmation: true,
            expectations,
        });

        const rawErrorText = 'RAW_BACKEND_ERROR_TEXT_DO_NOT_SHOW';
        const onResendCode = vi.fn().mockRejectedValue(new Error(rawErrorText));

        render(
            <EscrowRecoveryPanel
                view="status"
                available={false}
                onStart={vi.fn()}
                onStatus={vi.fn().mockResolvedValue({
                    holdId,
                    status: 'pending',
                    releasePolicy: 'hold',
                    requestedAt: new Date().toISOString(),
                    releaseAfter: new Date(Date.now() + 100000).toISOString(),
                    confirmed: false,
                })}
                onRecover={vi.fn()}
                onConfirmCode={vi.fn()}
                onResendCode={onResendCode}
            />
        );

        expect(await screen.findByText('Check your email')).toBeInTheDocument();

        fireEvent.click(screen.getByText('Resend code'));

        await waitFor(() => {
            expect(onResendCode).toHaveBeenCalled();
        });

        expect(
            await screen.findByText(
                "We couldn't send a new code. Check your connection and try again."
            )
        ).toBeInTheDocument();
        expect(screen.queryByText(rawErrorText)).not.toBeInTheDocument();
    });
});

describe('formatTimeRemaining', () => {
    it('formats days and hours', () => {
        expect(formatTimeRemaining(1000 * 60 * 60 * 24 * 6 + 1000 * 60 * 60 * 23)).toBe(
            'Ready in 6 days 23 hr'
        );
        expect(formatTimeRemaining(1000 * 60 * 60 * 24 * 1 + 1000 * 60 * 60 * 2)).toBe(
            'Ready in 1 day 2 hr'
        );
    });

    it('formats hours and minutes', () => {
        expect(formatTimeRemaining(1000 * 60 * 60 * 4 + 1000 * 60 * 12)).toBe(
            'Ready in 4 hr 12 min'
        );
    });

    it('formats minutes', () => {
        expect(formatTimeRemaining(1000 * 60 * 3 + 1000 * 45)).toBe('Ready in 3 min');
    });

    it('formats seconds', () => {
        expect(formatTimeRemaining(1000 * 45)).toBe('Ready in 45 sec');
    });

    it('formats ready', () => {
        expect(formatTimeRemaining(0)).toBe('Ready');
        expect(formatTimeRemaining(-1000)).toBe('Ready');
    });
});
