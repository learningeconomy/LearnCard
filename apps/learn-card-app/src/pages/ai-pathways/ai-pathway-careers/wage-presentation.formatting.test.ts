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
