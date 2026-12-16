import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import * as m from '../../../paraglide/messages.js';
import { useLocale } from '../../../i18n';
import { formatWageAmount, getWageUnitLabel } from './wage-presentation.formatting';
import type { WagePercentileMarker, WagePresentation } from './wage-presentation.types';

// Distinct vertical tiers separate even coincident markers; endpoints cannot coincide
// in a valid nonzero domain. Horizontal positions always come from the numeric scale.
const MARKER_HEIGHT: Record<WagePercentileMarker['percentile'], number> = {
    10: 8,
    25: 16,
    50: 40,
    75: 26,
    90: 8,
};

/** Supplied percentile markers only; no inferred distribution, employment counts or conversions. */
export const AiPathwayWagePercentileChart: React.FC<{
    presentation: WagePresentation;
    occupation: string;
    /** Suspend controls and the body-portal tooltip while another surface covers the chart. */
    interactive?: boolean;
    /** The drawer footer occludes content but cannot clip a body-portal tooltip. */
    tooltipFooterRef?: React.RefObject<HTMLElement | null>;
}> = ({ presentation, occupation, interactive = true, tooltipFooterRef }) => {
    const locale = useLocale();
    const captionId = useId();
    const tooltipId = `${captionId}-tooltip`;
    const [active, setActive] = useState<{ percentile: number; pinned: boolean } | null>(null);
    const activePercentile = active?.percentile;
    const [pointerFocus, setPointerFocus] = useState(false);
    const [position, setPosition] = useState({ left: 0, top: 0 });
    const buttons = useRef(new Map<number, HTMLButtonElement>());
    const tooltip = useRef<HTMLDivElement>(null);
    const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const cancelClose = (): void => clearTimeout(closeTimer.current);

    useEffect(() => () => clearTimeout(closeTimer.current), []);
    useEffect(() => {
        setActive(null);
    }, [presentation, interactive]);
    useEffect(() => {
        if (!active) return;
        const dismiss = (event: KeyboardEvent): void => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setPointerFocus(false);
            setActive(null);
        };
        const outside = (event: PointerEvent): void => {
            if (!(event.target instanceof Node)) return;
            if (tooltip.current?.contains(event.target)) return;
            if ([...buttons.current.values()].some(button => button.contains(event.target as Node)))
                return;
            setActive(null);
        };
        document.addEventListener('keydown', dismiss, true);
        document.addEventListener('pointerdown', outside, true);
        return () => {
            document.removeEventListener('keydown', dismiss, true);
            document.removeEventListener('pointerdown', outside, true);
        };
    }, [active]);

    // A native tap queues focus and click updates together. React can replay
    // interaction updates during layout, recreating the active object. Geometry
    // depends on its percentile, not that object's identity or pinned state.
    useLayoutEffect(() => {
        if (activePercentile === undefined) return;
        const updatePosition = (): void => {
            const button = buttons.current.get(activePercentile);
            const anchor = button?.getBoundingClientRect();
            const bubble = tooltip.current?.getBoundingClientRect();
            if (!anchor || !bubble) return;
            const footer = tooltipFooterRef?.current?.getBoundingClientRect();
            const head = button?.lastElementChild?.getBoundingClientRect();
            // IntersectionObserver handles scrollport clipping, but not an overlapping
            // sibling footer. Keep partial heads pinned; dismiss only once fully covered.
            if (footer && head && head.top >= footer.top) {
                setActive(null);
                return;
            }
            const gap = 8;
            const left = Math.max(
                12,
                Math.min(
                    anchor.left + anchor.width / 2 - bubble.width / 2,
                    window.innerWidth - bubble.width - 12
                )
            );
            // Keep the bubble above every marker head so tied/nearby markers
            // remain tappable while another percentile's tooltip is open.
            const tallestStem = Math.max(
                ...[...buttons.current.keys()].map(
                    percentile => MARKER_HEIGHT[percentile as WagePercentileMarker['percentile']]
                )
            );
            const above = anchor.bottom - tallestStem - bubble.height - gap;
            const top = Math.max(
                12,
                Math.min(
                    above >= 12 ? above : anchor.bottom + gap,
                    Math.min(window.innerHeight - 12, footer ? footer.top - gap : Infinity) -
                        bubble.height
                )
            );
            setPosition(current =>
                current.left === left && current.top === top ? current : { left, top }
            );
        };
        updatePosition();
        // A body portal does not inherit drawer clipping. Observe the visible head,
        // not its larger hit area, including clipping by ancestor scrollports.
        const head = buttons.current.get(activePercentile)?.lastElementChild;
        const visibilityObserver =
            head && typeof IntersectionObserver !== 'undefined'
                ? new IntersectionObserver(entries => {
                      if (entries.some(entry => entry.intersectionRatio === 0)) {
                          setActive(current =>
                              current?.percentile === activePercentile ? null : current
                          );
                      }
                  })
                : undefined;
        if (head) visibilityObserver?.observe(head);
        window.addEventListener('resize', updatePosition);
        document.addEventListener('scroll', updatePosition, true);
        return () => {
            visibilityObserver?.disconnect();
            window.removeEventListener('resize', updatePosition);
            document.removeEventListener('scroll', updatePosition, true);
        };
    }, [activePercentile, locale, presentation, tooltipFooterRef]);
    if (presentation.status !== 'available') return null;

    const { chart, range, values, rateType, attribution } = presentation;
    const unit = getWageUnitLabel(rateType);
    const accessibleUnit = getWageUnitLabel(rateType, attribution.currencyCode);
    const amount = (value: number): string =>
        formatWageAmount(value, rateType, locale, 'display', attribution.currencyCode);
    const fullAmount = (value: number): string =>
        formatWageAmount(value, rateType, locale, 'full', attribution.currencyCode);
    const entries = [
        {
            percentile: 10,
            label: m['wagePresentation.percentile10'](),
            wage: values.pct10,
        },
        {
            percentile: 25,
            label: m['wagePresentation.percentile25'](),
            wage: values.pct25,
        },
        {
            percentile: 50,
            label: m['wagePresentation.percentileMedian'](),
            wage: values.median,
        },
        {
            percentile: 75,
            label: m['wagePresentation.percentile75'](),
            wage: values.pct75,
        },
        {
            percentile: 90,
            label: m['wagePresentation.percentile90'](),
            wage: values.pct90,
        },
    ];
    const available = entries.flatMap(entry =>
        entry.wage.status === 'available' ? [{ ...entry, value: entry.wage.value }] : []
    );
    const activeEntry =
        interactive && chart.status === 'available'
            ? available.find(entry => entry.percentile === active?.percentile)
            : undefined;
    // Enlarged hit areas can overlap for close/tied wages. Select the nearest
    // visible marker head without moving any plotted x coordinate.
    const pointerPercentile = (x: number, y: number, fallback: number): number => {
        let nearest = fallback;
        let distance = Infinity;
        for (const [percentile, button] of buttons.current) {
            const rect = button.getBoundingClientRect();
            const center = rect.left + rect.width / 2;
            const head =
                rect.bottom - MARKER_HEIGHT[percentile as WagePercentileMarker['percentile']];
            if (Math.abs(x - center) > 12 || y < head - 10 || y > rect.bottom + 4) continue;
            const candidate = Math.hypot(x - center, y - head);
            if (candidate < distance) {
                distance = candidate;
                nearest = percentile;
            }
        }
        return nearest;
    };
    const scheduleClose = (): void => {
        cancelClose();
        closeTimer.current = setTimeout(() => {
            setActive(current =>
                current?.pinned ||
                buttons.current.get(current?.percentile ?? 0) === document.activeElement
                    ? current
                    : null
            );
        }, 160);
    };
    const area = attribution.area ?? m['wagePresentation.areaUnavailable']();
    const year = attribution.referenceYear ?? m['wagePresentation.yearUnavailable']();

    return (
        <figure
            ref={element => {
                if (element) element.inert = !interactive;
            }}
            onKeyDownCapture={() => setPointerFocus(false)}
            aria-labelledby={captionId}
            // Keep marker hit-area ordering local, below surrounding modal chrome.
            className="isolate w-full min-w-0 text-start font-poppins"
        >
            <figcaption id={captionId} className="sr-only">
                {m['wagePresentation.chartDescription']({
                    occupation,
                    unit: accessibleUnit,
                    area,
                    year,
                })}{' '}
                {attribution.currencyCode
                    ? m['wagePresentation.currencyLabel']({ currency: attribution.currencyCode })
                    : m['wagePresentation.currencyUnavailable']()}{' '}
                {m['wagePresentation.chartStemDescription']()}
            </figcaption>
            {chart.status === 'available' ? (
                <div dir="ltr" className="px-3" data-testid="percentile-plot">
                    {/* Fixed label and marker lanes keep text out of the plotting area.
                        Vertical tiers separate ties without moving their numeric x positions. */}
                    <div aria-hidden="true" className="relative h-6">
                        {values.median.status === 'available' && (
                            <span
                                className="absolute bottom-1 w-24 text-center text-xs font-semibold text-grayscale-900"
                                style={{
                                    left: `clamp(0px, calc(${((values.median.value - chart.domain[0]) / (chart.domain[1] - chart.domain[0])) * 100}% - 3rem), calc(100% - 6rem))`,
                                }}
                            >
                                {m['wagePresentation.percentileMedian']()}
                            </span>
                        )}
                    </div>
                    <div className="relative h-[52px]">
                        <div className="absolute bottom-0 h-px w-full bg-grayscale-300" />
                        {range.status === 'available' && (
                            <div
                                data-testid="percentile-band"
                                className="absolute bottom-0 h-2 rounded-full bg-[#DCE4FF]"
                                style={{
                                    left: `${((range.lower - chart.domain[0]) / (chart.domain[1] - chart.domain[0])) * 100}%`,
                                    width: `${((range.upper - range.lower) / (chart.domain[1] - chart.domain[0])) * 100}%`,
                                }}
                            />
                        )}
                        {chart.markers.map(marker => {
                            const median = marker.percentile === 50;
                            const entry = entries.find(
                                entry => entry.percentile === marker.percentile
                            )!;
                            return (
                                <button
                                    type="button"
                                    key={marker.percentile}
                                    ref={element => {
                                        if (element)
                                            buttons.current.set(marker.percentile, element);
                                        else buttons.current.delete(marker.percentile);
                                    }}
                                    data-percentile={marker.percentile}
                                    aria-label={m['wagePresentation.percentileValue']({
                                        percentile: entry.label,
                                        value: fullAmount(marker.value),
                                        unit: accessibleUnit,
                                    })}
                                    aria-describedby={
                                        activeEntry?.percentile === marker.percentile
                                            ? tooltipId
                                            : undefined
                                    }
                                    onPointerDown={event => {
                                        // Overlapping hit areas may belong to a different
                                        // marker. Focus the selected head in onClick instead
                                        // of resetting its pinned state via native focus.
                                        if (event.button === 0) {
                                            event.preventDefault();
                                            setPointerFocus(true);
                                        }
                                    }}
                                    onPointerMove={event => {
                                        if (event.pointerType !== 'touch') {
                                            cancelClose();
                                            const percentile = pointerPercentile(
                                                event.clientX,
                                                event.clientY,
                                                marker.percentile
                                            );
                                            setActive(current =>
                                                current?.percentile === percentile
                                                    ? current
                                                    : { percentile, pinned: false }
                                            );
                                        }
                                    }}
                                    onPointerEnter={event => {
                                        if (event.pointerType !== 'touch') {
                                            cancelClose();
                                            const percentile = pointerPercentile(
                                                event.clientX,
                                                event.clientY,
                                                marker.percentile
                                            );
                                            setActive(current =>
                                                current?.percentile === percentile
                                                    ? current
                                                    : { percentile, pinned: false }
                                            );
                                        }
                                    }}
                                    onPointerLeave={scheduleClose}
                                    onFocus={() => {
                                        cancelClose();
                                        setActive({ percentile: marker.percentile, pinned: false });
                                    }}
                                    onBlur={() => {
                                        setPointerFocus(false);
                                        cancelClose();
                                        setActive(null);
                                    }}
                                    onClick={event => {
                                        cancelClose();
                                        const percentile =
                                            event.detail > 0
                                                ? pointerPercentile(
                                                      event.clientX,
                                                      event.clientY,
                                                      marker.percentile
                                                  )
                                                : marker.percentile;
                                        const dismiss =
                                            active?.percentile === percentile && active.pinned;
                                        buttons.current
                                            .get(percentile)
                                            ?.focus({ preventScroll: true });
                                        // Keep actual focus for overlapping hit areas, but do not
                                        // inherit a browser/global focus ring from pointer activation.
                                        setPointerFocus(event.detail > 0);
                                        setActive(dismiss ? null : { percentile, pinned: true });
                                    }}
                                    className="absolute bottom-0 w-6 -translate-x-1/2 rounded-[20px] bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                                    style={{
                                        outline: pointerFocus ? 'none' : undefined,
                                        boxShadow: pointerFocus ? 'none' : undefined,
                                        left: `${((marker.value - chart.domain[0]) / (chart.domain[1] - chart.domain[0])) * 100}%`,
                                        height: Math.max(24, MARKER_HEIGHT[marker.percentile] + 12),
                                        zIndex: 100 - MARKER_HEIGHT[marker.percentile],
                                    }}
                                >
                                    <span
                                        aria-hidden="true"
                                        className="absolute bottom-0 left-1/2 w-px bg-[#5B63F6]"
                                        style={{ height: MARKER_HEIGHT[marker.percentile] }}
                                    />
                                    <span
                                        aria-hidden="true"
                                        style={{ bottom: MARKER_HEIGHT[marker.percentile] }}
                                        className={
                                            median
                                                ? 'absolute left-1/2 h-3 w-3 -translate-x-1/2 translate-y-1/2 rotate-45 rounded-[2px] bg-[#5B5CE2]'
                                                : 'absolute left-1/2 h-2 w-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-[#5B63F6]'
                                        }
                                    />
                                </button>
                            );
                        })}
                    </div>
                    <div
                        aria-hidden="true"
                        className="mt-2 flex justify-between gap-4 text-xs text-grayscale-700"
                    >
                        {[available[0], available[available.length - 1]].map((entry, index) => (
                            <div
                                key={entry.percentile}
                                className={`min-w-0 max-w-[48%] break-words ${index === 0 ? 'text-left' : 'text-right'}`}
                            >
                                <bdi className="font-medium">{amount(entry.value)}</bdi>
                                <span className="block">{entry.label}</span>
                            </div>
                        ))}
                    </div>
                </div>
            ) : (
                <p className="text-xs leading-relaxed text-grayscale-700">
                    {chart.reason === 'inconsistent-percentiles'
                        ? m['wagePresentation.chartInconsistent']()
                        : chart.reason === 'zero-span'
                          ? m['wagePresentation.chartEqual']()
                          : m['wagePresentation.chartInsufficient']()}
                </p>
            )}
            {available.length > 0 && (
                <details open={chart.status !== 'available'} className="mt-2">
                    <summary className="w-fit cursor-pointer rounded-[20px] text-xs text-grayscale-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600">
                        {m['wagePresentation.viewPercentiles']()}
                    </summary>
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
                        {available.map(entry => (
                            <div key={entry.percentile} className="min-w-0">
                                <dt
                                    className={`text-xs text-grayscale-700 ${entry.percentile === 50 ? 'font-semibold' : ''}`}
                                >
                                    {entry.label}
                                </dt>
                                <dd className="text-sm text-grayscale-900">
                                    <span aria-hidden="true">
                                        <bdi>{amount(entry.value)}</bdi>{' '}
                                        <span className="text-xs text-grayscale-700">{unit}</span>
                                    </span>
                                    <span className="sr-only">
                                        {m['wagePresentation.amountWithUnit']({
                                            value: fullAmount(entry.value),
                                            unit: accessibleUnit,
                                        })}
                                    </span>
                                </dd>
                            </div>
                        ))}
                    </dl>
                </details>
            )}
            {activeEntry &&
                createPortal(
                    <div
                        ref={tooltip}
                        id={tooltipId}
                        role="tooltip"
                        aria-label={m['wagePresentation.percentileValue']({
                            percentile: activeEntry.label,
                            value: fullAmount(activeEntry.value),
                            unit: accessibleUnit,
                        })}
                        dir={locale === 'ar' ? 'rtl' : 'ltr'}
                        onPointerEnter={cancelClose}
                        onPointerLeave={scheduleClose}
                        className="fixed z-[100000] w-max max-w-[calc(100vw-24px)] rounded-2xl border border-grayscale-200 bg-white px-3 py-2.5 font-poppins text-sm text-grayscale-900 shadow-[0_12px_24px_rgba(24,34,78,0.08)]"
                        style={position}
                    >
                        <p className="text-xs text-grayscale-700">{activeEntry.label}</p>
                        <p className="font-medium">
                            <bdi>{amount(activeEntry.value)}</bdi>{' '}
                            <span className="font-normal text-grayscale-700">{unit}</span>
                        </p>
                    </div>,
                    document.body
                )}
        </figure>
    );
};

export default AiPathwayWagePercentileChart;
