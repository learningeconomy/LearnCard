import moment from 'moment';
import { describe, expect, it, vi } from 'vitest';

// Production resolves Moment to its ESM build, which the dist locale modules share.
// @ts-expect-error Moment only ships declarations for its main entry.
vi.mock('moment', async () => import('moment/dist/moment'));
vi.mock('learn-card-base', () => ({}));
vi.mock('../../../components/boost/boost-earned-card/BoostEarnedCard', () => ({
    default: () => null,
}));

describe('dashboard Moment locales', () => {
    it('registers translated dates without changing the default used by other screens', async () => {
        const previousLocale = moment.locale();
        moment.locale('en');

        try {
            await import('./ActivityCard');

            expect(moment.locale()).toBe('en');
            expect(moment('2026-07-31T12:00:00').format('MMMM DD, YYYY')).toBe('July 31, 2026');
            expect(moment('2026-07-31T12:00:00').locale('fr').format('MMMM')).toBe('juillet');
            expect(moment('2026-07-31T12:00:00').locale('es').format('MMMM')).toBe('julio');
            expect(moment('2026-07-31T12:00:00').locale('ar').format('MMMM')).toBe('يوليو');
            expect(moment.locale()).toBe('en');
        } finally {
            moment.locale(previousLocale);
        }
    });
});
