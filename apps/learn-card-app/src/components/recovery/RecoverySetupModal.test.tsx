import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// Stub URL methods that don't exist in happy-dom/jsdom
beforeAll(() => {
    if (!URL.createObjectURL) {
        URL.createObjectURL = vi.fn();
    }
    if (!URL.revokeObjectURL) {
        URL.revokeObjectURL = vi.fn();
    }
});

vi.mock('@capacitor/core', () => ({
    Capacitor: { isNativePlatform: () => false },
}));

vi.mock('@learncard/sss-key-manager', () => ({
    isWebAuthnSupported: () => true,
}));

vi.mock('learn-card-base', async () => ({
    getLogger: () => ({ error: vi.fn() }),
    isSameEscrowPinError: (await import('learn-card-base/auth-coordinator/errors'))
        .isSameEscrowPinError,
    Toggle: (
        await import('../../../../../packages/learn-card-base/src/components/form-inputs/Toggle')
    ).default,
}));

import RecoverySetupModal from './RecoverySetupModal';
import { createRecoverySetupRunner } from '../../../../../packages/learn-card-base/src/auth-coordinator/recoverySetup';
import { createRecoveryPinActions } from '../../providers/recoveryPinActions';

const renderModal = (
    initialMethod: 'passkey' | 'phrase' | 'backup' | 'email',
    onCompleted = vi.fn(),
    overrides: Partial<React.ComponentProps<typeof RecoverySetupModal>> = {}
) => {
    const props: React.ComponentProps<typeof RecoverySetupModal> = {
        initialMethod,
        onCompleted,
        existingMethods: [],
        maskedRecoveryEmail: null,
        onSetupPasskey: vi.fn().mockResolvedValue('credential-id'),
        onGeneratePhrase: vi.fn().mockResolvedValue({
            phrase: 'one two three',
            challengeWordIndices: [0, 2],
            challengeWordOptions: [
                ['one', 'four', 'five', 'six', 'seven', 'eight'],
                ['three', 'nine', 'ten', 'eleven', 'twelve', 'thirteen'],
            ],
        }),
        onConfirmPhrase: vi.fn().mockResolvedValue(undefined),
        onSetupBackup: vi.fn().mockResolvedValue('{}'),
        onConfirmBackup: vi.fn().mockResolvedValue(undefined),
        onAddRecoveryEmail: vi.fn().mockResolvedValue(undefined),
        onVerifyRecoveryEmail: vi.fn().mockResolvedValue({ maskedEmail: 'r***@example.com' }),
        onSetupEmailRecovery: vi.fn().mockResolvedValue(undefined),
        onConfirmEmailRecovery: vi.fn().mockResolvedValue(undefined),
        onClose: vi.fn(),
        ...overrides,
    };

    const { container } = render(<RecoverySetupModal {...props} />);
    return { onCompleted, props, container };
};

