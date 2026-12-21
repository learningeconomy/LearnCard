// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Latest = {
    status: 'requested' | 'none_yet' | 'failed';
    requestId: string;
    requestedAt: string;
    receivedAt?: string;
    retrying?: true;
};

type EarnedCardProps = {
    record: { uri: string; category?: string };
    credential: unknown;
    categoryType: string;
    renderPreviewTrigger?: (openPreview: () => void) => React.ReactNode;
};

const mocks = vi.hoisted(() => ({
    latest: undefined as Latest | undefined,
    request: vi.fn(),
    isPollingExhausted: false,
    hasUnconfirmedRecord: false,
    transcript: null as null | { entry: { vc: object; uri: string }; model: object },
    earnedCard: vi.fn(),
    openPreview: vi.fn(),
    track: vi.fn(),
    recordType: undefined as 'official' | 'unofficial' | undefined,
}));

vi.mock('learn-card-base', () => ({
    useTranscriptStatus: () => ({
        data: {
            eligible: true,
            issuerDid: 'did:issuer',
            issuerProfileId: 'issuer-profile',
            recordType: mocks.recordType,
            stateDisplayName: 'Example',
            latest: mocks.latest,
        },
    }),
    useRequestTranscript: () => ({ mutateAsync: mocks.request, isPending: false }),
    getLogger: () => ({ error: vi.fn(), warn: vi.fn() }),
}));
// The Passport's own card opens the viewer; the flow only supplies the trigger.
vi.mock('../boost/boost-earned-card/BoostEarnedCard', () => ({
    default: (props: EarnedCardProps) => {
        mocks.earnedCard(props);
        return <>{props.renderPreviewTrigger?.(mocks.openPreview)}</>;
    },
}));
vi.mock('@analytics', () => ({
    useAnalytics: () => ({ track: mocks.track }),
    AnalyticsEvents: {
        TRANSCRIPT_REQUESTED: 'requested',
        TRANSCRIPT_AUTO_ACCEPT_SKIPPED: 'skipped',
    },
}));
vi.mock('../../hooks/useTranscriptArrival', () => ({
    useTranscriptArrival: () => ({
        isPollingExhausted: mocks.isPollingExhausted,
        hasUnconfirmedRecord: mocks.hasUnconfirmedRecord,
    }),
}));
vi.mock('../../hooks/useReceivedTranscript', () => ({
    useReceivedTranscript: ({ enabled }: { enabled?: boolean }) =>
        enabled && mocks.transcript
            ? { entry: mocks.transcript.entry, model: mocks.transcript.model }
            : { entry: undefined, model: null },
}));

import {
    TranscriptRequestFlow,
    TRANSCRIPT_FLOW_ESTIMATE_GRACE_MS,
    TRANSCRIPT_FLOW_PATIENCE_MS,
} from './TranscriptRequestFlow';

const REQUEST = { status: 'requested' as const, requestId: 'req-1', requestedAt: '2026-01-01' };
const TRANSCRIPT_VC = {
    type: ['VerifiableCredential', 'ClrCredential'],
    credentialSubject: { verifiableCredential: [{}, {}] },
};
const MODEL = {
    header: { issuerName: { value: 'Example High School' }, awardedDate: { value: '2026-06-01' } },
    summary: { gpa: { value: '3.8' }, courseCount: 24 },
};

const renderFlow = (onDone = vi.fn()) => {
    const view = render(
        <TranscriptRequestFlow variant="onboarding" stateDisplayName="Example" onDone={onDone} />
    );
    return { onDone, ...view };
};

const ask = async () => {
    fireEvent.click(screen.getByRole('checkbox'));
    await act(async () => {
        fireEvent.click(screen.getByTestId('onboarding-transcript-get'));
    });
};

