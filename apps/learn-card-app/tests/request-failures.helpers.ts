import type { Page, Request } from '@playwright/test';

interface CanceledScript {
    url: string;
    message: string;
    /** Request sequence number when the cancellation was observed. */
    canceledAt: number;
    recovered: boolean;
}

/**
 * Collect page errors and failed requests for a page that must load cleanly.
 *
 * On a cold Vite dev server, a dependency re-optimization can send a full reload while
 * module scripts are still in flight; Firefox cancels them (`NS_BINDING_ABORTED`) and
 * fetches them again for the new document. Only that case is forgiven, and only once a
 * request for the exact same URL that started after the cancellation is a script, gets a
 * 2xx response and finishes. Every other page error and request failure is reported,
 * including a cancellation whose URL only loaded earlier, whose retry never finished, or
 * that was only re-requested by a non-script fetch.
 *
 * Returns a function that reports the unrecovered errors at the time it is called.
 */
export const trackRequestFailures = (page: Page): (() => string[]) => {
    const errors: string[] = [];
    const canceledScripts: CanceledScript[] = [];
    const requestOrder = new WeakMap<Request, number>();
    const completedResponses = new WeakSet<Request>();
    let requestCount = 0;

    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requestOrder.set(request, requestCount++));
    page.on('requestfailed', request => {
        const errorText = request.failure()?.errorText ?? 'unknown';
        const url = new URL(request.url());
        const message = `Request failed: ${url.pathname} (${errorText})`;
        const pageUrl = page.url();
        const sameOrigin = pageUrl.startsWith('http') && new URL(pageUrl).origin === url.origin;
        if (
            sameOrigin &&
            request.resourceType() === 'script' &&
            errorText === 'NS_BINDING_ABORTED'
        ) {
            canceledScripts.push({
                url: request.url(),
                message,
                canceledAt: requestCount,
                recovered: false,
            });
        } else {
            errors.push(message);
        }
    });
    page.on('response', response => {
        if (response.ok()) completedResponses.add(response.request());
    });
    page.on('requestfinished', request => {
        if (request.resourceType() !== 'script' || !completedResponses.has(request)) return;
        const startedAt = requestOrder.get(request) ?? -1;
        for (const canceled of canceledScripts) {
            if (canceled.url === request.url() && startedAt >= canceled.canceledAt)
                canceled.recovered = true;
        }
    });

    return () => [
        ...errors,
        ...canceledScripts.filter(canceled => !canceled.recovered).map(({ message }) => message),
    ];
};