describe('RecoverySetupModal prompt integration', () => {
    it('says why it opened on its own', () => {
        renderModal('passkey', vi.fn(), { initialMethod: undefined, reason: 'shared-contact' });
        expect(screen.getByTestId('recovery-setup-reason')).toHaveTextContent(
            "Your school email is now also used by another account, so we can't send reset codes there."
        );
    });

    it('shows no reason line when opened by the user', () => {
        renderModal('passkey', vi.fn(), { initialMethod: undefined });
        expect(screen.queryByTestId('recovery-setup-reason')).not.toBeInTheDocument();
    });

    it.each([false, true])(
        'PIN settings (existing PIN: %s) retry activation without re-saving',
        async hasPin => {
            const activate = vi
                .fn()
                .mockRejectedValueOnce(new Error('offline'))
                .mockResolvedValue(undefined);
            const identity = {};
            const runner = createRecoverySetupRunner(
                () => ({ identity, needsActivation: true, activate }),
                vi.fn()
            );
            const save = vi.fn().mockResolvedValue(undefined);
            const actions = createRecoveryPinActions({
                runRecoverySetup: runner.run,
                resetRecoverySetup: runner.reset,
                setEscrowPin: save,
                clearEscrowPin: vi.fn(),
            });
            const getEnrollment = vi.fn().mockResolvedValue({
                state: 'enrolled',
                ...(hasPin ? { escrowPin: { state: 'enabled' } } : {}),
            });
            renderModal('email', vi.fn(), {
                onGetEscrowEnrollmentState: getEnrollment,
                onEnableEscrowRecovery: vi.fn(),
                onDisableEscrowRecovery: vi.fn(),
                onSetEscrowPin: actions.setEscrowPin,
                onClearEscrowPin: actions.clearEscrowPin,
            });
            fireEvent.click(
                await screen.findByRole('button', {
                    name: hasPin ? 'Change' : 'Set a recovery PIN',
                })
            );
            const enterPin = () =>
                fireEvent.paste(screen.getAllByLabelText(/PIN digit/)[0], {
                    clipboardData: { getData: () => '135790' },
                });
            enterPin();
            enterPin();
            await waitFor(() => expect(activate).toHaveBeenCalledOnce());
            await waitFor(() =>
                expect(screen.getAllByLabelText(/PIN digit/)[0]).not.toBeDisabled()
            );
            expect(screen.getByText('Confirm your PIN')).toBeInTheDocument();
            expect(getEnrollment).toHaveBeenCalledOnce();
            enterPin();
            await waitFor(() =>
                expect(screen.queryByText('Confirm your PIN')).not.toBeInTheDocument()
            );
            expect(save).toHaveBeenCalledOnce();
            expect(activate).toHaveBeenCalledTimes(2);
            expect(getEnrollment).toHaveBeenCalledTimes(2);
        }
    );

    it('shows Set PIN pill when enrolled without a PIN and opens PIN entry', async () => {
        const onSetEscrowPin = vi.fn().mockResolvedValue(undefined);
        renderModal('email', vi.fn(), {
            onGetEscrowEnrollmentState: vi.fn().mockResolvedValue({ state: 'enrolled' }),
            onDisableEscrowRecovery: vi.fn(),
            onEnableEscrowRecovery: vi.fn(),
            onSetEscrowPin,
        });

        const setPinButton = await screen.findByRole('button', { name: 'Set a recovery PIN' });
        expect(setPinButton).toBeInTheDocument();

        fireEvent.click(setPinButton);
        expect(screen.getByText('Enter a 6-digit PIN')).toBeInTheDocument();
    });

    it('Change PIN explains a refused same PIN and starts over at the first entry', async () => {
        const same = new Error('Choose a different PIN from the one you just used.');
        same.name = 'SameEscrowPinError';
        const onSetEscrowPin = vi.fn().mockRejectedValueOnce(same).mockResolvedValue(undefined);
        renderModal('email', vi.fn(), {
            onGetEscrowEnrollmentState: vi
                .fn()
                .mockResolvedValue({ state: 'enrolled', escrowPin: { state: 'enabled' } }),
            onDisableEscrowRecovery: vi.fn(),
            onEnableEscrowRecovery: vi.fn(),
            onSetEscrowPin,
        });
        fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
        const enterPin = (pin: string) =>
            fireEvent.paste(screen.getAllByLabelText(/PIN digit/)[0], {
                clipboardData: { getData: () => pin },
            });
        enterPin('135790');
        enterPin('135790');

        expect(
            await screen.findByText('Choose a different PIN from the one you just used.')
        ).toBeInTheDocument();
        expect(screen.queryByText('Something went wrong. Please try again.')).toBeNull();
        expect(screen.getByText('Enter a 6-digit PIN')).toBeInTheDocument();
        expect(onSetEscrowPin).toHaveBeenCalledWith('135790');

        enterPin('246802');
        enterPin('246802');
        await waitFor(() => expect(onSetEscrowPin).toHaveBeenLastCalledWith('246802'));
    });

    it('shows Change and Remove buttons when PIN is set', async () => {
        const onClearEscrowPin = vi.fn().mockResolvedValue(undefined);
        renderModal('email', vi.fn(), {
            onGetEscrowEnrollmentState: vi
                .fn()
                .mockResolvedValue({ state: 'enrolled', escrowPin: { state: 'enabled' } }),
            onDisableEscrowRecovery: vi.fn(),
            onEnableEscrowRecovery: vi.fn(),
            onSetEscrowPin: vi.fn(),
            onClearEscrowPin,
        });

        const changeButton = await screen.findByRole('button', { name: 'Change' });
        const removeButton = await screen.findByRole('button', { name: 'Remove PIN' });

        expect(changeButton).toBeInTheDocument();
        expect(removeButton).toBeInTheDocument();

        fireEvent.click(removeButton);
        expect(
            screen.getByText(/Are you sure you want to remove your recovery PIN/)
        ).toBeInTheDocument();
        // Nothing is removed until the destructive confirm button is pressed.
        expect(onClearEscrowPin).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.queryByText(/Are you sure you want to remove/)).toBeNull();
        expect(onClearEscrowPin).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Remove PIN' }));
        const confirm = screen.getAllByRole('button', { name: 'Remove PIN' }).at(-1)!;
        expect(confirm.className).toMatch(/bg-red-600/);
        fireEvent.click(confirm);
        await waitFor(() => expect(onClearEscrowPin).toHaveBeenCalledOnce());
    });

    it.each(['enrolled', 'opted-out'] as const)('renders automatic recovery %s', async state => {
        renderModal('email', vi.fn(), {
            onGetEscrowEnrollmentState: vi.fn().mockResolvedValue(state),
            onDisableEscrowRecovery: vi.fn(),
            onEnableEscrowRecovery: vi.fn(),
        });
        expect(await screen.findByRole('switch')).toHaveAttribute(
            'aria-checked',
            String(state === 'enrolled')
        );
        expect(
            screen.getByText(state === 'enrolled' ? 'Restore after a 7-day wait' : 'Off')
        ).toBeInTheDocument();
    });

    it('confirms before disabling automatic recovery', async () => {
        const onDisableEscrowRecovery = vi.fn().mockResolvedValue(undefined);
        renderModal('email', vi.fn(), {
            onGetEscrowEnrollmentState: vi
                .fn()
                .mockResolvedValueOnce('enrolled')
                .mockResolvedValue('opted-out'),
            onDisableEscrowRecovery,
            onEnableEscrowRecovery: vi.fn(),
        });
        fireEvent.click(await screen.findByRole('switch'));
        expect(onDisableEscrowRecovery).not.toHaveBeenCalled();
        expect(
            screen.getByText(
                'Without automatic recovery, losing every device and every recovery method means losing your account.'
            )
        ).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
        await waitFor(() =>
            expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
        );
        expect(onDisableEscrowRecovery).toHaveBeenCalledOnce();
    });

    it('keeps automatic recovery on after a precondition failure', async () => {
        renderModal('email', vi.fn(), {
            onGetEscrowEnrollmentState: vi.fn().mockResolvedValue('enrolled'),
            onDisableEscrowRecovery: vi
                .fn()
                .mockRejectedValue(Object.assign(new Error('private details'), { status: 412 })),
            onEnableEscrowRecovery: vi.fn(),
        });
        fireEvent.click(await screen.findByRole('switch'));
        fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Set up another recovery method first.'
        );
        expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
        expect(screen.getByRole('switch')).not.toBeDisabled();
        expect(screen.queryByText('private details')).not.toBeInTheDocument();
    });

    it.each(['opted-out', 'not-enrolled'] as const)(
        'enables automatic recovery from %s',
        async state => {
            const onEnableEscrowRecovery = vi.fn().mockResolvedValue({ enrolled: true });
            renderModal('email', vi.fn(), {
                onGetEscrowEnrollmentState: vi
                    .fn()
                    .mockResolvedValueOnce(state)
                    .mockResolvedValue('enrolled'),
                onDisableEscrowRecovery: vi.fn(),
                onEnableEscrowRecovery,
            });
            const toggle = await screen.findByRole('switch');
            fireEvent.click(toggle);
            await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
            expect(onEnableEscrowRecovery).toHaveBeenCalledOnce();
        }
    );
    it('keeps passkey setup open on activation failure and retries activation only', async () => {
        const { onCompleted, props } = renderModal('passkey');
        const activate = vi
            .fn()
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue(undefined);
        const identity = {};
        const runner = createRecoverySetupRunner(
            () => ({ identity, needsActivation: true, activate }),
            vi.fn()
        );
        const setup = vi.fn().mockResolvedValue('credential-id');
        vi.mocked(props.onSetupPasskey).mockImplementation(() => runner.run('passkey', setup));

        fireEvent.click(screen.getByRole('button', { name: 'Set Up Passkey' }));
        await screen.findByText('Could not finish account setup. Please try again.');
        expect(onCompleted).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Set Up Passkey' }));
        await waitFor(() => expect(onCompleted).toHaveBeenCalledWith('passkey'));
        expect(setup).toHaveBeenCalledOnce();
        expect(activate).toHaveBeenCalledTimes(2);
    });

    it('retries activation after a consumed phrase confirmation without reporting early success', async () => {
        const { onCompleted, props } = renderModal('phrase');
        const activate = vi
            .fn()
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue(undefined);
        const identity = {};
        const runner = createRecoverySetupRunner(
            () => ({ identity, needsActivation: true, activate }),
            vi.fn()
        );
        const confirm = vi.fn().mockResolvedValue(undefined);
        vi.mocked(props.onConfirmPhrase).mockImplementation(() => runner.run('phrase', confirm));

        fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Phrase' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Next: check it' }));

        fireEvent.click(await screen.findByRole('button', { name: 'one' }));
        fireEvent.click(await screen.findByRole('button', { name: 'three' }));

        await waitFor(() => expect(activate).toHaveBeenCalledOnce());
        expect(onCompleted).not.toHaveBeenCalled();

        await screen.findByText('Something went wrong. Please try again.');

        fireEvent.click(await screen.findByRole('button', { name: 'three' }));
        await waitFor(() => expect(onCompleted).toHaveBeenCalledWith('phrase'));
        expect(confirm).toHaveBeenCalledOnce();
        expect(activate).toHaveBeenCalledTimes(2);
        expect(vi.mocked(props.onConfirmPhrase).mock.calls).toEqual([
            [['one', 'three']],
            [['one', 'three']],
        ]);
    });

    const startPhraseChallenge = async (
        overrides: Partial<React.ComponentProps<typeof RecoverySetupModal>> = {}
    ) => {
        const rendered = renderModal('phrase', vi.fn(), overrides);
        fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Phrase' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Next: check it' }));
        return rendered;
    };

    it('asks one tap-to-confirm question at a time with localized progress', async () => {
        await startPhraseChallenge();

        expect(await screen.findByRole('heading', { name: 'Which word is #1?' })).toBeVisible();
        expect(screen.getByText('1 of 2')).toBeInTheDocument();
        expect(screen.getByRole('group', { name: 'Which word is #1?' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'one' }));

        expect(await screen.findByRole('heading', { name: 'Which word is #3?' })).toBeVisible();
        expect(screen.getByText('2 of 2')).toBeInTheDocument();
    });

    it('disables a wrong word and explains without confirming', async () => {
        const { props } = await startPhraseChallenge();

        fireEvent.click(await screen.findByRole('button', { name: 'four' }));

        expect(
            await screen.findByText("That's not word #1. Check your saved phrase and try again.")
        ).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'four' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'one' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Show my phrase again' })).toBeNull();
        expect(props.onConfirmPhrase).not.toHaveBeenCalled();
    });

    it('offers to show the phrase again after two wrong taps', async () => {
        await startPhraseChallenge();

        fireEvent.click(await screen.findByRole('button', { name: 'four' }));
        fireEvent.click(screen.getByRole('button', { name: 'five' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Show my phrase again' }));

        expect(await screen.findByRole('button', { name: 'Next: check it' })).toBeInTheDocument();
    });

    it('falls back to typed words when choices are unavailable', async () => {
        const { props } = await startPhraseChallenge({
            onGeneratePhrase: vi.fn().mockResolvedValue({
                phrase: 'one two three',
                challengeWordIndices: [0, 2],
            }),
        });

        const inputs = await screen.findAllByRole('textbox');
        expect(inputs).toHaveLength(2);
        fireEvent.change(inputs[0]!, { target: { value: 'one' } });
        fireEvent.change(inputs[1]!, { target: { value: 'three' } });
        fireEvent.click(screen.getByRole('button', { name: 'Confirm Recovery Phrase' }));

        await waitFor(() => expect(props.onConfirmPhrase).toHaveBeenCalledWith(['one', 'three']));
    });

    it('hides email when recovery keys cannot be sent', () => {
        renderModal('email', vi.fn(), { emailAvailable: false });

        expect(screen.queryByRole('button', { name: 'Email' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Generate Recovery Phrase' })).toBeTruthy();
    });

    it('opens on the requested passkey method and reports terminal completion', async () => {
        const { onCompleted, props } = renderModal('passkey');

        fireEvent.click(screen.getByRole('button', { name: 'Set Up Passkey' }));

        await waitFor(() => expect(props.onSetupPasskey).toHaveBeenCalledOnce());
        expect(onCompleted).toHaveBeenCalledWith('passkey');
    });

    it('starts the passkey prompt on open when the caller already asked for it', async () => {
        const { onCompleted, props } = renderModal('passkey', vi.fn(), { autoStart: true });

        await waitFor(() => expect(props.onSetupPasskey).toHaveBeenCalledOnce());
        expect(onCompleted).toHaveBeenCalledWith('passkey');
    });

    it('generates the phrase on open when the caller already asked for it, once', async () => {
        const { onCompleted, props } = renderModal('phrase', vi.fn(), { autoStart: true });

        await waitFor(() => expect(props.onGeneratePhrase).toHaveBeenCalledOnce());
        expect(await screen.findByRole('button', { name: 'Next: check it' })).toBeInTheDocument();
        expect(onCompleted).not.toHaveBeenCalled();
    });

    it('waits for the user without autoStart', () => {
        const { props } = renderModal('passkey');
        expect(props.onSetupPasskey).not.toHaveBeenCalled();
    });

    it('waits for phrase confirmation before reporting completion', async () => {
        const { onCompleted, props } = renderModal('phrase');

        fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Phrase' }));
        await waitFor(() => expect(props.onGeneratePhrase).toHaveBeenCalledOnce());
        expect(onCompleted).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Next: check it' }));
        expect(onCompleted).not.toHaveBeenCalled();

        const challengeButtons = await screen.findAllByRole('button', {
            name: /one|four|five|six|seven|eight/,
        });
        expect(challengeButtons).toHaveLength(6);

        fireEvent.click(await screen.findByRole('button', { name: 'one' }));
        fireEvent.click(await screen.findByRole('button', { name: 'three' }));

        await waitFor(() => expect(props.onConfirmPhrase).toHaveBeenCalledWith(['one', 'three']));
        expect(onCompleted).toHaveBeenCalledWith('phrase');
    });

    it('waits for backup download confirmation before reporting completion', async () => {
        const createObjectURL = vi.fn().mockReturnValue('blob:backup');
        const revokeObjectURL = vi.fn();
        vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
        const anchorClick = vi
            .spyOn(HTMLAnchorElement.prototype, 'click')
            .mockImplementation(() => {});
        const { onCompleted, props } = renderModal('backup');

        fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), {
            target: { value: 'secure-password' },
        });
        fireEvent.change(screen.getByPlaceholderText('Type it again'), {
            target: { value: 'secure-password' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Generate Backup File' }));

        await waitFor(() => expect(props.onSetupBackup).toHaveBeenCalledWith('secure-password'));
        expect(onCompleted).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Download Backup File' }));
        fireEvent.change(screen.getByPlaceholderText('Type it again'), {
            target: { value: 'secure-password' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Verify Backup File' }));

        expect(onCompleted).not.toHaveBeenCalled();
        await waitFor(() =>
            expect(props.onConfirmBackup).toHaveBeenCalledWith('{}', 'secure-password')
        );
        expect(onCompleted).toHaveBeenCalledWith('backup');
        vi.unstubAllGlobals();
        anchorClick.mockRestore();
    });

    it('reports email completion only after the recovery key is sent', async () => {
        const { onCompleted, props } = renderModal('email');

        fireEvent.change(screen.getByPlaceholderText('personal@gmail.com'), {
            target: { value: 'recovery@example.com' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Send Verification Code' }));
        await waitFor(() =>
            expect(props.onAddRecoveryEmail).toHaveBeenCalledWith('recovery@example.com')
        );
        expect(onCompleted).not.toHaveBeenCalled();

        fireEvent.change(screen.getByPlaceholderText('123456'), {
            target: { value: '123456' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Verify Code' }));
        await waitFor(() => expect(props.onVerifyRecoveryEmail).toHaveBeenCalledWith('123456'));
        expect(onCompleted).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Send Recovery Key' }));
        await waitFor(() => expect(props.onSetupEmailRecovery).toHaveBeenCalledOnce());
        expect(onCompleted).not.toHaveBeenCalled();

        fireEvent.change(screen.getByPlaceholderText('123456'), {
            target: { value: '654321' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Confirm Recovery Key' }));

        await waitFor(() => expect(props.onConfirmEmailRecovery).toHaveBeenCalledWith('654321'));
        expect(onCompleted).toHaveBeenCalledWith('email');
    });

    it('renders a close button that calls onClose even while activation is pending', () => {
        const onClose = vi.fn();
        renderModal('email', vi.fn(), { isActivationPending: true, onClose });

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(onClose).toHaveBeenCalledOnce();
    });

    it('shows the update form when clicking Change on a fully protected account', async () => {
        renderModal('email', vi.fn(), {
            existingMethods: [
                { type: 'email', createdAt: '2023-01-01' },
                { type: 'phrase', createdAt: '2023-01-01' },
                { type: 'backup', createdAt: '2023-01-01' },
                { type: 'passkey', createdAt: '2023-01-01' },
            ],
        });

        expect(screen.getByText("You're fully protected.")).toBeInTheDocument();

        const changeButtons = screen.getAllByRole('button', { name: 'Change' });

        // Click Change on phrase (index 1)
        fireEvent.click(changeButtons[1]);
        expect(screen.getByRole('button', { name: 'Generate New Phrase' })).toBeInTheDocument();

        // Click Cancel
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.getByText("You're fully protected.")).toBeInTheDocument();

        // Click Change on backup (index 2)
        fireEvent.click(changeButtons[2]);
        expect(screen.getByRole('button', { name: 'Generate New Backup' })).toBeInTheDocument();
    });
});

describe('RecoverySetupModal unfinished-check guard', () => {
    const guardTitle = 'Finish setting up your recovery phrase?';

    const startPhraseCheck = async (
        overrides: Partial<React.ComponentProps<typeof RecoverySetupModal>> = {}
    ) => {
        const rendered = renderModal('phrase', vi.fn(), overrides);
        fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Phrase' }));
        await screen.findByRole('button', { name: 'Next: check it' });
        expect(await screen.findByText('Step 1 of 2 · Save')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Next: check it' }));
        expect(await screen.findByText('Step 2 of 2 · Check')).toBeInTheDocument();
        return rendered;
    };

    it('asks before closing mid-check and returns to the question on Finish setup', async () => {
        const { props } = await startPhraseCheck();

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(screen.getByRole('alertdialog', { name: guardTitle })).toBeInTheDocument();
        expect(props.onClose).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));

        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(screen.getByRole('heading', { name: 'Which word is #1?' })).toBeInTheDocument();
    });

    it('closes once when the user deliberately discards', async () => {
        const { props } = await startPhraseCheck();

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        fireEvent.click(screen.getByRole('button', { name: 'Discard phrase' }));

        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('guards the bottom Skip button and tab switches too', async () => {
        const { props } = await startPhraseCheck();

        fireEvent.click(screen.getByRole('button', { name: 'Skip for Now' }));
        expect(screen.getByRole('alertdialog', { name: guardTitle })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }));

        fireEvent.click(screen.getByRole('button', { name: /Backup/ }));
        expect(screen.getByRole('alertdialog', { name: guardTitle })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Discard phrase' }));

        expect(props.onClose).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Generate Backup File' })).toBeInTheDocument();
    });

    it('marks the unfinished method on its tab', async () => {
        await startPhraseCheck();

        expect(screen.getByRole('button', { name: /Phrase.*Not finished/ })).toBeInTheDocument();
    });

    it('lets the host backdrop go through the same guard', async () => {
        let requestClose: (() => void) | undefined;
        const { props } = await startPhraseCheck({
            registerCloseRequest: fn => {
                requestClose = fn;
            },
        });

        requestClose?.();

        expect(await screen.findByRole('alertdialog', { name: guardTitle })).toBeInTheDocument();
        expect(props.onClose).not.toHaveBeenCalled();
    });

    it('closes immediately when nothing is unfinished', () => {
        const { props } = renderModal('phrase');

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('closes immediately after the check passes', async () => {
        const { props } = await startPhraseCheck();

        fireEvent.click(screen.getByRole('button', { name: 'one' }));
        fireEvent.click(await screen.findByRole('button', { name: 'three' }));
        await waitFor(() => expect(props.onConfirmPhrase).toHaveBeenCalled());
        await waitFor(() => expect(screen.queryByText('Step 2 of 2 · Check')).toBeNull());

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it('asks before closing after a backup download that has not been checked', async () => {
        vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        const { props } = renderModal('backup');

        fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), {
            target: { value: 'secure-password' },
        });
        fireEvent.change(screen.getByPlaceholderText('Type it again'), {
            target: { value: 'secure-password' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Generate Backup File' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Download Backup File' }));
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(
            screen.getByRole('alertdialog', { name: 'Finish setting up your backup file?' })
        ).toBeInTheDocument();
        expect(props.onClose).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
        click.mockRestore();
    });
});

describe('RecoverySetupModal security row', () => {
    const row = () => screen.getByRole('button', { name: /Sign out of other devices/ });

    it('offers a quiet "Sign out of other devices" row last, under "Security"', () => {
        const onSignOutOtherDevices = vi.fn();
        const { container } = renderModal('phrase', vi.fn(), { onSignOutOtherDevices });

        const section = screen.getByRole('region', { name: 'Security' });
        expect(section).toBeInTheDocument();
        expect(row().textContent).toContain('Lost a device or see something unfamiliar?');
        // Neutral, not destructive: the red button lives on the secure flow's confirm screen.
        expect(row().className).not.toMatch(/red/);
        expect(row().innerHTML).not.toMatch(/text-red|border-red|bg-red/);
        // Last thing in the modal.
        expect(container.firstElementChild?.lastElementChild).toBe(section);
        // The old boxed card is gone.
        expect(screen.queryByText(/Signed in somewhere you don't recognize/)).toBeNull();
        expect(screen.queryByRole('button', { name: 'Sign out of all other devices' })).toBeNull();

        fireEvent.click(row());
        expect(onSignOutOtherDevices).toHaveBeenCalledOnce();
    });

    it('shows no amber dot without a signal', () => {
        renderModal('phrase', vi.fn(), { onSignOutOtherDevices: vi.fn() });

        expect(screen.queryByTestId('sign-out-attention-dot')).toBeNull();
        expect(row()).toHaveAccessibleName('Sign out of other devices');
        expect(row()).toHaveAccessibleDescription('Lost a device or see something unfamiliar?');
    });

    it('shows an amber dot when wrong PIN entries are recorded', () => {
        renderModal('phrase', vi.fn(), {
            onSignOutOtherDevices: vi.fn(),
            signOutAttention: true,
        });

        const dot = screen.getByTestId('sign-out-attention-dot');
        expect(dot.className).toMatch(/bg-amber/);
        // The name is the label alone; the signal and caption are separate descriptions.
        expect(row()).toHaveAccessibleName('Sign out of other devices');
        expect(row()).toHaveAccessibleDescription(
            'Your PIN was entered incorrectly. Lost a device or see something unfamiliar?'
        );
    });

    it('hides the row without a handler', () => {
        renderModal('phrase');

        expect(screen.queryByRole('region', { name: 'Security' })).toBeNull();
        expect(screen.queryByRole('button', { name: /Sign out of other devices/ })).toBeNull();
    });
});
