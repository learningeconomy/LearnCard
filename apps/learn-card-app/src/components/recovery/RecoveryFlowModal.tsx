import React, { useState, useRef, useEffect } from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import {
    fingerPrint,
    documentTextOutline,
    alertCircleOutline,
    cloudUploadOutline,
    phonePortraitOutline,
    chevronBackOutline,
    mailOutline,
    checkmarkCircleOutline,
    shieldOutline,
    chevronDownOutline,
} from 'learn-card-base/icons/ionicons';
import { QRCodeSVG } from 'qrcode.react';

import { Capacitor } from '@capacitor/core';
import { isWebAuthnSupported } from '@learncard/sss-key-manager';
import { Overlay, QrLoginRequester, getSSSConfig } from 'learn-card-base';
import type { RecoveryReason } from 'learn-card-base';
import * as m from '../../paraglide/messages.js';
import { EscrowRecoveryPanel } from './EscrowRecoveryPanel';
import type { EscrowRecoveryPanelProps } from './EscrowRecoveryPanel';
import { EscrowPinSignIn, describePinSignInError } from './EscrowPinSignIn';

export type RecoveryFlowType = 'passkey' | 'phrase' | 'backup' | 'device' | 'email';

interface RecoveryFlowModalProps {
    /** `pinAvailable` puts PIN sign-in first on Screen 1; the panel itself only runs the hold. */
    escrowRecovery?: Omit<EscrowRecoveryPanelProps, 'available' | 'view' | 'onUsePin'>;
    availableMethods: { type: string; credentialId?: string; createdAt: string }[];
    recoveryReason?: RecoveryReason;
    maskedRecoveryEmail?: string | null;
    onRecoverWithPasskey: (credentialId: string) => Promise<void>;
    onRecoverWithPhrase: (phrase: string) => Promise<void>;
    onRecoverWithBackup: (fileContents: string, password: string) => Promise<void>;
    onRecoverWithDevice?: (deviceShare: string, shareVersion?: number) => Promise<void>;
    onRecoverWithEmail?: (emailShare: string) => Promise<void>;
    identityPhase?: 'enter_email' | 'verify_email' | 'choose_method' | 'new_login' | 'success';
    identityEmail?: string;
    /** Error surfaced by the coordinator (e.g. a consumed one-shot session). Shown alongside local errors. */
    identityError?: string;
    onSendIdentityCode?: (email: string) => Promise<void>;
    onVerifyIdentityCode?: (code: string) => Promise<void>;
    onContinueWithNewLogin?: () => void;
    onFinishIdentityRecovery?: () => void;
    /** The lost-login recovery was a PIN sign-in, which kept devices and recovery methods. */
    identityKeptAccount?: boolean;
    /**
     * The tenant signs people in with a school login (ClassLink): the lost-login screens
     * ask for the personal email saved to the account and say to ask the school when no
     * code comes.
     */
    schoolLoginRecovery?: boolean;
    /**
     * With `schoolLoginRecovery`: leave the lost-login recovery for the email sign-in, for
     * a user who added a personal email (it is their sign-in email; this recovery only
     * finds a separate recovery email).
     */
    onSignInWithEmail?: () => void;
    onCancel: () => void;
}

/** Matched by name: the class can come from another bundle copy of learn-card-base. */
const isRecoveryInProgress = (e: unknown): boolean =>
    e instanceof Error && e.name === 'RecoveryInProgressError';

const friendlyError = (e: unknown): string => {
    if (isRecoveryInProgress(e)) return m['recovery.inProgress']();
    if (e instanceof Error) {
        if (e.message.includes('decrypt')) return m['recovery.incorrectPassword']();
        if (e.message.includes('network') || e.message.includes('fetch'))
            return m['recovery.connectionIssue']();
        if (e.message.includes('phrase') || e.message.includes('mnemonic'))
            return m['recovery.phraseInvalid']();
        if (e.message.toLowerCase().includes('too many')) {
            return m['recovery.identity.tooManyAttempts']();
        }
        if (e.message.toLowerCase().includes('code')) {
            return m['recovery.identity.invalidCode']();
        }
        if (e.message.toLowerCase().includes('incorrect key')) {
            return m['recovery.identity.invalidRecoveryMethod']();
        }
    }

    return m['recovery.somethingWrong']();
};

const getRecoveryCopy = (): Record<RecoveryReason, { title: string; description: string }> => ({
    new_device: {
        title: m['recovery.verifyIdentity'](),
        description: m['recovery.newDeviceDesc'](),
    },
    stale_local_key: {
        title: m['recovery.verifyIdentity'](),
        description: m['recovery.securityUpdated'](),
    },
    missing_server_data: {
        title: m['recovery.restoreAccess'](),
        description: m['recovery.restoreAccessDesc'](),
    },
});

const getDefaultCopy = () => ({
    title: m['recovery.restoreAccess'](),
    description: m['recovery.restoreAccessShort'](),
});

