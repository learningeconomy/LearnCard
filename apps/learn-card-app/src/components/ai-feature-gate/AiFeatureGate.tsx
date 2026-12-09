import React from 'react';
import { useHistory } from 'react-router-dom';

import { useAiFeatureGate, AiFeatureGateReason } from 'learn-card-base';

import { getAiFeatureGateMessage } from './aiFeatureGateMessage';

const AiFeatureDisabledCard: React.FC<{ reason: AiFeatureGateReason }> = ({ reason }) => {
    const message = getAiFeatureGateMessage(reason);
    const history = useHistory();

    return (
        <div className="flex flex-col items-center justify-center gap-4 p-8 text-center min-h-[300px]">
            <div className="text-4xl">🔒</div>
            <p className="text-grayscale-600 text-sm max-w-[280px]">{message}</p>
            <button
                onClick={() => history.push('/home')}
                className="text-sm text-grayscale-500 underline mt-2"
            >
                Back to Home
            </button>
        </div>
    );
};

export const AiFeatureGate: React.FC<{
    children: React.ReactNode;
    fallback?: React.ReactNode;
}> = ({ children, fallback }) => {
    const { isAiEnabled, isLoading, reason } = useAiFeatureGate();

    if (isLoading) return null;

    if (!isAiEnabled) {
        return fallback ? <>{fallback}</> : <AiFeatureDisabledCard reason={reason} />;
    }

    return <>{children}</>;
};

export default AiFeatureGate;
