import React, { useEffect, useId, useRef, useState } from 'react';
import { IonIcon, IonPopover } from '@ionic/react';
import { informationCircleOutline } from 'ionicons/icons';

import * as m from '../../../paraglide/messages.js';
import { useLocale } from '../../../i18n';
import { formatWageAmount } from './wage-presentation.formatting';
import type { WagePresentation } from './wage-presentation.types';

const AiPathwayAvgSalaryDisplay: React.FC<{
    presentation: WagePresentation;
    variant?: 'card' | 'summary';
    chart?: React.ReactNode;
}> = ({ presentation, variant = 'summary', chart }) => {
    const locale = useLocale();
    const helpId = useId().replace(/:/g, '');
    const isCard = variant === 'card';
    const helpButtonRef = useRef<HTMLButtonElement>(null);
    const [isHelpOpen, setIsHelpOpen] = useState(false);
    const [popoverEvent, setPopoverEvent] = useState<Event>();

    useEffect(() => {
        if (!isHelpOpen) return;
        // Ionic renders the overlay in a portal; handle Escape regardless of which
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
        return <p className="text-sm text-grayscale-700">{m['wagePresentation.unavailable']()}</p>;
    }

    const { values, range, rateType } = presentation;
    const medianLabel =
        rateType === 'Annual'
            ? m['wagePresentation.medianAnnual']()
            : m['wagePresentation.medianHourly']();
    const unit =
        rateType === 'Annual' ? m['wagePresentation.perYear']() : m['wagePresentation.perHour']();
    const amount = (value: number): string => formatWageAmount(value, rateType, locale);
    const fullAmount = (value: number): string => formatWageAmount(value, rateType, locale, 'full');

    return (
        <div className="w-full min-w-0 flex flex-col items-start text-left font-poppins">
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
                            <IonIcon icon={informationCircleOutline} aria-hidden="true" />
                        </button>
                        <IonPopover
                            id={`${helpId}-popover`}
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
                            <div className="rounded-[20px] bg-white p-4 font-poppins text-sm leading-relaxed text-grayscale-700">
                                <p>{m['wagePresentation.medianDefinition']()}</p>
                            </div>
                        </IonPopover>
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
                        <span className={isCard ? undefined : 'gradient-salary'}>
                            {amount(values.median.value)}
                        </span>
                        <span className="text-grayscale-700 text-sm font-normal"> {unit}</span>
                    </span>
                    <span className="sr-only">
                        {m['wagePresentation.amountWithUnit']({
                            value: fullAmount(values.median.value),
                            unit,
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
                                        unit,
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
            <p
                id={`${helpId}-currency`}
                className={isCard ? 'sr-only' : 'mt-2 text-xs text-grayscale-700'}
            >
                {m['wagePresentation.currencyUnavailable']()}
            </p>
        </div>
    );
};

export default AiPathwayAvgSalaryDisplay;
