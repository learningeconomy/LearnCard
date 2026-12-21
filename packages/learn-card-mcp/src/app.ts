import type { Server } from 'node:http';

import express from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { OAuthError, ServerError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import {
    createOAuthMetadata,
    getOAuthProtectedResourceMetadataUrl,
    mcpAuthMetadataRouter,
    mcpAuthRouter,
} from '@modelcontextprotocol/sdk/server/auth/router.js';
import { metadataHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/metadata.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import type { ProxyOAuthServerProvider } from '@modelcontextprotocol/sdk/server/auth/providers/proxyProvider.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import { isJSONRPCRequest } from '@modelcontextprotocol/sdk/types.js';

import { httpErrorBody } from './errors';
import { createSkillsRouter, type McpSkill } from './skills';
import { registerMcpTools, type McpToolDefinition } from './tools';

export type McpLogLevel = 'info' | 'warn' | 'error';

/** Content-free lifecycle events. Hosts map them onto their own (privacy-safe) logger. */
export type McpEvent =
    'auth_verification_failed' | 'request_failed' | 'service_started' | 'service_start_failed';

export type McpServerInfo = { name: string; version: string };

const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app';

/** Static HTML served to MCP Apps-capable clients through resources/read. */
export type McpUiResource = {
    uri: `ui://${string}`;
    name: string;
    html: string;
    /** First-party origins the ChatGPT compatibility action may open. */
    redirectDomains?: readonly string[];
    /** Exact approved origins for images and other static widget assets. */
    resourceDomains?: readonly string[];
};

export type McpAuthOptions = {
    provider: ProxyOAuthServerProvider;
    /** Authorization server issuer advertised in OAuth metadata. */
    issuerUrl: string;
    /** Preserve issuer identifiers that differ from their URL serialization. */
    preserveIssuerIdentifier?: boolean;
    /** Publish resource metadata only when the issuer hosts its own OAuth endpoints. */
    externalAuthorizationServer?: boolean;
    /** Public URL of this MCP server. */
    baseUrl: string;
    scopesSupported?: string[];
    requiredScopes?: string[];
    /** Optional origin-relative alias advertised in bearer challenges. */
    protectedResourceMetadataPath?: string;
};

export type CreateMcpAppOptions = {
    serverInfo: McpServerInfo;
    /** A tool factory receives the verified auth on requests and undefined at startup. */
    tools: readonly McpToolDefinition[] | ((auth?: AuthInfo) => readonly McpToolDefinition[]);
    uiResources?: readonly McpUiResource[];
    auth: McpAuthOptions;
    /** Path the StreamableHTTP endpoint is mounted on. Defaults to `/`. */
    mcpPath?: string;
    /** Exact browser origins allowed at the MCP endpoint. Omit to let the host enforce its own policy. */
    allowedOrigins?: readonly string[];
    /** Optional Markdown skills, served publicly under `skillsPath` (default `/skills`). */
    skills?: readonly McpSkill[];
    skillsPath?: string;
    onEvent?: (level: McpLogLevel, event: McpEvent) => void;
    /** Runs after all routes and before the final JSON error handler (e.g. Sentry). */
    beforeErrorHandler?: (app: express.Express) => void;
};

const resolveTools = (tools: CreateMcpAppOptions['tools'], auth?: AuthInfo) =>
    typeof tools === 'function' ? tools(auth) : tools;

const withToolArguments = (message: unknown): unknown => {
    if (
        !isJSONRPCRequest(message) ||
        message.method !== 'tools/call' ||
        !message.params ||
        message.params.arguments !== undefined
    ) {
        return message;
    }

    // The request permits omitted arguments, while tool schemas validate an object.
    return { ...message, params: { ...message.params, arguments: {} } };
};

/**
 * A fresh server and tool registry. McpServer.connect() owns exactly one transport,
 * so a shared server across stateless per-request transports breaks overlapping calls.
 */
export const createMcpServer = (
    serverInfo: McpServerInfo,
    tools: readonly McpToolDefinition[],
    onToolError?: () => void,
    uiResources: readonly McpUiResource[] = []
): McpServer => {
    const server = new McpServer(serverInfo);
    const uiResourceUris = new Set<string>();
    for (const { uri, name, html, redirectDomains, resourceDomains } of uiResources) {
        if (!uri.startsWith('ui://') || !URL.parse(uri)?.hostname) {
            throw new Error('MCP Apps resource needs a ui:// URI with a host');
        }
        if (uiResourceUris.has(uri)) throw new Error(`Duplicate MCP Apps resource ${uri}`);
        uiResourceUris.add(uri);
        server.registerResource(name, uri, { mimeType: MCP_APP_MIME_TYPE }, async () => ({
            contents: [
                {
                    uri,
                    mimeType: MCP_APP_MIME_TYPE,
                    text: html,
                    ...(redirectDomains?.length || resourceDomains?.length
                        ? {
                              _meta: {
                                  ...(resourceDomains?.length
                                      ? { ui: { csp: { resourceDomains: [...resourceDomains] } } }
                                      : {}),
                                  'openai/widgetCSP': {
                                      connect_domains: [],
                                      resource_domains: [...(resourceDomains ?? [])],
                                      redirect_domains: [...(redirectDomains ?? [])],
                                  },
                              },
                          }
                        : {}),
                },
            ],
        }));
    }
    for (const tool of tools) {
        if (tool.uiResourceUri && !uiResourceUris.has(tool.uiResourceUri)) {
            throw new Error(`MCP tool ${tool.name} references an unregistered UI resource`);
        }
    }
    registerMcpTools(server, tools, onToolError);
    return server;
};

/** Express app with OAuth metadata, bearer-protected stateless StreamableHTTP, and skills. */
export const createMcpApp = (options: CreateMcpAppOptions): express.Express => {
    const emit = options.onEvent ?? (() => undefined);
    const mcpPath = options.mcpPath ?? '/';
    const { auth } = options;
    const buildServer = (authInfo?: AuthInfo, onToolError?: () => void) =>
        createMcpServer(
            options.serverInfo,
            resolveTools(options.tools, authInfo),
            onToolError,
            options.uiResources
        );

    // Report invalid tool and UI definitions at startup.
    // This validation-only server never connects, so it owns no transport to close.
    buildServer();

    const app = express();
    if (options.allowedOrigins) {
        const allowedOrigins = new Set(options.allowedOrigins);
        app.all(mcpPath, (req, res, next) => {
            const origin = req.get('Origin');
            if (origin !== undefined && !allowedOrigins.has(origin)) {
                res.status(403).json(httpErrorBody('forbidden', 'Origin is not allowed'));
                return;
            }
            next();
        });
    }
    app.use(express.json());

    const oauth = {
        provider: auth.provider,
        issuerUrl: new URL(auth.issuerUrl),
        baseUrl: new URL(auth.baseUrl),
        scopesSupported: auth.scopesSupported,
    };
    const issuer = auth.preserveIssuerIdentifier ? auth.issuerUrl : oauth.issuerUrl.href;
    const canonicalMetadataUrl = getOAuthProtectedResourceMetadataUrl(oauth.baseUrl);
    const resourceMetadataUrl = new URL(canonicalMetadataUrl);
    if (auth.protectedResourceMetadataPath) {
        resourceMetadataUrl.pathname = auth.protectedResourceMetadataPath;
    }

    const resourceMetadata = () =>
        metadataHandler({
            resource: oauth.baseUrl.href,
            authorization_servers: [issuer],
            scopes_supported: oauth.scopesSupported,
        });

    if (auth.externalAuthorizationServer) {
        app.use(new URL(canonicalMetadataUrl).pathname, resourceMetadata());
    } else {
        if (issuer !== oauth.issuerUrl.href) {
            // Mount first so discovery preserves the issuer before the SDK router can normalize it.
            app.use(
                mcpAuthMetadataRouter({
                    oauthMetadata: { ...createOAuthMetadata(oauth), issuer },
                    resourceServerUrl: oauth.baseUrl,
                    scopesSupported: oauth.scopesSupported,
                })
            );
        }
        app.use(mcpAuthRouter(oauth));
    }
    if (resourceMetadataUrl.href !== canonicalMetadataUrl) {
        app.use(resourceMetadataUrl.pathname, resourceMetadata());
    }

    if (options.skills?.length) {
        app.use(options.skillsPath ?? '/skills', createSkillsRouter(options.skills));
    }

    app.get(mcpPath, (_req, res) => {
        res.set('Allow', 'POST').status(405).end();
    });

    app.post(
        mcpPath,
        requireBearerAuth({
            verifier: {
                verifyAccessToken: async token => {
                    try {
                        return await auth.provider.verifyAccessToken(token);
                    } catch (error) {
                        // The SDK writes auth error responses without calling Express's error handler.
                        if (error instanceof ServerError || !(error instanceof OAuthError)) {
                            emit('error', 'auth_verification_failed');
                        }
                        throw error;
                    }
                },
            },
            requiredScopes: auth.requiredScopes ?? [],
            // Clients discover this server's OAuth configuration from here.
            resourceMetadataUrl: resourceMetadataUrl.href,
        }),
        async (req, res) => {
            // The client may disconnect while the asynchronous bearer verifier is still running.
            if (res.destroyed || res.closed) return;

            try {
                // A new transport per request prevents JSON-RPC request ID collisions.
                const transport = new StreamableHTTPServerTransport({
                    sessionIdGenerator: undefined,
                    enableJsonResponse: true,
                });
                const server = buildServer(req.auth, () => emit('error', 'request_failed'));

                res.on('close', () => {
                    // Closing the server closes its transport; close the transport too in
                    // case connect() never attached it.
                    void server.close().catch(() => undefined);
                    void transport.close().catch(() => undefined);
                });

                await server.connect(transport);
                const body: unknown = req.body;
                const messages = Array.isArray(body)
                    ? body.map(withToolArguments)
                    : withToolArguments(body);
                await transport.handleRequest(req, res, messages);
            } catch {
                emit('error', 'request_failed');
                if (!res.headersSent) {
                    res.status(500).json(httpErrorBody('internal_error', 'Internal server error'));
                }
            }
        }
    );

    options.beforeErrorHandler?.(app);

    app.use(
        (
            _error: unknown,
            _req: express.Request,
            res: express.Response,
            _next: express.NextFunction
        ) => {
            // Express's default handler can write raw stacks to stderr.
            emit('error', 'request_failed');
            if (res.headersSent) {
                res.end();
                return;
            }
            res.status(500).json(httpErrorBody('internal_error', 'Internal server error'));
        }
    );

    return app;
};

export type ListenOptions = {
    port?: number;
    host?: string;
    onEvent?: (level: McpLogLevel, event: McpEvent) => void;
    /** Called when the listener fails. Defaults to exiting the process. */
    onListenError?: (error: Error) => void;
};

export const listenMcpApp = (app: express.Express, options: ListenOptions = {}): Server => {
    const emit = options.onEvent ?? (() => undefined);
    const port = options.port ?? Number.parseInt(process.env.PORT || '3000', 10);
    const onReady = () => emit('info', 'service_started');
    const server = options.host
        ? app.listen(port, options.host, onReady)
        : app.listen(port, onReady);

    return server.on('error', (error: Error) => {
        emit('error', 'service_start_failed');
        if (options.onListenError) options.onListenError(error);
        else process.exit(1);
    });
};
