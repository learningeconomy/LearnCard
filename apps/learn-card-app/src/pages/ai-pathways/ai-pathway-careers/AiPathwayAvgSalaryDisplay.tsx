import React, { useEffect, useId, useRef, useState } from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import { AppPopover } from 'learn-card-base/ui/overlays/AppPopover';
import { informationCircleOutline } from 'learn-card-base/icons/ionicons';

import * as m from '../../../paraglide/messages.js';
import { useLocale } from '../../../i18n';
import { WageSourceInfo } from './WageSourceInfo';
import { formatWageAmount, getWageUnitLabel } from './wage-presentation.formatting';
import type { WagePresentation } from './wage-presentation.types';

const AiPathwayAvgSalaryDisplay: React.FC<{
    presentation: WagePresentation;
    variant?: 'card' | 'summary';
    chart?: React.ReactNode;
    compactAttribution?: boolean;
}> = ({ presentation, variant = 'summary', chart, compactAttribution = false }) => {
    const locale = useLocale();
    const helpId = useId().replace(/:/g, '');
    const isCard = variant === 'card';
    const helpButtonRef = useRef<HTMLButtonElement>(null);
    const [isHelpOpen, setIsHelpOpen] = useState(false);
    const [popoverEvent, setPopoverEvent] = useState<Event>();

    useEffect(() => {
        if (!isHelpOpen) return;
        // The popover renders in a portal; handle Escape regardless of which
        // element in its focus trap currently owns focus, before the drawer sees it.
        const dismissOnEscape = (event: KeyboardEvent): void => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setIsHelpOpen(false);
        };
        document.addEventListener('keydown', dismissOnEscape, true);
        return () => document.removeEventListener('keydown', dismissOnEscape, true);
    }, [isHelpOpen]);

    if (presentation.status !== 'available') {
        return (
            <div className="w-full min-w-0">
                <p className="text-sm text-grayscale-700">{m['wagePresentation.unavailable']()}</p>
                <WageSourceInfo
                    attribution={presentation.attribution}
                    compact={isCard || compactAttribution}
                />
            </div>
        );
    }

    const { values, range, rateType } = presentation;
    const medianLabel =
        rateType === 'Annual'
            ? m['wagePresentation.medianAnnual']()
            : m['wagePresentation.medianHourly']();
    const unit = getWageUnitLabel(rateType);
    const accessibleUnit = getWageUnitLabel(rateType, presentation.attribution.currencyCode);
    const amount = (value: number): string =>
        formatWageAmount(value, rateType, locale, 'display', presentation.attribution.currencyCode);
    const fullAmount = (value: number): string =>
        formatWageAmount(value, rateType, locale, 'full', presentation.attribution.currencyCode);

    return (
        <div className="w-full min-w-0 flex flex-col items-start text-start font-poppins">
            <div className="flex items-center gap-1">
                <p className="text-grayscale-700 text-[13px] font-semibold">{medianLabel}</p>
                {!isCard && (
                    <>
                        <button
                            ref={helpButtonRef}
                            type="button"
                            aria-label={m['wagePresentation.medianHelp']()}
                            aria-haspopup="dialog"
                            aria-expanded={isHelpOpen}
                            aria-controls={`${helpId}-popover`}
                            onClick={event => {
                                setPopoverEvent(event.nativeEvent);
                                setIsHelpOpen(true);
                            }}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[20px] text-grayscale-700 hover:bg-grayscale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                            <AppIcon icon={informationCircleOutline} aria-hidden="true" />
                        </button>
                        <AppPopover
                            showBackdrop={false}
                            role="dialog"
                            aria-label={m['wagePresentation.medianHelp']()}
                            isOpen={isHelpOpen}
                            event={popoverEvent}
                            reference="trigger"
                            side="bottom"
                            alignment="start"
                            onDidDismiss={() => {
                                setIsHelpOpen(false);
                                setPopoverEvent(undefined);
                                helpButtonRef.current?.focus();
                            }}
                            className="[--max-width:calc(100vw-2rem)] [--width:20rem]"
                        >
                            <div
                                id={`${helpId}-popover`}
                                className="rounded-[20px] bg-white p-4 font-poppins text-sm leading-relaxed text-grayscale-700"
                            >
                                <p>{m['wagePresentation.medianDefinition']()}</p>
                            </div>
                        </AppPopover>
                    </>
                )}
            </div>
            {values.median.status === 'available' ? (
                <p
                    className={
                        isCard
                            ? 'text-grayscale-900 text-xl font-semibold'
                            : 'text-lg leading-tight font-semibold'
                    }
                    aria-describedby={`${helpId}-median ${helpId}-currency`}
                >
                    <span aria-hidden="true">
                        <span className={isCard ? 'text-[#818cf8]' : 'gradient-salary'}>
                            {amount(values.median.value)}
                        </span>
                        <span className="text-grayscale-700 text-sm font-normal"> {unit}</span>
                    </span>
                    <span className="sr-only">
                        {m['wagePresentation.amountWithUnit']({
                            value: fullAmount(values.median.value),
                            unit: accessibleUnit,
                        })}
                    </span>
                </p>
            ) : (
                <p className="text-sm text-grayscale-700">
                    {m['wagePresentation.medianUnavailable']()}
                </p>
            )}
            <p id={`${helpId}-median`} className="sr-only">
                {m['wagePresentation.medianDefinition']()}
            </p>
            {!isCard && (
                <div className="mt-3 w-full min-w-0 text-sm text-grayscale-700 leading-relaxed">
                    {range.status === 'available' ? (
                        <>
                            <p className="text-xs font-medium">
                                {m['wagePresentation.middle80Label']()}
                            </p>
                            <p
                                className="text-base font-semibold text-grayscale-900"
                                aria-describedby={`${helpId}-range ${helpId}-currency`}
                                aria-label={m['wagePresentation.rangeWithUnit']({
                                    lower: fullAmount(range.lower),
                                    upper: fullAmount(range.upper),
                                    unit: accessibleUnit,
                                })}
                            >
                                {m['wagePresentation.rangeWithUnit']({
                                    lower: amount(range.lower),
                                    upper: amount(range.upper),
                                    unit,
                                })}
                            </p>
                            <p className="text-xs">{m['wagePresentation.percentiles']()}</p>
                            {(amount(range.lower) !== fullAmount(range.lower) ||
                                amount(range.upper) !== fullAmount(range.upper)) && (
                                <p className="sr-only">
                                    {m['wagePresentation.middle80']({
                                        lower: fullAmount(range.lower),
                                        upper: fullAmount(range.upper),
                                        unit: accessibleUnit,
                                    })}
                                </p>
                            )}
                        </>
                    ) : (
                        <p>{m['wagePresentation.rangeUnavailable']()}</p>
                    )}
                </div>
            )}
            {!isCard && chart && <div className="mt-4 w-full min-w-0">{chart}</div>}
            {!isCard && range.status === 'available' && (
                <p
                    id={`${helpId}-range`}
                    className="mt-3 text-xs leading-relaxed text-grayscale-700"
                >
                    {m['wagePresentation.rangeDefinition']()}
                </p>
            )}
            <WageSourceInfo
                id={`${helpId}-currency`}
                attribution={presentation.attribution}
                compact={isCard || compactAttribution}
            />
        </div>
    );
};

export default AiPathwayAvgSalaryDisplay;
