import React, { useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ShieldCheck } from 'lucide-react';
import { isWebAuthnSupported } from '@learncard/sss-key-manager';

import * as m from '../../../paraglide/messages.js';
import type { RecoverySetupType } from '../../recovery/RecoverySetupModal';
import type { RecoverySetupOptions } from '../../../providers/AuthCoordinatorProvider';

type ProtectAccountStepProps = {
    /** Opens the shared recovery setup modal (`useAppAuth().openRecoverySetup`). */
    openRecoverySetup: (options: RecoverySetupOptions) => void;
    onComplete: () => void;
    /** Continue without a method; offered only after the user closed setup once. */
    onSkip: () => void;
};

/** A synced passkey where the browser supports it, otherwise a recovery phrase. */
const recommendedMethod = (): RecoverySetupType =>
    !Capacitor.isNativePlatform() && isWebAuthnSupported() ? 'passkey' : 'phrase';

/**
 * "Protect your account" at sign-up, shown instead of the PIN step when escrow is not
 * available for the account (see `shouldOfferProtectStep`). One action starts the
 * recommended method. Like the PIN step it fails open: once setup was closed without
 * finishing, "Skip for now" appears, and the dashboard recovery banner asks again later.
 */
export const ProtectAccountStep: React.FC<ProtectAccountStepProps> = ({
    openRecoverySetup,
    onComplete,
    onSkip,
}) => {
    const [method] = useState(recommendedMethod);
    const [canSkip, setCanSkip] = useState(false);
    const completed = useRef(false);

    const start = (): void => {
        openRecoverySetup({
            initialMethod: method,
            autoStart: true,
            onCompleted: () => {
                completed.current = true;
                onComplete();
            },
            onClosed: () => {
                if (!completed.current) setCanSkip(true);
            },
        });
    };

    return (
        <div className="relative z-10 max-w-[600px] mx-auto pt-[calc(var(--ion-safe-area-top,0px)+2.5rem)] px-4 w-full h-full flex flex-col justify-center-safe items-center animate-pop-in pb-[calc(var(--ion-safe-area-bottom,0px)+1.5rem)] font-poppins">
            <div
                className="w-full max-w-[360px] md:max-w-[440px] bg-white/90 backdrop-blur-md rounded-3xl shadow-2xl border border-white/50 p-8 md:px-12 md:py-10 flex flex-col items-center relative overflow-hidden"
                data-testid="protect-account-step"
            >
                <div className="w-16 h-16 mb-6 mx-auto bg-emerald-50 rounded-full flex items-center justify-center shadow-xs border border-emerald-100/50">
                    <ShieldCheck className="w-8 h-8 text-emerald-600" strokeWidth={1.5} />
                </div>
                <div className="text-center w-full mb-8">
                    <h1 className="text-3xl mb-3 font-semibold text-grayscale-900">
                        {m['onboarding.v2.protect.title']()}
                    </h1>
                    <p className="text-base text-grayscale-600 leading-relaxed">
                        {method === 'passkey'
                            ? m['onboarding.v2.protect.bodyPasskey']()
                            : m['onboarding.v2.protect.bodyPhrase']()}
                    </p>
                </div>
                <div className="w-full flex flex-col items-center gap-4">
                    <button
                        type="button"
                        onClick={start}
                        className="w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity"
                    >
                        {method === 'passkey'
                            ? m['onboarding.v2.protect.passkey']()
                            : m['onboarding.v2.protect.phrase']()}
                    </button>
                    {canSkip && (
                        <button
                            type="button"
                            onClick={onSkip}
                            className="text-sm text-grayscale-600 hover:text-grayscale-900 transition-colors font-medium"
                        >
                            {m['onboarding.v2.pin.skip']()}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};
