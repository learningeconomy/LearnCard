import React from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { getLogger } from 'learn-card-base/logging/logger';
import { getClrFallbackSummary } from './clrFallbackSummary';
import { useOptionalTrack } from '../../analytics/useOptionalTrack';
import { AnalyticsEvents } from '../../analytics/events';
import { emitTranscriptEvent, toClrFallbackErrorKind } from '../../hooks/transcriptTelemetry';
import * as m from '../../paraglide/messages.js';

const log = getLogger('clr-renderer');

/** Fixed Sentry title, so reports group together and never carry credential text. */
export const CLR_RENDER_FAILED = 'clr-renderer.render.failed';

/**
 * A copy of a render error that is safe to report: the error class and stack frames
 * (code locations) are kept, but its message, which can quote credential values, is not.
 */
export const toReportableClrError = (error: unknown): Error => {
    const reportable = new Error(CLR_RENDER_FAILED);
    if (error instanceof Error) {
        reportable.name = error.name;
        const frames = error.stack?.split('\n').filter(line => /^\s+at\s/.test(line));
        reportable.stack = [`${error.name}: ${CLR_RENDER_FAILED}`, ...(frames ?? [])].join('\n');
    }
    return reportable;
};

type ClrRenderFallbackProps = { credential: unknown };

/** A plain summary of the CLR (title, issuer, record names) for when its view cannot render. */
export const ClrRenderFallback: React.FC<ClrRenderFallbackProps> = ({ credential }) => {
    const { title, issuerName, items } = getClrFallbackSummary(credential);
    return (
        <section
            data-testid="clr-render-fallback"
            className="mx-auto w-full max-w-[800px] space-y-4 p-4 sm:p-8 font-poppins"
        >
            <header className="space-y-1">
                <h2 className="text-xl font-semibold text-grayscale-900 break-words">
                    {title ?? m['clrRenderer.fallback.untitled']()}
                </h2>
                {issuerName && (
                    <p className="text-sm text-grayscale-600 break-words">
                        {m['clrRenderer.fallback.issuedBy']({ issuer: issuerName })}
                    </p>
                )}
            </header>
            <p
                role="status"
                className="rounded-2xl border border-grayscale-200 bg-grayscale-10 p-3 text-sm text-grayscale-600"
            >
                {m['clrRenderer.fallback.notice']()}
            </p>
            {items.length > 0 && (
                <ul
                    aria-label={m['clrRenderer.fallback.records']()}
                    className="divide-y divide-grayscale-200 rounded-2xl border border-grayscale-200"
                >
                    {items.map(item => (
                        <li key={item} className="px-4 py-3 text-sm text-grayscale-900 break-words">
                            {item}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
};

type ClrRenderBoundaryProps = {
    /** The raw CLR, read defensively by the fallback. */
    credential: unknown;
    /** Values whose change should try the full view again (e.g. a new display model). */
    resetKeys?: unknown[];
    children: React.ReactNode;
};

/**
 * Keeps one malformed or unexpected CLR from taking down the screen it is on: the full
 * view is replaced by a plain summary, and the failure is reported without its content.
 */
export const ClrRenderBoundary: React.FC<ClrRenderBoundaryProps> = ({
    credential,
    resetKeys,
    children,
}) => {
    const track = useOptionalTrack();
    return (
        <ErrorBoundary
            resetKeys={resetKeys}
            fallbackRender={() => <ClrRenderFallback credential={credential} />}
            onError={(error, info) => {
                // Only the error's class, as a closed enum; never its message.
                emitTranscriptEvent(track, AnalyticsEvents.CLR_VIEWER_FALLBACK_RENDERED, {
                    error_kind: toClrFallbackErrorKind(error),
                });
                log.error(CLR_RENDER_FAILED, toReportableClrError(error), {
                    // Component names only; no props or values.
                    componentStack: info.componentStack ?? undefined,
                });
            }}
        >
            {children}
        </ErrorBoundary>
    );
};