beforeEach(() => {
    mocks.latest = undefined;
    mocks.transcript = null;
    mocks.isPollingExhausted = false;
    mocks.hasUnconfirmedRecord = false;
    mocks.request.mockReset().mockResolvedValue(REQUEST);
    mocks.track.mockReset();
    mocks.earnedCard.mockReset();
    mocks.openPreview.mockReset();
    mocks.recordType = undefined;
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe('TranscriptRequestFlow', () => {
    it('asks for consent before requesting', () => {
        renderFlow();
        expect(screen.getByTestId('transcript-flow-ask')).toBeTruthy();
        expect(screen.getByTestId('onboarding-transcript-get')).toHaveProperty('disabled', true);
    });

    it.each([
        [undefined, 'Your transcript, in your pocket.'],
        ['official', 'Your official transcript, in your pocket.'],
        ['unofficial', 'Your unofficial transcript, in your pocket.'],
    ] as const)('titles the request for %s records', (recordType, title) => {
        mocks.recordType = recordType;
        renderFlow();
        expect(screen.getByText(title)).toBeTruthy();
    });

    it('stays on screen after requesting and shows live progress', async () => {
        const { onDone } = renderFlow();
        await ask();
        expect(mocks.request).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId('transcript-flow-on-the-way')).toBeTruthy();
        expect(onDone).not.toHaveBeenCalled();
    });

    it('marks the school step done once the transcript is received', async () => {
        mocks.latest = { ...REQUEST, receivedAt: '2026-01-02' };
        renderFlow();
        await ask();
        const steps = screen.getAllByRole('listitem').map(item => item.textContent);
        expect(steps[1]).toMatch(/preparing your transcript \(done\)/);
        expect(steps[2]).toMatch(/Adding it to your account \(in progress\)/);
    });

    it('reveals the arrived transcript with a summary and continues', async () => {
        mocks.latest = { ...REQUEST, receivedAt: '2026-01-02' };
        mocks.transcript = { entry: { vc: TRANSCRIPT_VC, uri: 'lc:t' }, model: MODEL };
        const { onDone } = renderFlow();
        await ask();
        expect(screen.getByTestId('transcript-flow-arrived')).toBeTruthy();
        expect(screen.getByText('Example High School')).toBeTruthy();
        expect(screen.getByText('3.8')).toBeTruthy();
        expect(screen.getByText('24')).toBeTruthy();
        expect(mocks.earnedCard).toHaveBeenLastCalledWith(
            expect.objectContaining({
                credential: TRANSCRIPT_VC,
                record: { uri: 'lc:t', category: 'Learning History' },
                categoryType: 'Learning History',
            })
        );
        fireEvent.click(screen.getByTestId('transcript-flow-view'));
        expect(mocks.openPreview).toHaveBeenCalledTimes(1);
        await act(async () => {
            fireEvent.click(screen.getByTestId('transcript-flow-continue'));
        });
        // The server's receivedAt lets the host chain the keep-your-account step.
        expect(onDone).toHaveBeenCalledWith({ requested: true, arrived: true });
    });

    it('lets the student move on when it takes longer', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const { onDone } = renderFlow();
        await ask();
        act(() => {
            vi.advanceTimersByTime(TRANSCRIPT_FLOW_PATIENCE_MS);
        });
        expect(screen.getByTestId('transcript-flow-longer')).toBeTruthy();
        await act(async () => {
            fireEvent.click(screen.getByTestId('transcript-flow-continue'));
        });
        expect(onDone).toHaveBeenCalledWith({ requested: true, arrived: false });
    });

    describe('with a delivery estimate from the school', () => {
        const requestExpecting = (inMs: number) => {
            const now = Date.now();
            return {
                ...REQUEST,
                requestedAt: new Date(now).toISOString(),
                expectedBy: new Date(now + inMs).toISOString(),
            };
        };

        it('keeps the live steps for an estimate of 30 seconds or less', async () => {
            mocks.request.mockResolvedValue(requestExpecting(20_000));
            renderFlow();
            await ask();
            expect(screen.getByTestId('transcript-flow-on-the-way')).toBeTruthy();
        });

        it('shows a progress bar with time left for an estimate of a couple of minutes', async () => {
            vi.useFakeTimers({ shouldAdvanceTime: true });
            mocks.request.mockResolvedValue(requestExpecting(120_000));
            const { onDone } = renderFlow();
            await ask();
            expect(screen.getByTestId('transcript-flow-timed')).toBeTruthy();
            const bar = screen.getByRole('progressbar');
            expect(bar.getAttribute('aria-valuetext')).toBe('About 2 minutes left');
            const startValue = Number(bar.getAttribute('aria-valuenow'));

            // The usual 90-second patience doesn't cut a two-minute estimate short.
            act(() => {
                vi.advanceTimersByTime(TRANSCRIPT_FLOW_PATIENCE_MS);
            });
            expect(screen.getByTestId('transcript-flow-timed')).toBeTruthy();
            expect(
                Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))
            ).toBeGreaterThan(startValue);
            expect(onDone).not.toHaveBeenCalled();

            act(() => {
                vi.advanceTimersByTime(
                    120_000 - TRANSCRIPT_FLOW_PATIENCE_MS + TRANSCRIPT_FLOW_ESTIMATE_GRACE_MS
                );
            });
            expect(screen.getByTestId('transcript-flow-longer')).toBeTruthy();
        });

        it('confirms the request and when to expect it for a longer estimate', async () => {
            mocks.request.mockResolvedValue(requestExpecting(3 * 60 * 60_000));
            mocks.isPollingExhausted = true;
            const { onDone } = renderFlow();
            await ask();
            expect(screen.getByTestId('transcript-flow-later')).toBeTruthy();
            expect(screen.getByText('Transcript requested')).toBeTruthy();
            expect(screen.getByText('Your school expects to send it in 3 hours.')).toBeTruthy();
            expect(screen.queryByRole('progressbar')).toBeNull();
            await act(async () => {
                fireEvent.click(screen.getByTestId('transcript-flow-continue'));
            });
            expect(onDone).toHaveBeenCalledWith({ requested: true, arrived: false });
        });

        it('still reveals the transcript if it arrives early', async () => {
            const request = requestExpecting(3 * 60 * 60_000);
            mocks.request.mockResolvedValue(request);
            mocks.latest = { ...request, receivedAt: new Date().toISOString() };
            mocks.transcript = { entry: { vc: TRANSCRIPT_VC, uri: 'lc:t' }, model: MODEL };
            renderFlow();
            await ask();
            expect(screen.getByTestId('transcript-flow-arrived')).toBeTruthy();
        });
    });

    it('says when the school sent a record we could not confirm, and requests again', async () => {
        mocks.hasUnconfirmedRecord = true;
        renderFlow();
        await ask();
        expect(screen.getByTestId('transcript-flow-unconfirmed')).toBeTruthy();
        // Reported once, with only enum values and the opaque request ref.
        expect(mocks.track).toHaveBeenCalledWith('transcript_invalid_record_shown', {
            request_ref: expect.stringMatching(/^tr_[0-9a-f]{12}$/),
            surface: 'request_flow',
        });
        expect(
            screen.getByText(
                "We received a record from your school but couldn't confirm it. Contact your school or try again."
            )
        ).toBeTruthy();
        // A new request needs its own consent.
        const again = screen.getByTestId('transcript-flow-request-again') as HTMLButtonElement;
        expect(again.textContent).toBe('Request Again');
        expect(again.disabled).toBe(true);

        mocks.request.mockResolvedValue({ ...REQUEST, requestId: 'req-2' });
        fireEvent.click(screen.getByRole('checkbox'));
        await act(async () => {
            fireEvent.click(again);
        });
        expect(mocks.request).toHaveBeenLastCalledWith({ replaceRequestId: 'req-1' });
    });

    it('says the school is being retried instead of showing an error', async () => {
        mocks.request.mockResolvedValue({ ...REQUEST, retrying: true });
        renderFlow();
        await ask();
        expect(screen.getByTestId('transcript-flow-retrying')).toBeTruthy();
        expect(
            screen.getByText("We're getting your transcript from your school. We'll let you know.")
        ).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('follows the server when a retried request finally fails', async () => {
        mocks.request.mockResolvedValue({ ...REQUEST, retrying: true });
        const view = renderFlow();
        await ask();
        mocks.latest = { ...REQUEST, status: 'failed' };
        view.rerender(
            <TranscriptRequestFlow
                variant="onboarding"
                stateDisplayName="Example"
                onDone={view.onDone}
            />
        );
        expect(screen.getByTestId('transcript-flow-ask')).toBeTruthy();
        expect(screen.getByRole('alert').textContent).toMatch(/couldn't reach your school records/);
    });

    it('moves on when polling is exhausted', async () => {
        mocks.isPollingExhausted = true;
        renderFlow();
        await ask();
        expect(screen.getByTestId('transcript-flow-longer')).toBeTruthy();
    });

    it('shows a friendly error and lets the student try again', async () => {
        mocks.request.mockRejectedValueOnce(new Error('network'));
        renderFlow();
        await ask();
        expect(screen.getByTestId('transcript-flow-ask')).toBeTruthy();
        expect(screen.getByTestId('onboarding-transcript-get').textContent).toMatch(/Try Again/);
        await act(async () => {
            fireEvent.click(screen.getByTestId('onboarding-transcript-get'));
        });
        await waitFor(() => expect(screen.getByTestId('transcript-flow-on-the-way')).toBeTruthy());
    });

    it('treats a failed outcome as an error, not progress', async () => {
        mocks.request.mockResolvedValueOnce({ ...REQUEST, status: 'failed' });
        renderFlow();
        await ask();
        expect(screen.getByTestId('transcript-flow-ask')).toBeTruthy();
    });

    it('explains when there is no transcript yet', async () => {
        mocks.request.mockResolvedValueOnce({ ...REQUEST, status: 'none_yet' });
        const { onDone } = renderFlow();
        await ask();
        expect(screen.getByTestId('transcript-flow-none-yet')).toBeTruthy();
        await act(async () => {
            fireEvent.click(screen.getByTestId('transcript-flow-continue'));
        });
        expect(onDone).toHaveBeenCalledWith({ requested: true, arrived: false });
    });

    it('Not now finishes without requesting', async () => {
        const { onDone } = renderFlow();
        await act(async () => {
            fireEvent.click(screen.getByTestId('onboarding-transcript-skip'));
        });
        expect(mocks.request).not.toHaveBeenCalled();
        expect(onDone).toHaveBeenCalledWith({ requested: false, arrived: false });
    });
});
