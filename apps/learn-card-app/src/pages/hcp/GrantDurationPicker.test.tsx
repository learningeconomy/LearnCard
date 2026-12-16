import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { GrantDuration } from 'learn-card-base/hcp/grantDuration';

vi.mock('../../paraglide/messages.js', async () => {
    const catalog = (await import('../../../public/locales/en/translation.json')).default;
    const messages: Record<string, (params?: Record<string, string>) => string> = {};
    const flatten = (value: object, prefix = '') => {
        for (const [key, child] of Object.entries(value)) {
            const name = prefix ? `${prefix}.${key}` : key;
            if (typeof child === 'string')
                messages[name] = params =>
                    child.replace(/{{(\w+)}}/g, (_, name: string) => params?.[name] ?? '');
            else if (child && typeof child === 'object') flatten(child, name);
        }
    };
    flatten(catalog);
    return messages;
});

import GrantDurationPicker, { grantDurationLabel, grantUntilText } from './GrantDurationPicker';

let latest: GrantDuration | undefined;
const Harness: React.FC<{ initial?: GrantDuration; max?: GrantDuration; disabled?: boolean }> = ({
    initial = '1h',
    max,
    disabled,
}) => {
    const [value, setValue] = useState<GrantDuration>(initial);
    latest = value;
    return <GrantDurationPicker value={value} onChange={setValue} max={max} disabled={disabled} />;
};

const radio = (name: string) => screen.getByRole('radio', { name });

describe('GrantDurationPicker (LC-2462)', () => {
    afterEach(cleanup);

    it('offers the four lengths under "For how long", with the current one checked', () => {
        render(<Harness />);
        const group = screen.getByRole('radiogroup', { name: 'For how long' });
        expect(
            Array.from(group.querySelectorAll('[role="radio"]')).map(node => node.textContent)
        ).toEqual(['1 hour', '4 hours', '24 hours', 'Until you stop sharing']);
        expect(radio('1 hour')).toHaveAttribute('aria-checked', 'true');
        expect(radio('4 hours')).toHaveAttribute('aria-checked', 'false');
    });

    it('picks the length the person taps', () => {
        render(<Harness />);
        fireEvent.click(radio('Until you stop sharing'));
        expect(latest).toBe('ongoing');
        expect(radio('Until you stop sharing')).toHaveAttribute('aria-checked', 'true');
        expect(radio('1 hour')).toHaveAttribute('aria-checked', 'false');
        fireEvent.click(radio('24 hours'));
        expect(latest).toBe('24h');
    });

    it('moves the choice with the arrow keys, wrapping at the ends', () => {
        render(<Harness />);
        fireEvent.keyDown(radio('1 hour'), { key: 'ArrowRight' });
        expect(latest).toBe('4h');
        expect(document.activeElement).toBe(radio('4 hours'));
        fireEvent.keyDown(radio('4 hours'), { key: 'ArrowLeft' });
        fireEvent.keyDown(radio('1 hour'), { key: 'ArrowLeft' });
        expect(latest).toBe('ongoing');
    });

    it('offers nothing longer than the contract allows', () => {
        render(<Harness max="4h" />);
        expect(screen.getAllByRole('radio').map(node => node.textContent)).toEqual([
            '1 hour',
            '4 hours',
        ]);
    });

    it('can be shown without letting it change', () => {
        render(<Harness disabled />);
        for (const node of screen.getAllByRole('radio')) expect(node).toBeDisabled();
    });

    it('names each length and a grant end the way the person reads them', () => {
        expect(grantDurationLabel('4h')).toBe('4 hours');
        expect(grantUntilText(null)).toBe('Until you stop sharing');
        expect(grantUntilText('2026-12-03T22:58:00.000Z')).toMatch(/^Until .*2026/);
    });
});
