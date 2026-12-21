import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const track = vi.hoisted(() => vi.fn());
vi.mock('@analytics', () => ({ useAnalytics: () => ({ track }) }));

import { TranscriptUnconfirmedShown } from './TranscriptUnconfirmedShown';
import {
    recordUnconfirmedReason,
    resetTranscriptTelemetryState,
} from '../../hooks/transcriptTelemetry';
import { expectPayloadMatchesSchema } from '../../hooks/transcriptTelemetry.testUtils';

describe('TranscriptUnconfirmedShown', () => {
    beforeEach(() => {
        track.mockReset();
        resetTranscriptTelemetryState();
    });

    it('reports the shown state once per request and surface, with the reason code', () => {
        recordUnconfirmedReason('req-1', 'subject_mismatch');
        const { rerender, unmount } = render(
            <TranscriptUnconfirmedShown requestId="req-1" surface="opt_in_card" />
        );
        rerender(<TranscriptUnconfirmedShown requestId="req-1" surface="opt_in_card" />);
        unmount();
        render(<TranscriptUnconfirmedShown requestId="req-1" surface="opt_in_card" />);

        expect(track).toHaveBeenCalledTimes(1);
        const [event, payload] = track.mock.calls[0];
        expect(event).toBe('transcript_invalid_record_shown');
        expect(payload).toEqual({
            request_ref: expect.stringMatching(/^tr_/),
            surface: 'opt_in_card',
            reason: 'subject_mismatch',
        });
        expectPayloadMatchesSchema(event, payload);
        expect(JSON.stringify(payload)).not.toContain('req-1');

        render(<TranscriptUnconfirmedShown requestId="req-1" surface="opt_in_banner" />);
        expect(track).toHaveBeenCalledTimes(2);
    });
});
