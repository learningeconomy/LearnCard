import { createContext, type Context } from 'react';
import type { AnalyticsProvider } from './types';

/**
 * The analytics React context object, kept in its own light module so hooks that only read
 * it (see `useOptionalTrack`) do not load the provider machinery in `context.tsx`.
 */
export interface AnalyticsContextValue {
    provider: AnalyticsProvider;
    isReady: boolean;
}

const ANALYTICS_CONTEXT_KEY = '__learncardAnalyticsContext__';

export const getAnalyticsContext = (): Context<AnalyticsContextValue | null> => {
    const globalScope = globalThis as typeof globalThis & {
        [ANALYTICS_CONTEXT_KEY]?: Context<AnalyticsContextValue | null>;
    };

    if (!globalScope[ANALYTICS_CONTEXT_KEY]) {
        globalScope[ANALYTICS_CONTEXT_KEY] = createContext<AnalyticsContextValue | null>(null);
        globalScope[ANALYTICS_CONTEXT_KEY].displayName = 'AnalyticsContext';
    }

    return globalScope[ANALYTICS_CONTEXT_KEY];
};
