import React from 'react';
import * as m from '../../../paraglide/messages.js';
import { getWageSourceUrl } from './wage-presentation.metadata';
import type { WageAttribution } from './wage-presentation.types';

/** Compact variants contain text only, so clickable cards and role rows have no nested controls. */
export const WageSourceInfo: React.FC<{
    attribution: WageAttribution;
    compact?: boolean;
    id?: string;
}> = ({ attribution, compact = false, id }) => {
    const url = getWageSourceUrl(attribution.sourceUrl);
    const source = attribution.sourceName
        ? m['wagePresentation.sourceLabel']({
              source: attribution.sourceLabel ?? attribution.sourceName,
          })
        : m['wagePresentation.sourceUnavailable']();
    const Wrapper = compact ? 'span' : 'div';
    const Line = compact ? 'span' : 'p';
    const year = attribution.referenceYear
        ? m['wagePresentation.wageData']({ year: attribution.referenceYear })
        : m['wagePresentation.yearUnavailable']();
    const area = attribution.area
        ? m['wagePresentation.areaLabel']({ area: attribution.area })
        : m['wagePresentation.areaUnavailable']();
    const currency = attribution.currencyCode
        ? m['wagePresentation.currencyLabel']({ currency: attribution.currencyCode })
        : m['wagePresentation.currencyUnavailable']();
    return (
        <Wrapper
            id={id}
            className="mt-2 block w-full min-w-0 text-start text-xs leading-relaxed text-grayscale-700"
        >
            <Line className="break-words" aria-hidden={compact || undefined}>
                <span>
                    {url && !compact && attribution.sourceName ? (
                        <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline focus-visible:outline focus-visible:outline-emerald-500"
                            aria-label={
                                attribution.sourceName
                                    ? m['wagePresentation.sourceLabel']({
                                          source: attribution.sourceName,
                                      })
                                    : undefined
                            }
                        >
                            {source}
                        </a>
                    ) : compact ? (
                        (attribution.sourceLabel ?? attribution.sourceName ?? source)
                    ) : (
                        source
                    )}
                </span>
                {' · '}
                <span>{compact ? (attribution.referenceYear ?? year) : year}</span>
                {' · '}
                <span>{compact ? (attribution.area ?? area) : area}</span>
                {' · '}
                <span>{compact ? (attribution.currencyCode ?? currency) : currency}</span>
                {!attribution.sourceName && url && !compact && (
                    <>
                        {' '}
                        ·{' '}
                        <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline"
                        >
                            {m['wagePresentation.sourceLink']()}
                        </a>
                    </>
                )}
            </Line>
            {compact && (
                <span className="sr-only">
                    {[
                        attribution.sourceName
                            ? m['wagePresentation.sourceLabel']({ source: attribution.sourceName })
                            : source,
                        year,
                        area,
                        currency,
                    ].join(' · ')}
                </span>
            )}
            {!compact && <p className="mt-2">{m['wagePresentation.personalPayDisclaimer']()}</p>}
        </Wrapper>
    );
};
