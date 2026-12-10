import type { IncomingMessage } from 'node:http';
import serverlessHttp from 'serverless-http';

/**
 * serverless-http builds an IncomingMessage with `headers` but an empty `rawHeaders`.
 * The MCP SDK's Streamable HTTP transport converts the request with @hono/node-server,
 * which reads `Content-Type` (and the other single-value headers) from `rawHeaders`, so
 * behind API Gateway the transport saw no Content-Type and answered 415. Real Node HTTP
 * servers always fill both; this fills the missing one from `headers`.
 */
const fillRawHeaders = (request: IncomingMessage): void => {
    if (request.rawHeaders.length > 0) return;
    request.rawHeaders = Object.entries(request.headers).flatMap(([name, value]) =>
        Array.isArray(value)
            ? value.flatMap(entry => [name, entry])
            : value === undefined
              ? []
              : [name, value]
    );
};

/** The `hcpAuth` Lambda handler: an Express app behind API Gateway HTTP API v2. */
export const createHcpLambdaHandler = (app: Parameters<typeof serverlessHttp>[0]) =>
    serverlessHttp(app, { request: fillRawHeaders });
