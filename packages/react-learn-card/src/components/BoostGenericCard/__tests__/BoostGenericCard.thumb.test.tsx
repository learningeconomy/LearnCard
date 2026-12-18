// @vitest-environment jsdom

import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, test } from 'vitest';

import { BoostGenericCard } from '../BoostGenericCard';

/**
 * LC-2066 regression guard.
 *
 * The original flex button shrank the thumbnail wrapper to 116px on iOS 18.1,
 * clipping the artwork before the options button. Keep the wrapper at 100%
 * width as the shared card's layout and lifecycle treatment evolve.
 */
describe('BoostGenericCard thumbnail wrapper', () => {
    const getThumbWrapper = (container: HTMLElement) => {
        const badge = container.querySelector('[data-testid="thumb-child"]');
        expect(badge).not.toBeNull();

        return badge!.parentElement as HTMLElement;
    };

    test('gives the custom thumbnail wrapper an explicit full width', () => {
        const { container } = render(
            <BoostGenericCard
                title="Camp Counselor"
                customThumbComponent={<div data-testid="thumb-child" style={{ width: '100%' }} />}
                optionsTriggerOnClick={() => {}}
            />
        );

        expect(getThumbWrapper(container).style.width).toBe('100%');
    });

    test('keeps the explicit width when the credential is revoked', () => {
        const { container } = render(
            <BoostGenericCard
                title="Camp Counselor"
                customThumbComponent={<div data-testid="thumb-child" style={{ width: '100%' }} />}
                optionsTriggerOnClick={() => {}}
                lifecycleStatus="revoked"
            />
        );

        const wrapper = getThumbWrapper(container);

        expect(wrapper.style.width).toBe('100%');
        // The grayscale treatment must survive alongside the width.
        expect(wrapper.style.filter).toContain('grayscale');
    });
});
