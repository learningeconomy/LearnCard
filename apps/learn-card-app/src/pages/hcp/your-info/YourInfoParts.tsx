import React from 'react';
import { Check } from 'lucide-react';

import * as m from '../../../paraglide/messages.js';
import GlassCard from '../../privacy-settings/components/GlassCard';
import { AREA_FILL_THRESHOLD, AREA_IDS } from './areas';

/** LC-2462 AreasMeter: one segment per filled area, filled left to right. */
export const AreasMeter: React.FC<{ filled: number; variant: 'card' | 'inline' }> = ({
    filled,
    variant,
}) => {
    const label = m['myInfo.progressLabel']({ filled });
    const body = (
        <>
            <p className="text-[15px] font-semibold leading-normal text-grayscale-900">
                {m['myInfo.progress']({ filled })}
            </p>
            <div
                role="meter"
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={AREA_IDS.length}
                aria-valuenow={filled}
                aria-valuetext={label}
                className="flex gap-1"
                data-testid="areas-meter"
            >
                {AREA_IDS.map((id, index) => (
                    <span
                        key={id}
                        aria-hidden="true"
                        className={`h-2 flex-1 rounded-full ${index < filled ? 'bg-emerald-700' : 'bg-grayscale-200'}`}
                    />
                ))}
            </div>
            <p className="text-xs leading-normal text-grayscale-600">
                {m['myInfo.progressHint']()}
            </p>
        </>
    );

    if (variant === 'inline') return <div className="flex flex-col gap-2">{body}</div>;
    return <GlassCard className="p-5 flex flex-col gap-2">{body}</GlassCard>;
};

export const CountBadge: React.FC<{ count: number }> = ({ count }) => {
    const filled = count >= AREA_FILL_THRESHOLD;
    const label =
        count === 1
            ? m['myInfo.countOne']()
            : filled
              ? m['myInfo.countFilled']({ count })
              : m['myInfo.count']({ count });
    return (
        <span
            role="img"
            aria-label={label}
            className={`w-7 h-7 shrink-0 rounded-[10px] flex items-center justify-center text-xs ${
                filled
                    ? 'bg-emerald-50 border border-emerald-700 text-grayscale-900'
                    : 'bg-grayscale-100 text-grayscale-600'
            }`}
        >
            {count}
        </span>
    );
};

export const PrivateTag: React.FC = () => (
    <span className="px-2 py-0.5 rounded-full bg-grayscale-100 border border-grayscale-300 text-xs text-grayscale-600">
        {m['myInfo.private']()}
    </span>
);

/**
 * A starter chip. An added chip is already saved in the area, so it does nothing. The
 * button is 44px tall for touch; the chip drawn inside it stays 32px.
 */
export const StarterChip: React.FC<{ label: string; added: boolean; onSelect: () => void }> = ({
    label,
    added,
    onSelect,
}) => (
    <button
        type="button"
        onClick={added ? undefined : onSelect}
        aria-disabled={added ? 'true' : undefined}
        aria-label={added ? m['myInfo.chipAddedLabel']({ text: label }) : undefined}
        className={`group min-h-11 flex items-center rounded-full focus-visible:outline-none ${added ? 'cursor-default' : ''}`}
    >
        <span
            className={`px-3 py-1.5 rounded-full flex items-center gap-1.5 text-xs leading-normal group-focus-visible:ring-2 group-focus-visible:ring-grayscale-900 group-focus-visible:ring-offset-2 ${
                added
                    ? 'bg-grayscale-100 border border-grayscale-200 text-grayscale-600'
                    : 'bg-white border border-grayscale-300 text-grayscale-900'
            }`}
        >
            {added && <Check aria-hidden="true" className="w-3.5 h-3.5" />}
            <span>{label}</span>
            {added && <span>{m['myInfo.chipAdded']()}</span>}
        </span>
    </button>
);
