import React, { useState } from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import { checkmarkCircleOutline } from 'learn-card-base/icons/ionicons';
import { Overlay, isSameEscrowPinError } from 'learn-card-base';
import { validatePin } from '@learncard/sss-key-manager';
import { RecoveryPinInput } from './RecoveryPinInput';
import { EscrowPinNotice } from './EscrowPinNotice';
import { m } from '../../paraglide/messages.js';

export type RecoveryPinSetupReason =
    | 'first-time'
    | 'after-recovery'
    | 'after-hold-recovery'
    | 'pin-reset-required'
    /** The PIN was entered wrong too many times; a new one makes it usable again. */
    | 'pin-locked'
    /**
     * The current PIN has recorded wrong entries, so it never gets a fresh attempt
     * budget again; only a different PIN does (the coordinator rejects the PIN just
     * used with SameEscrowPinError). Skipping keeps the PIN with its reduced budget.
     */
    | 'new-pin-required';

interface RecoveryPinSetupOverlayProps {
    setPin: (pin: string) => Promise<void>;
    onComplete: () => void;
    onSkip: () => void;
    reason?: RecoveryPinSetupReason;
}

export const RecoveryPinSetupOverlay: React.FC<RecoveryPinSetupOverlayProps> = ({
    setPin: savePin,
    onComplete,
    onSkip,
    reason = 'first-time',
}) => {
    const afterRecovery = reason === 'after-recovery';
    const afterHoldRecovery = reason === 'after-hold-recovery';
    const pinResetRequired = reason === 'pin-reset-required';
    const pinLocked = reason === 'pin-locked';
    const newPinRequired = reason === 'new-pin-required';
    const [step, setStep] = useState<'enter' | 'confirm' | 'saving' | 'success'>('enter');
    const [pin, setPin] = useState('');
    const [confirmPin, setConfirmPin] = useState('');
    const [error, setError] = useState('');

    const handleEnterComplete = (p: string) => {
        if (!validatePin(p).ok) {
            setError(m['recovery.pin.trivial']());
            return;
        }
        setError('');
        setPin(p);
        setStep('confirm');
    };

    const handleConfirmComplete = async (p: string) => {
        if (p !== pin) {
            setError(m['recovery.pin.mismatch']());
            setConfirmPin('');
            return;
        }
        setError('');
        setConfirmPin(p);
        setStep('saving');

        try {
            await savePin(p);
            setStep('success');
        } catch (e) {
            if (isSameEscrowPinError(e)) {
                setError(m['recovery.pin.samePin']());
                setStep('enter');
                setPin('');
                setConfirmPin('');
                return;
            }
            const message = e instanceof Error ? e.message : '';
            setError(
                [
                    'PIN must contain 6–12 digits.',
                    'Choose a PIN without trivial or sequential patterns.',
                    'Automatic recovery is not available for this account.',
                ].includes(message)
                    ? message
                    : m['recovery.pin.saveFailed']()
            );
            setStep('confirm');
            setConfirmPin('');
        }
    };

    return (
        <Overlay>
            <div className="p-8 text-center space-y-v3-5">
                {step === 'enter' && (
                    <>
                        {afterRecovery && (
                            <div className="mx-auto w-14 h-14 rounded-full bg-emerald-50 flex items-center justify-center">
                                <AppIcon
                                    icon={checkmarkCircleOutline}
                                    className="text-emerald-600 text-3xl"
                                />
                            </div>
                        )}
                        <h2 className="text-xl font-semibold text-grayscale-900">
                            {afterRecovery
                                ? m['recovery.pin.afterRecovery.title']()
                                : afterHoldRecovery
                                  ? m['recovery.pin.afterHoldRecovery.title']()
                                  : pinResetRequired
                                    ? m['recovery.pin.pinResetRequired.title']()
                                    : pinLocked
                                      ? m['recovery.pin.pinLocked.title']()
                                      : newPinRequired
                                        ? m['recovery.pin.newPinRequired.title']()
                                        : m['recovery.pin.setPin']()}
                        </h2>
                        <p className="text-sm text-grayscale-600 leading-relaxed">
                            {afterRecovery
                                ? m['recovery.pin.afterRecovery.body']()
                                : afterHoldRecovery
                                  ? m['recovery.pin.afterHoldRecovery.body']()
                                  : pinResetRequired
                                    ? m['recovery.pin.pinResetRequired.body']()
                                    : pinLocked
                                      ? m['recovery.pin.pinLocked.body']()
                                      : newPinRequired
                                        ? m['recovery.pin.newPinRequired.body']()
                                        : m['recovery.pin.setPinDesc']()}
                        </p>
                        {afterRecovery && (
                            <p className="text-xs text-grayscale-500 leading-relaxed">
                                {m['recovery.pin.afterRecovery.hint']()}
                            </p>
                        )}
                        <div className="flex justify-center py-4">
                            <RecoveryPinInput
                                value={pin}
                                onChange={val => {
                                    setPin(val);
                                    setError('');
                                }}
                                onComplete={handleEnterComplete}
                                error={!!error}
                            />
                        </div>
                        {error && <p className="text-sm text-red-600">{error}</p>}
                        <button
                            onClick={onSkip}
                            className="text-sm text-grayscale-600 hover:text-grayscale-900 transition-colors"
                        >
                            {m['common.skipForNow']()}
                        </button>
                        {newPinRequired && (
                            <p className="text-xs text-grayscale-500 leading-relaxed">
                                {m['recovery.pin.newPinRequired.skipNote']()}
                            </p>
                        )}
                        {/* Every reason sets the PIN that guards escrow, so all of them say so. */}
                        <EscrowPinNotice />
                    </>
                )}

                {step === 'confirm' && (
                    <>
                        <h2 className="text-xl font-semibold text-grayscale-900">
                            {m['recovery.pin.confirmPin']()}
                        </h2>
                        <p className="text-sm text-grayscale-600 leading-relaxed">
                            {m['recovery.pin.confirmPinDesc']()}
                        </p>
                        <div className="flex justify-center py-4">
                            <RecoveryPinInput
                                value={confirmPin}
                                onChange={val => {
                                    setConfirmPin(val);
                                    setError('');
                                }}
                                onComplete={handleConfirmComplete}
                                error={!!error}
                            />
                        </div>
                        {error && <p className="text-sm text-red-600">{error}</p>}
                        <button
                            onClick={() => {
                                setStep('enter');
                                setPin('');
                                setConfirmPin('');
                                setError('');
                            }}
                            className="text-sm text-grayscale-600 hover:text-grayscale-900 transition-colors"
                        >
                            {m['common.back']()}
                        </button>
                    </>
                )}

                {step === 'saving' && (
                    <>
                        <div className="w-14 h-14 mx-auto rounded-full bg-emerald-50 flex items-center justify-center">
                            <div className="w-7 h-7 border-2 border-emerald-200 border-t-emerald-600 rounded-full animate-spin" />
                        </div>
                        <h2 className="text-xl font-semibold text-grayscale-900">
                            {m['recovery.pin.saving']()}
                        </h2>
                    </>
                )}

                {step === 'success' && (
                    <>
                        <div className="w-14 h-14 mx-auto rounded-full bg-emerald-50 flex items-center justify-center">
                            <svg
                                className="w-7 h-7 text-emerald-600"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M5 13l4 4L19 7"
                                />
                            </svg>
                        </div>
                        <h2 className="text-xl font-semibold text-grayscale-900">
                            {m['recovery.pin.success']()}
                        </h2>
                        <button
                            onClick={onComplete}
                            className="w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity"
                        >
                            {m['common.done']()}
                        </button>
                    </>
                )}
            </div>
        </Overlay>
    );
};
