import { describe, expect, it } from 'vitest';
import { formatWageAmount } from './wage-presentation.formatting';

describe('wage display formatting with synthetic amounts', () => {
    it('groups annual wages without adding currency or decimals', () => {
        expect(formatWageAmount(135980, 'Annual', 'en')).toBe('135,980');
        expect(formatWageAmount(135980.75, 'Annual', 'en')).toBe('135,981');
    });
    it('rounds hourly display to at most two decimals, retaining full precision separately', () => {
        expect(formatWageAmount(20.123, 'Hourly', 'en')).toBe('20.12');
        expect(formatWageAmount(20.123, 'Hourly', 'en', 'full')).toBe('20.123');
        expect(formatWageAmount(20, 'Hourly', 'en')).toBe('20');
    });
    it('formats according to locale without changing the underlying amount', () => {
        expect(formatWageAmount(135980, 'Annual', 'es')).toBe('135.980');
        expect(formatWageAmount(20.25, 'Hourly', 'fr')).toBe('20,25');
        expect(formatWageAmount(0, 'Annual', 'en')).toBe('0');
    });
});

it.each([
    ['en', '$85,000', '$31.76'],
    ['es', '85.000\u00a0$', '31,76\u00a0$'],
    ['fr', '85\u202f000\u00a0$', '31,76\u00a0$'],
    ['ar', '\u200f85,000\u00a0US$', '\u200f31.76\u00a0US$'],
])(
    'formats verified USD with localized symbols and existing precision in %s',
    (locale, annual, hourly) => {
        expect(formatWageAmount(85000.25, 'Annual', locale, 'display', 'USD')).toBe(annual);
        expect(formatWageAmount(31.756, 'Hourly', locale, 'display', 'USD')).toBe(hourly);
    }
);
it('preserves explicit zero, whole-hourly formatting and unabridged USD values', () => {
    expect(formatWageAmount(0, 'Annual', 'en', 'display', 'USD')).toBe('$0');
    expect(formatWageAmount(20, 'Hourly', 'en', 'display', 'USD')).toBe('$20');
    expect(formatWageAmount(20.123, 'Hourly', 'en', 'full', 'USD')).toBe('$20.123');
    expect(formatWageAmount(85000.125, 'Annual', 'en', 'full', 'USD')).toBe('$85,000.125');
    expect(formatWageAmount(20.123, 'Hourly', 'en', 'full')).toBe('20.123');
});
