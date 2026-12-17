import React, { useEffect } from 'react';
import { useAnalytics } from '@analytics';
import { AnalyticsEvents } from '../../analytics/events';
import {
    emitTranscriptEvent,
    firstTimeThisSession,
    getTranscriptRequestRef,
    getUnconfirmedReason,
    type TranscriptInvalidSurface,
} from '../../hooks/transcriptTelemetry';

type TranscriptUnconfirmedShownProps = {
    requestId: string;
    surface: TranscriptInvalidSurface;
};

/**
 * Renders nothing; reports once per request and surface per session that the student was
 * shown "the school's record could not be confirmed". Render it inside that state's markup,
 * so it only reports what was actually shown.
 */
export const TranscriptUnconfirmedShown: React.FC<TranscriptUnconfirmedShownProps> = ({
    requestId,
    surface,
}) => {
    const { track } = useAnalytics();
    useEffect(() => {
        if (!firstTimeThisSession(`invalid-shown:${surface}:${requestId}`)) return;
        emitTranscriptEvent(track, AnalyticsEvents.TRANSCRIPT_INVALID_RECORD_SHOWN, {
            request_ref: getTranscriptRequestRef(requestId),
            surface,
            reason: getUnconfirmedReason(requestId),
        });
        // Report once per mount of this state; `track` identity is not a new showing.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [requestId, surface]);
    return null;
};
