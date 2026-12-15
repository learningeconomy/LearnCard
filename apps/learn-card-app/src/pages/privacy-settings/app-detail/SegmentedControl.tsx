import React, { useRef } from 'react';

export type SegmentedOption<T extends string> = { value: T; label: string };

type SegmentedControlProps<T extends string> = {
    label: string;
    options: readonly SegmentedOption<T>[];
    value: T;
    onChange: (value: T) => void;
    disabled?: boolean;
    'data-testid'?: string;
};

/**
 * LC-2462 hug-style segmented control: unselected options hug their label and the
 * selected one fills the rest of the track. A radiogroup: arrow keys move focus, and a
 * click, Enter or Space chooses.
 * A control with one option can't change, so it is disabled.
 */
const SegmentedControl = <T extends string>({
    label,
    options,
    value,
    onChange,
    disabled = false,
    'data-testid': testId,
}: SegmentedControlProps<T>) => {
    const refs = useRef<(HTMLButtonElement | null)[]>([]);
    const locked = disabled || options.length < 2;

    // Arrow keys only move focus. Each change is a saved permission, so it takes a click,
    // Enter or Space to choose; moving past the end must never land on Off by accident.
    const move = (from: number, step: number) => {
        const next = (from + step + options.length) % options.length;
        refs.current[next]?.focus();
    };

    return (
        <div
            role="radiogroup"
            aria-label={label}
            aria-disabled={locked || undefined}
            data-testid={testId}
            className="flex flex-wrap gap-1 rounded-full bg-grayscale-100 p-1"
        >
            {options.map((option, index) => {
                const selected = option.value === value;
                return (
                    <button
                        key={option.value}
                        ref={element => {
                            refs.current[index] = element;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={selected ? 0 : -1}
                        disabled={locked}
                        onClick={() => {
                            if (!selected) onChange(option.value);
                        }}
                        onKeyDown={event => {
                            if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                                event.preventDefault();
                                move(index, 1);
                            } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                                event.preventDefault();
                                move(index, -1);
                            }
                        }}
                        className={`min-h-8 rounded-full text-xs leading-normal transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-grayscale-900 disabled:cursor-default ${
                            selected
                                ? 'flex-1 bg-white px-2 py-1.5 text-grayscale-900 shadow-sm'
                                : 'px-5 py-1.5 text-grayscale-600'
                        }`}
                    >
                        {option.label}
                    </button>
                );
            })}
        </div>
    );
};

export default SegmentedControl;