export const RecoveryFlowModal: React.FC<RecoveryFlowModalProps> = ({
    escrowRecovery,
    availableMethods,
    recoveryReason,
    maskedRecoveryEmail,
    onRecoverWithPasskey,
    onRecoverWithPhrase,
    onRecoverWithBackup,
    onRecoverWithDevice,
    onRecoverWithEmail,
    identityPhase,
    identityEmail,
    identityError: coordinatorIdentityError,
    onSendIdentityCode,
    onVerifyIdentityCode,
    onContinueWithNewLogin,
    onFinishIdentityRecovery,
    identityKeptAccount = false,
    schoolLoginRecovery = false,
    onSignInWithEmail,
    onCancel,
}) => {
    const hasMethod = (type: string) => availableMethods.some(m => m.type === type);
    const webAuthnSupported = isWebAuthnSupported();

    const allMethods = [
        {
            id: 'email' as const,
            label: m['recovery.emailRecoveryLabel'](),
            desc: m['recovery.method.emailDesc'](),
            icon: mailOutline,
            available: hasMethod('email') && !!onRecoverWithEmail,
        },
        {
            id: 'phrase' as const,
            label: m['recovery.method.phrase'](),
            desc: m['recovery.phraseEnter25'](),
            icon: documentTextOutline,
            available: hasMethod('phrase'),
        },
        {
            id: 'backup' as const,
            label: m['recovery.method.backup'](),
            desc: m['recovery.method.backupDesc'](),
            icon: cloudUploadOutline,
            available: hasMethod('backup'),
        },
        {
            id: 'passkey' as const,
            label: m['recovery.method.passkey'](),
            desc: m['recovery.method.passkeyDesc'](),
            icon: fingerPrint,
            available: hasMethod('passkey') && webAuthnSupported,
        },
        {
            id: 'device' as const,
            label: m['recovery.signInFromDevice'](),
            desc: m['recovery.anotherDeviceDesc'](),
            icon: phonePortraitOutline,
            available: !!onRecoverWithDevice,
        },
    ];

    const methods = allMethods.filter(
        method =>
            !(identityPhase && method.id === 'device') &&
            !(Capacitor.isNativePlatform() && method.id === 'passkey')
    );

    const availableCount = methods.filter(m => m.available).length;
    const hasEscrow = hasMethod('escrow');
    const canShowScreen2 = !!escrowRecovery && hasEscrow;
    // Locked or unavailable PINs are not offered again in this flow; the message stays visible.
    const [pinBlockedMessage, setPinBlockedMessage] = useState<string | null>(null);
    // A PIN sign-in is in flight. It shares one single-use session and one pending
    // identity with every other method, so nothing else may start until it settles
    // (the coordinator enforces the same rule with RecoveryInProgressError).
    const [pinBusy, setPinBusy] = useState(false);
    // A PIN sign-in keeps the account as it is, so it leads Screen 1. Screen 2 is the
    // 7-day hold only, the one path that still resets the account.
    const pinHero = canShowScreen2 && escrowRecovery?.pinAvailable === true && !pinBlockedMessage;
    const initialScreen = !pinHero && availableCount === 0 && canShowScreen2 ? 2 : 1;

    const [chosenScreen, setScreen] = useState<1 | 2>(initialScreen);
    // Methods can load after mount: with nothing to pick, Screen 2 is the only useful view.
    const screen = initialScreen === 2 ? 2 : chosenScreen;
    const [showMore, setShowMore] = useState(false);

    const screen2HeadingRef = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        if (screen === 2 && screen2HeadingRef.current) {
            screen2HeadingRef.current.focus();
        }
    }, [screen]);

    const [activeMethod, setActiveMethod] = useState<RecoveryFlowType | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [phrase, setPhrase] = useState('');
    const [backupFile, setBackupFile] = useState<string | null>(null);
    const [backupPassword, setBackupPassword] = useState('');
    const [emailShare, setEmailShare] = useState('');
    const [recoveryEmail, setRecoveryEmail] = useState(identityEmail ?? '');
    const [verificationCode, setVerificationCode] = useState('');

    const handlePinSignIn = async (pin: string): Promise<void> => {
        if (!escrowRecovery) return;
        try {
            await escrowRecovery.onRecover({ method: 'escrow-pin', pin });
        } catch (cause) {
            // After the recovery-email code, a failed try sends the flow back to the email
            // step (each try needs a new code), so explain it there.
            // A rejected second submission changed nothing, so no new code is needed.
            if (identityPhase && !isRecoveryInProgress(cause)) {
                const failure = describePinSignInError(cause);
                setError(
                    failure.blocked
                        ? failure.message
                        : `${failure.message} ${m['recovery.pinSignIn.newCodeNeeded']()}`
                );
                if (failure.blocked) setPinBlockedMessage(failure.message);
            }
            throw cause;
        }
    };

    const pinBlockedAlert = pinBlockedMessage && (
        <div
            role="alert"
            className="mb-5 p-3 bg-red-50 border border-red-100 rounded-2xl flex items-start gap-2.5"
        >
            <AppIcon icon={alertCircleOutline} className="text-red-400 text-lg mt-0.5 shrink-0" />
            <span className="text-sm text-red-700 leading-relaxed">{pinBlockedMessage}</span>
        </div>
    );

    const handleBack = (): void => {
        setActiveMethod(null);
        setError(null);
    };

    const handlePasskeyRecovery = async () => {
        const passkeyMethod = availableMethods.find(m => m.type === 'passkey');

        if (!passkeyMethod?.credentialId) {
            setError(m['recovery.noPasskey']());
            return;
        }

        setLoading(true);
        setError(null);

        try {
            await onRecoverWithPasskey(passkeyMethod.credentialId);
        } catch (e) {
            setError(friendlyError(e));
            setLoading(false);
        }
    };

    const handlePhraseRecovery = async () => {
        const words = phrase.trim().split(/\s+/);

        if (words.length < 25) {
            setError(m['recovery.phraseTooShort']());
            return;
        }

        setLoading(true);
        setError(null);

        try {
            await onRecoverWithPhrase(phrase.trim());
        } catch (e) {
            setError(friendlyError(e));
            setLoading(false);
        }
    };

    const handleBackupRecovery = async () => {
        if (!backupFile) {
            setError(m['recovery.selectBackupFile']());
            return;
        }

        if (!backupPassword) {
            setError(m['recovery.enterBackupPassword']());
            return;
        }

        setLoading(true);
        setError(null);

        try {
            await onRecoverWithBackup(backupFile, backupPassword);
        } catch (e) {
            setError(friendlyError(e));
            setLoading(false);
        }
    };

    const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];

        if (file) {
            const reader = new FileReader();

            reader.onload = e => {
                setBackupFile(e.target?.result as string);
            };

            reader.readAsText(file);
        }
    };

    const handleEmailRecovery = async () => {
        if (!emailShare.trim()) {
            setError(m['recovery.pasteRecoveryKey']());
            return;
        }

        setLoading(true);
        setError(null);

        try {
            await onRecoverWithEmail!(emailShare.trim());
        } catch (e) {
            setError(friendlyError(e));
            setLoading(false);
        }
    };

    const phraseWordCount = phrase.trim() ? phrase.trim().split(/\s+/).length : 0;

    const identityErrorMessage = error ?? coordinatorIdentityError ?? null;
    const identityError = identityErrorMessage && (
        <div className="mb-5 p-3 bg-red-50 border border-red-100 rounded-2xl flex items-start gap-2.5">
            <AppIcon icon={alertCircleOutline} className="text-red-400 text-lg mt-0.5 shrink-0" />
            <span className="text-sm text-red-700 leading-relaxed">{identityErrorMessage}</span>
        </div>
    );

    if (identityPhase === 'enter_email') {
        const content = (
            <div className="p-6 max-w-md mx-auto font-poppins">
                <div className="text-center mb-6">
                    <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center">
                        <AppIcon icon={mailOutline} className="text-2xl" />
                    </div>
                    <h2 className="text-xl font-semibold text-grayscale-900 mb-1">
                        {m['recovery.identity.title']()}
                    </h2>
                    <p className="text-sm text-grayscale-600 leading-relaxed">
                        {schoolLoginRecovery
                            ? m['recovery.identity.emailDescriptionSchool']()
                            : m['recovery.identity.emailDescription']()}
                    </p>
                </div>

                {identityError}

                <label className="block text-xs font-medium text-grayscale-700 mb-1.5">
                    {m['recovery.identity.recoveryEmailLabel']()}
                </label>
                <input
                    type="email"
                    value={recoveryEmail}
                    onChange={event => setRecoveryEmail(event.target.value)}
                    placeholder={m['recovery.identity.recoveryEmailPlaceholder']()}
                    autoComplete="email"
                    // Addresses read left to right in every language.
                    dir="ltr"
                    className="w-full py-3 px-4 border border-grayscale-300 rounded-xl text-sm text-grayscale-900 placeholder:text-grayscale-400 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:border-transparent bg-white"
                />

                <button
                    onClick={async () => {
                        if (!recoveryEmail.trim() || !onSendIdentityCode) return;
                        setLoading(true);
                        setError(null);
                        try {
                            await onSendIdentityCode(recoveryEmail.trim());
                        } catch (e) {
                            setError(friendlyError(e));
                        } finally {
                            setLoading(false);
                        }
                    }}
                    disabled={loading || !recoveryEmail.trim()}
                    className="w-full mt-5 py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                >
                    {loading ? (
                        <span className="flex items-center justify-center gap-2">
                            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            {m['recovery.identity.sendingCode']()}
                        </span>
                    ) : (
                        m['recovery.identity.sendCode']()
                    )}
                </button>
                <button
                    onClick={onCancel}
                    className="w-full mt-3 py-3 px-4 rounded-[20px] border border-grayscale-300 text-grayscale-700 font-medium text-sm hover:bg-grayscale-10 transition-colors"
                >
                    {m['common.cancel']()}
                </button>
                {schoolLoginRecovery && onSignInWithEmail && (
                    <div className="mt-5 pt-4 border-t border-grayscale-200 text-center">
                        <p className="text-sm text-grayscale-600 leading-relaxed">
                            {m['recovery.identity.signInInsteadSchool']()}
                        </p>
                        <button
                            type="button"
                            data-testid="recovery-identity-sign-in-with-email"
                            onClick={onSignInWithEmail}
                            disabled={loading}
                            className="mt-2 inline-flex items-center min-h-[44px] px-1 text-sm font-medium text-grayscale-800 underline underline-offset-2 hover:text-grayscale-900 disabled:opacity-40"
                        >
                            {m['login.email.button']()}
                        </button>
                    </div>
                )}
            </div>
        );
        return <Overlay onDismiss={loading ? undefined : onCancel}>{content}</Overlay>;
    }

    if (identityPhase === 'verify_email') {
        const content = (
            <div className="p-6 max-w-md mx-auto font-poppins">
                <h2 className="text-xl font-semibold text-grayscale-900 mb-1">
                    {m['recovery.identity.checkEmail']()}
                </h2>
                <p className="text-sm text-grayscale-600 leading-relaxed mb-2">
                    {m['recovery.identity.codeDescription']()}
                </p>
                {/* lca-api deliberately answers the same whether or not it sent a code. */}
                <p
                    data-testid="recovery-identity-no-code-hint"
                    className="text-xs text-grayscale-500 leading-relaxed mb-5"
                >
                    {schoolLoginRecovery
                        ? m['recovery.identity.noCodeHintSchool']()
                        : m['recovery.identity.noCodeHint']()}
                </p>
                {identityError}
                <label className="block text-xs font-medium text-grayscale-700 mb-1.5">
                    {m['recovery.identity.codeLabel']()}
                </label>
                <input
                    type="text"
                    inputMode="numeric"
                    value={verificationCode}
                    onChange={event =>
                        setVerificationCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    placeholder="000000"
                    autoComplete="one-time-code"
                    dir="ltr"
                    className="w-full py-3 px-4 border border-grayscale-300 rounded-xl text-center tracking-[0.3em] text-grayscale-900 placeholder:text-grayscale-400 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:border-transparent bg-white"
                />
                <button
                    onClick={async () => {
                        if (verificationCode.length !== 6 || !onVerifyIdentityCode) return;
                        setLoading(true);
                        setError(null);
                        try {
                            await onVerifyIdentityCode(verificationCode);
                        } catch (e) {
                            setError(friendlyError(e));
                        } finally {
                            setLoading(false);
                        }
                    }}
                    disabled={loading || verificationCode.length !== 6}
                    className="w-full mt-5 py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                >
                    {loading ? (
                        <span className="flex items-center justify-center gap-2">
                            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            {m['common.verifying']()}
                        </span>
                    ) : (
                        m['recovery.identity.verifyCode']()
                    )}
                </button>
                <button
                    onClick={onCancel}
                    className="w-full mt-3 py-3 px-4 rounded-[20px] border border-grayscale-300 text-grayscale-700 font-medium text-sm hover:bg-grayscale-10 transition-colors"
                >
                    {m['common.cancel']()}
                </button>
            </div>
        );
        return <Overlay onDismiss={loading ? undefined : onCancel}>{content}</Overlay>;
    }

    if (identityPhase === 'new_login') {
        const content = (
            <div className="p-8 max-w-md mx-auto text-center font-poppins">
                <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center">
                    <AppIcon icon={checkmarkCircleOutline} className="text-2xl" />
                </div>
                <h2 className="text-xl font-semibold text-grayscale-900 mb-1">
                    {m['recovery.identity.keyVerified']()}
                </h2>
                <p className="text-sm text-grayscale-600 leading-relaxed mb-6">
                    {m['recovery.identity.newLoginDescription']()}
                </p>
                <button
                    onClick={onContinueWithNewLogin}
                    className="w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity"
                >
                    {m['recovery.identity.continueToLogin']()}
                </button>
            </div>
        );
        return <Overlay onDismiss={onCancel}>{content}</Overlay>;
    }

    if (identityPhase === 'success') {
        const content = (
            <div className="p-8 max-w-md mx-auto text-center font-poppins">
                <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <AppIcon icon={checkmarkCircleOutline} className="text-3xl" />
                </div>
                <h2 className="text-xl font-semibold text-grayscale-900 mb-1">
                    {m['recovery.identity.successTitle']()}
                </h2>
                <p className="text-sm text-grayscale-600 leading-relaxed mb-6">
                    {identityKeptAccount
                        ? m['recovery.identity.successDescriptionKept']()
                        : m['recovery.identity.successDescription']()}
                </p>
                <button
                    onClick={onFinishIdentityRecovery}
                    className="w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity"
                >
                    {m['common.done']()}
                </button>
            </div>
        );
        return <Overlay onDismiss={onFinishIdentityRecovery}>{content}</Overlay>;
    }

    // ── Method picker ────────────────────────────────────────────

    if (!activeMethod) {
        const getTitle = () => {
            if (pinHero) return m['recovery.pinHero.title']();
            if (recoveryReason === 'new_device') return m['recovery.signInOnThisDevice']();
            // Both mean this device's key no longer works; users just need to sign in again.
            if (recoveryReason === 'stale_local_key' || recoveryReason === 'missing_server_data')
                return m['recovery.signInAgainOnThisDevice']();
            if (identityPhase === 'choose_method') return m['recovery.identity.chooseMethod']();
            return getDefaultCopy().title;
        };

        const getDesc = () => {
            if (pinHero) return m['recovery.pinHero.description']();
            if (recoveryReason === 'new_device') return m['recovery.signInOnThisDeviceDesc']();
            if (recoveryReason === 'stale_local_key' || recoveryReason === 'missing_server_data')
                return m['recovery.signInAgainOnThisDeviceDesc']();
            if (identityPhase === 'choose_method')
                return m['recovery.identity.chooseMethodDescription']();
            return getDefaultCopy().description;
        };

        const availableMethodsList = methods.filter(m => m.available);
        const unavailableMethodsList = methods.filter(m => !m.available);

        let heroMethod: (typeof methods)[0] | null = null;
        let remainingMethods = availableMethodsList;

        if (pinHero) {
            // The PIN is the hero; every other method is secondary.
            const secondaryOrder = ['device', 'passkey', 'phrase', 'backup', 'email'];
            remainingMethods = [...availableMethodsList].sort(
                (a, b) => secondaryOrder.indexOf(a.id) - secondaryOrder.indexOf(b.id)
            );
        } else if (availableMethodsList.length > 0) {
            const passkeyMethod = availableMethodsList.find(m => m.id === 'passkey');
            const deviceMethod = availableMethodsList.find(m => m.id === 'device');

            if (passkeyMethod) {
                heroMethod = passkeyMethod;
            } else if (deviceMethod) {
                heroMethod = deviceMethod;
            } else {
                heroMethod = availableMethodsList[0];
            }

            const secondaryOrder = ['device', 'passkey', 'phrase', 'backup', 'email'];
            remainingMethods = availableMethodsList
                .filter(method => method.id !== heroMethod?.id)
                .sort((a, b) => secondaryOrder.indexOf(a.id) - secondaryOrder.indexOf(b.id));
        }

        const getHeroCopy = (id: string) => {
            if (id === 'device')
                return {
                    label: m['recovery.hero.device'](),
                    desc: m['recovery.hero.deviceDesc'](),
                };
            if (id === 'passkey')
                return {
                    label: m['recovery.hero.passkey'](),
                    desc: m['recovery.hero.passkeyDesc'](),
                };
            const method = methods.find(m => m.id === id);
            return { label: method?.label || '', desc: method?.desc || '' };
        };

        const renderMethodButton = (method: (typeof methods)[0], isHero: boolean) => {
            // Under the PIN hero the user has already signed in, so another device
            // confirms it's them rather than signing them in.
            const pinHeroDevice = pinHero && method.id === 'device';
            const copy = isHero
                ? getHeroCopy(method.id)
                : {
                      label: pinHeroDevice ? m['recovery.pinHero.device']() : method.label,
                      desc: !method.available
                          ? m['recovery.notSetUp']()
                          : pinHeroDevice
                            ? m['recovery.pinHero.deviceDesc']()
                            : method.desc,
                  };

            return (
                <button
                    key={method.id}
                    onClick={() => method.available && !pinBusy && setActiveMethod(method.id)}
                    disabled={!method.available || pinBusy}
                    className={`w-full p-4 rounded-2xl flex items-center gap-4 transition-all disabled:cursor-not-allowed ${
                        method.available && pinBusy ? 'opacity-40 ' : ''
                    }${
                        method.available
                            ? isHero
                                ? 'bg-emerald-50 hover:bg-emerald-100 text-grayscale-900 border border-emerald-100'
                                : 'bg-grayscale-10 hover:bg-grayscale-100 text-grayscale-900'
                            : 'bg-grayscale-10 text-grayscale-400 cursor-not-allowed opacity-60'
                    }`}
                >
                    <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                            method.available
                                ? isHero
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-emerald-50 text-emerald-700'
                                : 'bg-grayscale-200 text-grayscale-400'
                        }`}
                    >
                        <AppIcon icon={method.icon} className="text-lg" />
                    </div>

                    <div className="flex-1 text-left">
                        <p className="font-medium text-sm">{copy.label}</p>
                        <p className="text-xs text-grayscale-500 mt-0.5">{copy.desc}</p>
                    </div>
                </button>
            );
        };

        const content = (
            <div className="p-6 max-w-md mx-auto">
                {screen === 1 ? (
                    <div className="animate-fade-in-up motion-reduce:animate-none">
                        <div className="text-center mb-6">
                            <h2 className="text-xl font-semibold text-grayscale-900 mb-1">
                                {getTitle()}
                            </h2>
                            <p className="text-sm text-grayscale-600 leading-relaxed">
                                {getDesc()}
                            </p>
                        </div>

                        {pinBlockedAlert}

                        {escrowRecovery && (
                            // Hold actions wait too while a PIN sign-in is in flight.
                            <fieldset disabled={pinBusy} className="m-0 min-w-0 border-0 p-0">
                                <EscrowRecoveryPanel
                                    key={escrowRecovery.scope}
                                    {...escrowRecovery}
                                    view="status"
                                    pinAvailable={false}
                                    available={hasEscrow}
                                />
                            </fieldset>
                        )}

                        {pinHero && (
                            <EscrowPinSignIn
                                onRecover={handlePinSignIn}
                                onBlocked={setPinBlockedMessage}
                                onBusyChange={setPinBusy}
                            />
                        )}

                        {pinHero && availableMethodsList.length > 0 && (
                            <p className="mt-6 mb-2 text-xs font-medium uppercase tracking-wide text-grayscale-500">
                                {m['recovery.pinHero.otherWays']()}
                            </p>
                        )}

                        <div className="space-y-v3-2">
                            {heroMethod && renderMethodButton(heroMethod, true)}
                            {remainingMethods.map(m => renderMethodButton(m, false))}

                            {unavailableMethodsList.length > 0 && (
                                <>
                                    <button
                                        onClick={() => setShowMore(!showMore)}
                                        aria-expanded={showMore}
                                        aria-controls="unavailable-methods"
                                        className="flex items-center gap-1.5 px-1 py-2 min-h-[44px] text-xs font-medium text-grayscale-500 hover:text-grayscale-800 transition-colors rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                                    >
                                        <AppIcon
                                            icon={chevronDownOutline}
                                            aria-hidden="true"
                                            className={`text-sm transition-transform motion-reduce:transition-none ${
                                                showMore ? 'rotate-180' : ''
                                            }`}
                                        />
                                        {pinHero
                                            ? showMore
                                                ? m['recovery.pinHero.showLess']()
                                                : m['recovery.pinHero.showMore']({
                                                      count: String(unavailableMethodsList.length),
                                                  })
                                            : showMore
                                              ? m['recovery.hideNotSetUp']()
                                              : m['recovery.showNotSetUp']({
                                                    count: String(unavailableMethodsList.length),
                                                })}
                                    </button>

                                    {showMore && (
                                        <div
                                            id="unavailable-methods"
                                            className="space-y-v3-2 animate-fade-in-up"
                                        >
                                            {unavailableMethodsList.map(m =>
                                                renderMethodButton(m, false)
                                            )}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        {canShowScreen2 && pinHero && (
                            // One quiet way to the 7-day path: the PIN screen is a
                            // "confirm it's you" step, not a list of fallbacks.
                            <div className="mt-6 text-center">
                                <button
                                    onClick={() => setScreen(2)}
                                    disabled={pinBusy}
                                    className="py-2 px-2 min-h-[44px] text-sm text-grayscale-600 underline-offset-2 hover:underline hover:text-grayscale-900 transition-colors rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    {m['recovery.pinHero.trouble']()}
                                </button>
                            </div>
                        )}

                        {canShowScreen2 && !pinHero && (
                            <div className="mt-6 pt-5 border-t border-grayscale-200 text-center">
                                <p className="text-xs text-grayscale-500 mb-3">
                                    {availableCount === 1 && availableMethodsList[0].id === 'device'
                                        ? m['recovery.cantUseAnotherDevice']()
                                        : m['recovery.cantUseAny']()}
                                </p>
                                <button
                                    onClick={() => setScreen(2)}
                                    disabled={pinBusy}
                                    className="w-full py-3 px-4 rounded-[20px] border border-grayscale-300 text-grayscale-700 font-medium text-sm hover:bg-grayscale-10 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    {m['recovery.getBackIntoAccount']()}
                                </button>
                            </div>
                        )}

                        <button
                            onClick={onCancel}
                            disabled={pinBusy}
                            className="w-full mt-2 py-3 min-h-[44px] text-sm text-grayscale-600 hover:text-grayscale-900 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                            {m['common.cancel']()}
                        </button>
                    </div>
                ) : (
                    <div className="animate-fade-in-up motion-reduce:animate-none">
                        {initialScreen === 1 && (
                            <button
                                onClick={() => setScreen(1)}
                                className="flex items-center gap-1 text-sm text-grayscale-600 hover:text-grayscale-900 transition-colors mb-5"
                            >
                                <AppIcon icon={chevronBackOutline} className="text-xs" />
                                {m['common.back']()}
                            </button>
                        )}

                        <div className="text-center mb-6">
                            <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                                <AppIcon icon={shieldOutline} className="text-2xl" />
                            </div>
                            <h2
                                ref={screen2HeadingRef}
                                tabIndex={-1}
                                className="text-xl font-semibold text-grayscale-900 mb-1 focus:outline-hidden"
                            >
                                {m['recovery.getBackIntoAccount']()}
                            </h2>
                            <p className="text-sm text-grayscale-600 leading-relaxed">
                                {m['recovery.getBackIntoAccountDesc']()}
                            </p>
                        </div>

                        {pinBlockedAlert}

                        {/* Only the 7-day hold resets the account; a PIN sign-in never does. */}
                        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl mb-6">
                            <p className="text-sm font-medium text-amber-900 mb-2">
                                {m['recovery.thisWill']()}
                            </p>
                            <ul className="text-sm text-amber-800 space-y-v3-1.5 list-disc pl-4">
                                <li>{m['recovery.consequence.signOut']()}</li>
                                <li>{m['recovery.consequence.turnOff']()}</li>
                            </ul>
                        </div>

                        {escrowRecovery && (
                            <EscrowRecoveryPanel
                                key={escrowRecovery.scope}
                                {...escrowRecovery}
                                view="start"
                                pinAvailable={false}
                                onUsePin={pinHero ? () => setScreen(1) : undefined}
                                available={hasEscrow}
                            />
                        )}

                        <button
                            onClick={onCancel}
                            className="w-full mt-6 py-3 px-4 rounded-[20px] border border-grayscale-300 text-grayscale-700 font-medium text-sm hover:bg-grayscale-10 transition-colors"
                        >
                            {m['common.cancel']()}
                        </button>
                    </div>
                )}
            </div>
        );

        return <Overlay onDismiss={pinBusy ? undefined : onCancel}>{content}</Overlay>;
    }

    // ── Active method detail ─────────────────────────────────────

    const content = (
        <div className="p-6 max-w-md mx-auto">
            <button
                onClick={handleBack}
                disabled={loading}
                className="flex items-center gap-1 text-sm text-grayscale-600 hover:text-grayscale-900 transition-colors mb-5 disabled:opacity-40 disabled:cursor-not-allowed"
            >
                <AppIcon icon={chevronBackOutline} className="text-xs" />
                {m['common.back']()}
            </button>

            {error && (
                <div className="mb-5 p-3 bg-red-50 border border-red-100 rounded-2xl flex items-start gap-2.5">
                    <AppIcon
                        icon={alertCircleOutline}
                        className="text-red-400 text-lg mt-0.5 shrink-0"
                    />

                    <span className="text-sm text-red-700 leading-relaxed">{error}</span>
                </div>
            )}

            {activeMethod === 'passkey' && (
                <div className="space-y-v3-5">
                    <div>
                        <h3 className="text-lg font-semibold text-grayscale-900 mb-1">
                            {m['recovery.method.passkey']()}
                        </h3>

                        <p className="text-sm text-grayscale-600 leading-relaxed">
                            {m['recovery.passkeyRecoverDesc']()}
                        </p>
                    </div>

                    <div className="p-6 bg-emerald-50 rounded-2xl text-center">
                        <AppIcon icon={fingerPrint} className="text-5xl text-emerald-600 mb-3" />

                        <p className="text-sm text-emerald-800">
                            {m['recovery.passkeyVerifyDesc']()}
                        </p>
                    </div>

                    <button
                        onClick={handlePasskeyRecovery}
                        disabled={loading}
                        className="w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        {loading ? (
                            <span className="flex items-center justify-center gap-2">
                                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                {m['common.verifying']()}
                            </span>
                        ) : (
                            m['recovery.verifyPasskey']()
                        )}
                    </button>
                </div>
            )}

            {activeMethod === 'phrase' && (
                <div className="space-y-v3-5">
                    <div>
                        <h3 className="text-lg font-semibold text-grayscale-900 mb-1">
                            {m['recovery.method.phrase']()}
                        </h3>

                        <p className="text-sm text-grayscale-600 leading-relaxed">
                            {m['recovery.phraseEnterDesc']()}
                        </p>
                    </div>

                    <div>
                        <div className="flex items-center justify-between mb-1.5">
                            <label className="block text-xs font-medium text-grayscale-700">
                                {m['recovery.yourPhrase']()}
                            </label>

                            <span
                                className={`text-xs font-medium ${
                                    phraseWordCount >= 25
                                        ? 'text-emerald-600'
                                        : 'text-grayscale-400'
                                }`}
                            >
                                {m['recovery.wordsCount']({ count: String(phraseWordCount) })}
                            </span>
                        </div>

                        <textarea
                            value={phrase}
                            onChange={e => setPhrase(e.target.value)}
                            placeholder={m['recovery.placeholder.words']()}
                            rows={4}
                            className="w-full py-3 px-4 border border-grayscale-300 rounded-xl text-sm text-grayscale-900 placeholder:text-grayscale-400 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:border-transparent bg-white font-mono resize-none"
                        />
                    </div>

                    <button
                        onClick={handlePhraseRecovery}
                        disabled={loading || phraseWordCount < 25}
                        className="w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        {loading ? (
                            <span className="flex items-center justify-center gap-2">
                                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                {m['recovery.recovering']()}
                            </span>
                        ) : (
                            m['recovery.recoverAccount']()
                        )}
                    </button>
                </div>
            )}

            {activeMethod === 'device' && onRecoverWithDevice && (
                <div className="space-y-v3-5">
                    <div>
                        <h3 className="text-lg font-semibold text-grayscale-900 mb-1">
                            {m['recovery.signInFromDevice']()}
                        </h3>

                        <p className="text-sm text-grayscale-600 leading-relaxed">
                            {m['recovery.scanQrDescription']()}
                        </p>
                    </div>

                    <QrLoginRequester
                        serverUrl={getSSSConfig().serverUrl}
                        hideHeader
                        onApproved={async (deviceShare, _approverDid, _hint, version) => {
                            setLoading(true);
                            setError(null);

                            try {
                                await onRecoverWithDevice(deviceShare, version);
                            } catch (e) {
                                setError(friendlyError(e));
                                setLoading(false);
                            }
                        }}
                        onCancel={() => {
                            setActiveMethod(null);
                            setError(null);
                        }}
                        renderQrCode={data => <QRCodeSVG value={data} size={192} level="M" />}
                    />
                </div>
            )}

            {activeMethod === 'email' && onRecoverWithEmail && (
                <div className="space-y-v3-5">
                    <div>
                        <h3 className="text-lg font-semibold text-grayscale-900 mb-1">
                            {m['recovery.method.setEmail']()}
                        </h3>

                        <p className="text-sm text-grayscale-600 leading-relaxed">
                            {maskedRecoveryEmail ? (
                                <>{m['recovery.recoveryEmailSent']()}</>
                            ) : (
                                m['recovery.recoveryEmailSent']()
                            )}
                        </p>
                    </div>

                    <div className="p-4 bg-grayscale-100/60 rounded-2xl space-y-v3-3">
                        <p className="text-xs font-medium text-grayscale-700">
                            {m['recovery.howToFindKey']()}
                        </p>

                        <ol className="text-sm text-grayscale-600 leading-relaxed space-y-v3-2 list-none">
                            <li className="flex items-start gap-2.5">
                                <span className="shrink-0 w-5 h-5 rounded-full bg-grayscale-900 text-white text-xs font-medium flex items-center justify-center mt-0.5">
                                    1
                                </span>
                                <span>{m['recovery.step.searchInbox']()}</span>
                            </li>

                            <li className="flex items-start gap-2.5">
                                <span className="shrink-0 w-5 h-5 rounded-full bg-grayscale-900 text-white text-xs font-medium flex items-center justify-center mt-0.5">
                                    2
                                </span>
                                <span>{m['recovery.step.findKey']()}</span>
                            </li>

                            <li className="flex items-start gap-2.5">
                                <span className="shrink-0 w-5 h-5 rounded-full bg-grayscale-900 text-white text-xs font-medium flex items-center justify-center mt-0.5">
                                    3
                                </span>
                                <span>{m['recovery.step.copyKey']()}</span>
                            </li>
                        </ol>
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-grayscale-700 mb-1.5">
                            {m['recovery.recoveryKeyLabel']()}
                        </label>

                        <textarea
                            value={emailShare}
                            onChange={e => setEmailShare(e.target.value)}
                            placeholder={m['recovery.placeholder.recoveryKey']()}
                            rows={3}
                            className="w-full py-3 px-4 border border-grayscale-300 rounded-xl text-sm text-grayscale-900 placeholder:text-grayscale-400 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:border-transparent bg-white font-mono resize-none"
                        />

                        <p className="mt-1.5 text-xs text-grayscale-400">
                            {m['recovery.recoveryKeyHint']()}
                        </p>
                    </div>

                    <button
                        onClick={handleEmailRecovery}
                        disabled={loading || !emailShare.trim()}
                        className="w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        {loading ? (
                            <span className="flex items-center justify-center gap-2">
                                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                {m['recovery.recovering']()}
                            </span>
                        ) : (
                            m['recovery.recoverAccount']()
                        )}
                    </button>
                </div>
            )}

            {activeMethod === 'backup' && (
                <div className="space-y-v3-5">
                    <div>
                        <h3 className="text-lg font-semibold text-grayscale-900 mb-1">
                            {m['recovery.method.backup']()}
                        </h3>

                        <p className="text-sm text-grayscale-600 leading-relaxed">
                            {m['recovery.backupUploadDesc']()}
                        </p>
                    </div>

                    <div
                        className={`border-2 border-dashed rounded-2xl p-6 text-center transition-colors ${
                            backupFile
                                ? 'border-emerald-300 bg-emerald-50'
                                : 'border-grayscale-300 hover:border-grayscale-400'
                        }`}
                    >
                        <input
                            type="file"
                            accept=".json"
                            onChange={handleFileSelect}
                            className="hidden"
                            id="backup-file-input"
                        />

                        <label htmlFor="backup-file-input" className="cursor-pointer block">
                            <AppIcon
                                icon={cloudUploadOutline}
                                className={`text-4xl mb-2 ${
                                    backupFile ? 'text-emerald-600' : 'text-grayscale-400'
                                }`}
                            />

                            <p
                                className={`text-sm ${
                                    backupFile
                                        ? 'text-emerald-700 font-medium'
                                        : 'text-grayscale-600'
                                }`}
                            >
                                {backupFile
                                    ? m['recovery.action.fileSelected']()
                                    : m['recovery.action.tapToChoose']()}
                            </p>
                        </label>
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-grayscale-700 mb-1.5">
                            {m['recovery.backupPassword']()}
                        </label>

                        <input
                            type="password"
                            value={backupPassword}
                            onChange={e => setBackupPassword(e.target.value)}
                            placeholder={m['recovery.enterPassword']()}
                            className="w-full py-3 px-4 border border-grayscale-300 rounded-xl text-sm text-grayscale-900 placeholder:text-grayscale-400 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:border-transparent bg-white"
                        />
                    </div>

                    <button
                        onClick={handleBackupRecovery}
                        disabled={loading || !backupFile || !backupPassword}
                        className="w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        {loading ? (
                            <span className="flex items-center justify-center gap-2">
                                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                {m['recovery.recovering']()}
                            </span>
                        ) : (
                            m['recovery.recoverAccount']()
                        )}
                    </button>
                </div>
            )}
        </div>
    );

    return <Overlay onDismiss={loading ? undefined : handleBack}>{content}</Overlay>;
};

export default RecoveryFlowModal;
