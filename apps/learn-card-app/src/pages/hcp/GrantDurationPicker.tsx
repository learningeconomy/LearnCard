import React, { useId, useRef } from 'react';

import { grantDurationsUpTo, type GrantDuration } from 'learn-card-base/hcp/grantDuration';
import * as m from '../../paraglide/messages.js';
import { formatWhen } from './HcpStates';

/** "1 hour", "4 hours", "24 hours" or "Until you stop sharing". */
export const grantDurationLabel = (duration: GrantDuration): string => {
    switch (duration) {
        case '1h':
            return m['hcp.connect.for1h']();
        case '4h':
            return m['hcp.connect.for4h']();
        case '24h':
            return m['hcp.connect.for24h']();
        case 'ongoing':
            return m['hcp.connect.untilStopped']();
        default: {
            const _exhaustive: never = duration;
            return _exhaustive;
        }
    }
};

/** A grant's end as the person reads it: "Until <date>", or "Until you stop sharing". */
export const grantUntilText = (expiresAt: string | null): string =>
    expiresAt ? m['hcp.apps.until']({ date: formatWhen(expiresAt) }) : m['hcp.apps.untilStopped']();

type GrantDurationPickerProps = {
    value: GrantDuration;
    onChange: (duration: GrantDuration) => void;
    /** The longest on offer, e.g. the contract's own duration. */
    max?: GrantDuration;
    disabled?: boolean;
};

/**
 * LC-2462: "For how long" and a radio group of 1 hour / 4 hours / 24 hours / Until you stop
 * sharing (Figma "Duration", Proposed: Blended). It hugs its labels and wraps on narrow
 * screens. Arrow keys move the choice, as in any radio group.
 */
const GrantDurationPicker: React.FC<GrantDurationPickerProps> = ({
    value,
    onChange,
    max = 'ongoing',
    disabled = false,
}) => {
    const labelId = useId();
    const options = grantDurationsUpTo(max);
    const buttons = useRef<(HTMLButtonElement | null)[]>([]);

    const move = (from: number, step: number) => {
        const next = (from + step + options.length) % options.length;
        onChange(options[next]!);
        buttons.current[next]?.focus();
    };

    return (
        <div className="flex flex-col gap-2">
            <p id={labelId} className="text-xs leading-normal text-grayscale-600">
                {m['hcp.connect.howLongLabel']()}
            </p>
            <div
                role="radiogroup"
                aria-labelledby={labelId}
                data-testid="grant-duration-picker"
                className="flex flex-wrap self-start gap-[2px] p-1 rounded-[20px] bg-grayscale-100"
            >
                {options.map((option, index) => {
                    const selected = option === value;
                    return (
                        <button
                            key={option}
                            ref={button => {
                                buttons.current[index] = button;
                            }}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            tabIndex={
                                selected || (!options.includes(value) && index === 0) ? 0 : -1
                            }
                            disabled={disabled}
                            onClick={() => onChange(option)}
                            onKeyDown={event => {
                                if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                                    event.preventDefault();
                                    move(index, 1);
                                } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                                    event.preventDefault();
                                    move(index, -1);
                                }
                            }}
                            className={`px-[10px] py-[6px] rounded-full text-xs leading-normal whitespace-nowrap transition-colors disabled:opacity-60 ${
                                selected
                                    ? 'bg-white text-grayscale-900 shadow-[0_1px_3px_rgba(24,34,78,0.12)]'
                                    : 'text-grayscale-600'
                            }`}
                        >
                            {grantDurationLabel(option)}
                        </button>
                    );
                })}
            </div>
        </div>
    );
};

export default GrantDurationPicker;
