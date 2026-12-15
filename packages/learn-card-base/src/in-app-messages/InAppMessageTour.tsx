import React, { useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'framer-motion';
import type { InAppMessageTourStep } from '@learncard/types';
import { useT } from '../i18n';
import { placeTourTooltip } from './tourPlacement';
import type { MessageCloseReason, MessagePresentationProps } from './presentationTypes';
import { useTourAnchor } from './useTourAnchor';

interface TourProps {
    steps: InAppMessageTourStep[];
    canShowFirstStep: boolean;
    suppressedRoutePrefixes: string[];
    onNavigate: (pathname: string) => void;
    onShown: () => void;
    onClose: MessagePresentationProps['onClose'];
}

export const InAppMessageTour: React.FC<TourProps> = ({
    steps,
    canShowFirstStep,
    suppressedRoutePrefixes,
    onNavigate,
    onShown,
    onClose,
}) => {
    const t = useT();
    const maskId = useId();
    const [requestedIndex, setIndex] = useState(0);
    const index = Math.min(requestedIndex, steps.length - 1);
    const step = steps[index]!;
    const final = index === steps.length - 1;
    const reduced = Boolean(useReducedMotion());
    const [seen, setSeen] = useState(false);
    const exit = (reason: MessageCloseReason) =>
        onClose(seen ? reason : 'expired', { stepIndex: index });
    const advance = (reason: 'action' | 'expired') => (final ? exit(reason) : setIndex(index + 1));
    const resolved = useTourAnchor(index, step, reduced, suppressedRoutePrefixes, onNavigate, () =>
        advance('expired')
    );
    const target = seen || canShowFirstStep ? resolved : null;
    if (target && !seen) setSeen(true);
    const layer = useRef<HTMLDivElement>(null);
    const bounds = useRef<HTMLDivElement>(null);
    const card = useRef<HTMLDivElement>(null);
    const next = useRef<HTMLButtonElement>(null);
    const skip = useRef<HTMLButtonElement>(null);
    const [position, setPosition] = useState({ left: 0, top: 0 });

    useLayoutEffect(() => {
        if (!target || !bounds.current || !card.current) return;
        const area = bounds.current;
        const tooltip = card.current;
        const place = () => {
            const viewport = area.getBoundingClientRect();
            const point = placeTourTooltip(target.rect, viewport, tooltip.getBoundingClientRect());
            setPosition({ left: point.left - viewport.left, top: point.top - viewport.top });
        };
        place();
        const observer = new ResizeObserver(place);
        observer.observe(area);
        observer.observe(tooltip);
        return () => observer.disconnect();
    }, [target]);

    const notifyShown = useEffectEvent(onShown);
    useLayoutEffect(() => {
        if (seen) notifyShown();
    }, [seen]);

    useLayoutEffect(() => {
        const previous = document.activeElement;
        return () => {
            if (
                previous instanceof HTMLElement &&
                previous.isConnected &&
                (layer.current?.contains(document.activeElement) ||
                    document.activeElement === document.body)
            ) {
                previous.focus({ preventScroll: true });
            }
        };
    }, []);
    const ready = Boolean(target);
    useLayoutEffect(() => {
        (ready ? next.current : skip.current)?.focus({ preventScroll: true });
    }, [index, ready]);

    useLayoutEffect(() => {
        const anchor = final ? target?.element : undefined;
        const tab = anchor?.matches('ion-tab-button') ? anchor : undefined;
        const activate = () => exit('action');
        const keyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopImmediatePropagation();
                exit('dismissed');
            } else if (event.key === 'Tab') {
                const controls: Array<HTMLElement | null> = [next.current, skip.current];
                const anchorControl =
                    tab?.shadowRoot?.querySelector<HTMLElement>('[part~="native"]') ?? anchor;
                if (anchorControl && anchorControl.tabIndex >= 0) controls.push(anchorControl);
                const available = controls.filter((el): el is HTMLElement => Boolean(el));
                const focused = available.findIndex(el => event.composedPath().includes(el));
                const delta = event.shiftKey ? -1 : 1;
                event.preventDefault();
                available[(focused + delta + available.length) % available.length]?.focus({
                    preventScroll: true,
                });
            }
        };
        const click = (event: MouseEvent) => {
            if (layer.current && event.composedPath().includes(layer.current)) return;
            if (anchor && event.composedPath().includes(anchor)) {
                if (!tab) activate();
            } else {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        };
        // Ionic emits the same selection event for pointer, Enter and Space activations.
        tab?.addEventListener('ionTabButtonClick', activate, true);
        window.addEventListener('keydown', keyDown, true);
        window.addEventListener('click', click, true);
        return () => {
            tab?.removeEventListener('ionTabButtonClick', activate, true);
            window.removeEventListener('keydown', keyDown, true);
            window.removeEventListener('click', click, true);
        };
    });

    const rect = target?.rect;
    // The SVG mask is visual only. A separate hit region opens over the actual last control,
    // excluding the eight pixels of padding and leaving its native click handler intact.
    const hole =
        final && rect
            ? ` M${rect.left} ${rect.top}h${rect.width}v${rect.height}h-${rect.width}z`
            : '';
    return createPortal(
        <div
            data-iam-tour=""
            ref={layer}
            className="pointer-events-none fixed inset-0 z-[100000] font-poppins"
        >
            <svg width="100%" height="100%" aria-hidden="true" className="absolute inset-0">
                <defs>
                    <mask id={maskId}>
                        <rect width="100%" height="100%" fill="white" />
                        <motion.rect
                            rx={16}
                            fill="black"
                            initial={false}
                            animate={
                                rect
                                    ? {
                                          x: rect.left - 8,
                                          y: rect.top - 8,
                                          width: rect.width + 16,
                                          height: rect.height + 16,
                                      }
                                    : {}
                            }
                            transition={{ duration: reduced ? 0 : 0.18 }}
                        />
                    </mask>
                </defs>
                {rect && (
                    <rect
                        width="100%"
                        height="100%"
                        className="fill-grayscale-900 opacity-60"
                        mask={`url(#${maskId})`}
                    />
                )}
                <path
                    d={`M0 0H${window.innerWidth}V${window.innerHeight}H0z${hole}`}
                    fillRule="evenodd"
                    fill="transparent"
                    pointerEvents="fill"
                />
            </svg>
            <div
                ref={bounds}
                className="absolute"
                style={{
                    top: 'calc(12px + var(--lc-overlay-inset-top, var(--ion-safe-area-top, 0px)))',
                    bottom: 'calc(12px + var(--lc-overlay-inset-bottom, var(--ion-safe-area-bottom, 0px)))',
                    left: 'calc(12px + var(--lc-overlay-inset-left, var(--ion-safe-area-left, 0px)))',
                    right: 'calc(12px + var(--lc-overlay-inset-right, var(--ion-safe-area-right, 0px)))',
                }}
            >
                <div
                    ref={card}
                    role={ready ? 'dialog' : undefined}
                    aria-label={ready ? step.title : undefined}
                    className={
                        ready
                            ? 'pointer-events-auto absolute max-h-full w-full max-w-[320px] overflow-y-auto rounded-[20px] bg-white/95 p-5 text-grayscale-900 shadow-xl backdrop-blur-md'
                            : 'pointer-events-auto absolute bottom-0 end-0 flex items-center gap-2 rounded-[20px] bg-white ps-4 shadow-md'
                    }
                    style={ready ? position : undefined}
                >
                    {!ready && (
                        <span
                            role="status"
                            className="flex items-center gap-2 text-sm text-grayscale-700"
                        >
                            <span
                                aria-hidden="true"
                                className="h-4 w-4 rounded-full border-2 border-grayscale-300 border-t-grayscale-700 motion-safe:animate-spin"
                            />
                            {t('inAppMessages.loading')}
                        </span>
                    )}
                    {ready && (
                        <div aria-live="polite">
                            <p className="text-xs font-medium text-grayscale-700">
                                {t('inAppMessages.tourProgress', {
                                    current: index + 1,
                                    total: steps.length,
                                })}
                            </p>
                            <h2 className="mt-1 text-xl font-semibold break-words">{step.title}</h2>
                            {step.body && (
                                <p className="mt-1 text-sm leading-relaxed text-grayscale-600 break-words">
                                    {step.body}
                                </p>
                            )}
                        </div>
                    )}
                    <div className={ready ? 'mt-4 flex items-center gap-2' : undefined}>
                        {ready && (
                            <button
                                type="button"
                                ref={next}
                                onClick={() => advance('action')}
                                className="min-w-0 break-words rounded-[20px] bg-grayscale-900 px-4 py-3 text-sm font-medium text-white hover:opacity-90"
                            >
                                {step.actionLabel ??
                                    t(final ? 'inAppMessages.done' : 'inAppMessages.next')}
                            </button>
                        )}
                        <button
                            type="button"
                            ref={skip}
                            onClick={() => exit('dismissed')}
                            className="rounded-[20px] px-4 py-3 text-sm text-grayscale-600 hover:text-grayscale-900"
                        >
                            {t('inAppMessages.skip')}
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};
