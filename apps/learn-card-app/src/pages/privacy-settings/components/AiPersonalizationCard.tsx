import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Lock } from 'lucide-react';

import * as m from '../../../paraglide/messages.js';
import type { DataSharingAiViewModel } from '../DataSharingCenter.types';
import GlassCard from './GlassCard';
import { AppToggle } from 'learn-card-base/ui/controls/AppToggle';

type AiConnectionStatus = 'idle' | 'connecting' | 'connected' | 'disconnecting' | 'disconnected';

type AiPersonalizationCardProps = DataSharingAiViewModel & { delay?: number };

const AiPersonalizationCard: React.FC<AiPersonalizationCardProps> = ({
    checked,
    disabled,
    showConsentWarning,
    lockedNote,
    onToggle,
    onRetryConsent,
    delay = 0,
}) => {
    const [aiToggleOverride, setAiToggleOverride] = useState<boolean | null>(null);
    const [retryingAiConsent, setRetryingAiConsent] = useState(false);
    const [isSyncingAiConsent, setIsSyncingAiConsent] = useState(false);
    const [aiConnectionStatus, setAiConnectionStatus] = useState<AiConnectionStatus>('idle');
    const [isAiConnectionVisible, setIsAiConnectionVisible] = useState(false);
    const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const clearTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const aiToggleChecked = disabled ? checked : (aiToggleOverride ?? checked);
    const showAiConnectionStatus = aiConnectionStatus !== 'idle';
    const shouldShowConsentWarning =
        showConsentWarning && !isSyncingAiConsent && !retryingAiConsent;

    useEffect(() => {
        if (aiToggleOverride === null) return;
        if (aiToggleOverride === checked) setAiToggleOverride(null);
    }, [checked, aiToggleOverride]);

    useEffect(() => {
        if (hideTimeoutRef.current) {
            clearTimeout(hideTimeoutRef.current);
            hideTimeoutRef.current = null;
        }
        if (clearTimeoutRef.current) {
            clearTimeout(clearTimeoutRef.current);
            clearTimeoutRef.current = null;
        }

        if (aiConnectionStatus !== 'connected' && aiConnectionStatus !== 'disconnected') return;

        hideTimeoutRef.current = setTimeout(() => {
            setIsAiConnectionVisible(false);
            clearTimeoutRef.current = setTimeout(() => {
                setAiConnectionStatus('idle');
                clearTimeoutRef.current = null;
            }, 300);
        }, 2000);

        return () => {
            if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
            if (clearTimeoutRef.current) clearTimeout(clearTimeoutRef.current);
        };
    }, [aiConnectionStatus]);

    const handleAiFeatureToggle = useCallback(
        (enabled: boolean) => {
            setAiToggleOverride(enabled);
            setAiConnectionStatus(enabled ? 'connecting' : 'disconnecting');
            setIsAiConnectionVisible(true);
            setIsSyncingAiConsent(true);

            void (async () => {
                try {
                    const synced = await onToggle(enabled);
                    if (synced) {
                        setAiConnectionStatus(enabled ? 'connected' : 'disconnected');
                        return;
                    }
                    setAiToggleOverride(null);
                    setAiConnectionStatus('idle');
                    setIsAiConnectionVisible(false);
                } finally {
                    setIsSyncingAiConsent(false);
                }
            })();
        },
        [onToggle]
    );

    const handleRetryAiConsent = useCallback(async () => {
        try {
            setRetryingAiConsent(true);
            setAiToggleOverride(true);
            setAiConnectionStatus('connecting');
            setIsAiConnectionVisible(true);

            const synced = await onRetryConsent();
            if (synced) {
                setAiConnectionStatus('connected');
            } else {
                setAiToggleOverride(null);
                setAiConnectionStatus('idle');
                setIsAiConnectionVisible(false);
            }
        } finally {
            setRetryingAiConsent(false);
        }
    }, [onRetryConsent]);

    return (
        <div
            className="animate-fade-in-up"
            style={delay ? { animationDelay: `${delay}ms`, animationFillMode: 'both' } : undefined}
        >
            <div className="px-1 mb-2">
                <h3 className="text-[15px] font-semibold text-grayscale-900">
                    {m['dataShareCenter.aiHeading']()}
                </h3>
                <p className="text-sm text-grayscale-600">{m['dataShareCenter.aiSubheading']()}</p>
            </div>

            <GlassCard className="overflow-hidden">
                <div className="flex items-center justify-between gap-4 px-5 py-4">
                    <div className="flex-1 min-w-0">
                        <p className="text-[15px] font-medium text-grayscale-900">
                            {m['settings.aiFeatures']()}
                        </p>
                        <p className="text-sm text-grayscale-600 mt-0.5 leading-relaxed">
                            {m['dataShareCenter.aiFeaturesDesc']()}
                        </p>
                        {lockedNote && (
                            <p className="flex items-center gap-1.5 text-xs text-sky-700 mt-2 leading-relaxed">
                                <Lock aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                                {lockedNote}
                            </p>
                        )}
                    </div>
                    <AppToggle
                        className="ds-toggle"
                        checked={aiToggleChecked}
                        disabled={disabled || isSyncingAiConsent || retryingAiConsent}
                        onCheckedChange={checked => !disabled && handleAiFeatureToggle(checked)}
                        aria-label={m['settings.aiFeatures']()}
                    />
                </div>

                {showAiConnectionStatus && (
                    <div
                        role="status"
                        aria-live="polite"
                        className={`px-5 pb-4 transition-opacity duration-300 ${
                            isAiConnectionVisible ? 'opacity-100' : 'opacity-0'
                        }`}
                    >
                        {aiConnectionStatus === 'connecting' ? (
                            <p className="text-xs text-grayscale-600 leading-relaxed">
                                {m['dataSharing.connecting']()}
                            </p>
                        ) : aiConnectionStatus === 'disconnecting' ? (
                            <p className="text-xs text-grayscale-600 leading-relaxed">
                                {m['dataSharing.disconnecting']()}
                            </p>
                        ) : (
                            <p className="flex items-center gap-1.5 text-xs text-emerald-600 leading-relaxed">
                                <Check aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                    {aiConnectionStatus === 'connected'
                                        ? m['dataSharing.connected']()
                                        : m['dataSharing.disconnected']()}
                                </span>
                            </p>
                        )}
                    </div>
                )}

                {shouldShowConsentWarning && (
                    <div className="px-5 pb-4">
                        <div
                            role="alert"
                            className="rounded-[16px] border border-red-100 bg-red-50 px-4 py-3"
                        >
                            <p className="text-sm text-red-700 leading-relaxed">
                                {m['dataShareCenter.aiRefreshNote']()}
                                <button
                                    type="button"
                                    onClick={handleRetryAiConsent}
                                    disabled={retryingAiConsent}
                                    className="ml-1 font-medium underline underline-offset-2 text-red-700 disabled:opacity-60"
                                >
                                    {retryingAiConsent
                                        ? m['dataSharing.retrying']()
                                        : m['dataSharing.tryAgain']()}
                                </button>
                                .
                            </p>
                        </div>
                    </div>
                )}
            </GlassCard>
        </div>
    );
};

export default AiPersonalizationCard;
