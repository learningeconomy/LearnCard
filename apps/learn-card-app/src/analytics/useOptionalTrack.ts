import { useContext, useMemo } from 'react';
import { getAnalyticsContext } from './analyticsContextObject';
import type { AnalyticsEventName, EventPayload } from './events';

const AnalyticsContext = getAnalyticsContext();

export type OptionalTrack =
    | (<E extends AnalyticsEventName>(event: E, properties: EventPayload<E>) => Promise<void>)
    | undefined;

/**
 * `track` for components that may render outside an `AnalyticsContextProvider` (shared
 * renderers, isolated tests): undefined there instead of throwing like `useAnalytics()`.
 */
export const useOptionalTrack = (): OptionalTrack => {
    const provider = useContext(AnalyticsContext)?.provider;
    return useMemo(
        () =>
            provider
                ? async <E extends AnalyticsEventName>(
                      event: E,
                      properties: EventPayload<E>
                  ): Promise<void> => {
                      await provider.track(event, properties);
                  }
                : undefined,
        [provider]
    );
};
