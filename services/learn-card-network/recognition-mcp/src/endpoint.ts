/** Configured endpoints can carry credentials. Permit cleartext only on loopback. */
export const parseRecognitionEndpoint = (value: string, label: string): URL => {
    const url = new URL(value);
    const isLoopbackHttp =
        url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (
        (!isLoopbackHttp && url.protocol !== 'https:') ||
        url.username ||
        url.password ||
        url.href.includes('#') ||
        url.href.includes('?')
    ) {
        throw new TypeError(
            `${label} requires HTTPS or loopback HTTP without credentials, query or fragment`
        );
    }

    return url;
};

/** Preserve the destination of a request carrying credentials or private evidence. */
export const fetchRecognitionEndpoint = (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]
): Promise<Response> => fetch(input, { ...init, redirect: 'error' });
