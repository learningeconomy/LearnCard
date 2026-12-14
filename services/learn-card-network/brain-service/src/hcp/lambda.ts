import type { IncomingMessage } from 'node:http';

/**
 * serverless-http builds an IncomingMessage with `headers` but an empty `rawHeaders`.
 * The MCP SDK's Streamable HTTP transport converts the request with @hono/node-server,
 * which reads `Content-Type` (and the other single-value headers) from `rawHeaders`, so
 * behind API Gateway the transport saw no Content-Type and answered 415. Real Node HTTP
 * servers always fill both; this fills the missing one from `headers`.
 *
 * Pass it as serverless-http's `request` option for the `hcpAuth` Lambda. It must not
 * import serverless-http: that is a devDependency, and the hosted Docker image installs
 * production dependencies only, while this module loads with the app.
 */
export const fillRawHeaders = (request: IncomingMessage): void => {
    if (request.rawHeaders.length > 0) return;
    request.rawHeaders = Object.entries(request.headers).flatMap(([name, value]) =>
        Array.isArray(value)
            ? value.flatMap(entry => [name, entry])
            : value === undefined
              ? []
              : [name, value]
    );
};
