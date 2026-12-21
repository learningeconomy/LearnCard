import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

import express from 'express';
import {
    InvalidClientMetadataError,
    InvalidGrantError,
    InvalidRequestError,
    InvalidTokenError,
    UnsupportedGrantTypeError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type {
    AuthorizationParams,
    OAuthServerProvider,
} from '@modelcontextprotocol/sdk/server/auth/provider.js';
import {
    createOAuthMetadata,
    mcpAuthMetadataRouter,
    mcpAuthRouter,
} from '@modelcontextprotocol/sdk/server/auth/router.js';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';

import {
    RECOGNITION_AUTHOR_SCOPE,
    RECOGNITION_DRAFT_SCOPE,
    type RecognitionOAuthClaims,
} from '../src/auth';

const CHAT_CALLBACKS = [
    'https://chatgpt.com/connector_platform_oauth_redirect',
    'https://claude.ai/api/mcp/auth_callback',
];
const CALLBACK_ORIGINS = CHAT_CALLBACKS.map(url => new URL(url).origin).join(' ');
const ACCESS_SECONDS = 60 * 60;
const scopes = [RECOGNITION_AUTHOR_SCOPE, RECOGNITION_DRAFT_SCOPE];
const secret = () => randomBytes(32).toString('base64url');

type Enrollment = { subject: string; authorGrantId: string; grantId?: string };
type Pending = { params: AuthorizationParams; clientId: string; until: number };
type Code = Pending & { enrollment: Enrollment; scopes: string[] };

const validSecret = (configured: string, submitted: unknown): boolean => {
    if (typeof submitted !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(submitted)) return false;
    return timingSafeEqual(Buffer.from(configured), Buffer.from(submitted));
};

/** Auth for a single disposable test organization. The host owns the enrollment. */
export const createChatGptPilotOAuth = (resource: URL, getEnrollment: () => Enrollment) => {
    const consentCode = secret();
    const clients = new Map<string, OAuthClientInformationFull>();
    const pending = new Map<string, Pending>();
    const codes = new Map<string, Code>();
    const access = new Map<string, RecognitionOAuthClaims>();
    const issuer = resource.href;
    const getClient = async (clientId: string) => clients.get(clientId);
    let consentFailures = 0;

    const verifyOAuthAccessToken = async (token: string) => {
        const claim = access.get(token);
        if (claim && claim.expiresAt > Date.now() / 1000) return claim;
        access.delete(token);
        return null;
    };

    const getCode = (clientId: string, code: string) => {
        const entry = codes.get(code);
        if (!entry || entry.clientId !== clientId || entry.until < Date.now()) {
            throw new InvalidGrantError('The pilot authorization expired. Connect again.');
        }
        return entry;
    };

    const provider: OAuthServerProvider = {
        clientsStore: {
            getClient,
            registerClient: async info => {
                if (
                    clients.size >= 16 ||
                    info.redirect_uris.length !== 1 ||
                    !CHAT_CALLBACKS.includes(info.redirect_uris[0]!) ||
                    !['none', 'client_secret_post'].includes(
                        info.token_endpoint_auth_method ?? 'none'
                    )
                ) {
                    throw new InvalidClientMetadataError('Register the configured pilot callback.');
                }
                const client = {
                    ...info,
                    client_id: randomUUID(),
                    client_id_issued_at: Math.floor(Date.now() / 1000),
                };
                clients.set(client.client_id, client);
                return client;
            },
        },
        authorize: async (client, params, res) => {
            if (
                !client.redirect_uris.includes(params.redirectUri) ||
                params.resource?.href !== resource.href ||
                !/^[A-Za-z0-9_-]{43}$/.test(params.codeChallenge)
            ) {
                throw new InvalidRequestError(
                    'Recognition requires the exact resource and S256 PKCE.'
                );
            }
            const now = Date.now();
            for (const [id, entry] of pending) {
                if (entry.until < now) pending.delete(id);
            }
            if (pending.size >= 20) {
                throw new InvalidRequestError('Too many pending authorizations. Try again later.');
            }
            const ticket = secret();
            pending.set(ticket, { clientId: client.client_id, params, until: now + 300_000 });
            const signIn = new URL('/pilot/consent', resource);
            signIn.searchParams.set('ticket', ticket);
            res.redirect(signIn.href);
        },
        challengeForAuthorizationCode: async (client, code) =>
            getCode(client.client_id, code).params.codeChallenge,
        exchangeAuthorizationCode: async (client, code, _verifier, redirectUri, target) => {
            const entry = getCode(client.client_id, code);
            if (entry.params.redirectUri !== redirectUri || target?.href !== resource.href) {
                throw new InvalidGrantError('The pilot resource or callback does not match.');
            }
            codes.delete(code);
            const token = secret();
            const { subject, grantId, authorGrantId } = entry.enrollment;
            access.set(token, {
                issuer,
                audience: resource.href,
                subject,
                clientId: client.client_id,
                grantId: entry.scopes.includes(RECOGNITION_DRAFT_SCOPE) ? grantId : undefined,
                authorGrantId: entry.scopes.includes(RECOGNITION_AUTHOR_SCOPE)
                    ? authorGrantId
                    : undefined,
                expiresAt: Math.floor(Date.now() / 1000) + ACCESS_SECONDS,
                scopes: entry.scopes,
            });
            return {
                access_token: token,
                token_type: 'Bearer',
                expires_in: ACCESS_SECONDS,
                scope: entry.scopes.join(' '),
            };
        },
        exchangeRefreshToken: async () => {
            throw new UnsupportedGrantTypeError('Reconnect to the pilot when the session expires.');
        },
        verifyAccessToken: async token => {
            const claims = await verifyOAuthAccessToken(token);
            if (!claims) throw new InvalidTokenError('Reconnect to the Recognition pilot.');
            return { token, clientId: claims.clientId, scopes: [...claims.scopes] };
        },
        revokeToken: async (client, { token }) => {
            if (access.get(token)?.clientId === client.client_id) access.delete(token);
        },
    };

    const getGrantableScopes = () =>
        scopes.filter(scope => scope === RECOGNITION_AUTHOR_SCOPE || getEnrollment().grantId);

    const router = express.Router();
    // Chat apps request every advertised scope, so advertise only what consent can grant.
    router.use('/.well-known', (_req, res, next) => {
        const json = res.json.bind(res);
        res.json = body =>
            json(
                body?.scopes_supported ? { ...body, scopes_supported: getGrantableScopes() } : body
            );
        next();
    });
    const oauth = {
        provider,
        issuerUrl: resource,
        resourceServerUrl: resource,
        scopesSupported: scopes,
    };
    router.use(
        mcpAuthMetadataRouter({
            oauthMetadata: {
                ...createOAuthMetadata(oauth),
                grant_types_supported: ['authorization_code'],
                authorization_response_iss_parameter_supported: true,
            } as ReturnType<typeof createOAuthMetadata>,
            resourceServerUrl: resource,
            scopesSupported: scopes,
        })
    );
    router.use(mcpAuthRouter(oauth));

    router.get('/pilot/consent', (req, res) => {
        const ticket = req.query.ticket;
        if (
            typeof ticket !== 'string' ||
            !/^[A-Za-z0-9_-]{43}$/.test(ticket) ||
            !pending.has(ticket)
        ) {
            return res.status(400).send('The consent expired. Reconnect from your chat app.');
        }
        res.set({
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'same-origin',
            'Content-Security-Policy': `default-src 'none'; form-action 'self' ${CALLBACK_ORIGINS}; frame-ancestors 'none'; style-src 'unsafe-inline'`,
        });
        return res.type('html').send(`<!doctype html><html lang="en">
            <meta charset="utf-8"><meta name="viewport" content="width=device-width">
            <title>Connect to LearnCard Recognition</title>
            <style>body { font: 16px/1.5 system-ui; max-width: 420px; margin: 4rem auto; padding: 0 1rem; color: #18224e; } input, button { font: inherit; padding: .6rem; } input { display: block; max-width: 100%; margin: .5rem 0 1rem; } button { border: 0; border-radius: 20px; background: #18224e; color: white; padding-inline: 1rem; }</style>
            <h1>Connect Recognition to your chat app</h1>
            <p>Use the pilot account to create and preview badges and review nominations. A signed-in LearnCard reviewer must separately approve any claims.</p>
            <form method="post">
                <input type="hidden" name="ticket" value="${ticket}">
                <label>Test organization access code <input type="password" name="key" autocomplete="off" required></label>
                <button>Connect Recognition</button>
            </form></html>`);
    });

    router.post(
        '/pilot/consent',
        express.urlencoded({ extended: false, limit: '4kb' }),
        (req, res) => {
            res.set('Cache-Control', 'no-store');
            const ticket = req.body.ticket;
            const entry = typeof ticket === 'string' ? pending.get(ticket) : undefined;
            if (req.get('origin') !== resource.origin || !entry || entry.until <= Date.now()) {
                return res.status(400).send('The consent expired. Reconnect from your chat app.');
            }
            if (consentFailures >= 12) return res.status(429).send('Restart the pilot to connect.');
            if (!validSecret(consentCode, req.body.key)) {
                consentFailures++;
                return res.status(403).send('The test organization access code is incorrect.');
            }
            pending.delete(ticket);
            const organization = getEnrollment();
            const requested = entry.params.scopes?.length ? entry.params.scopes : scopes;
            const granted = getGrantableScopes().filter(scope => requested.includes(scope));
            const redirect = new URL(entry.params.redirectUri);
            if (entry.params.state !== undefined)
                redirect.searchParams.set('state', entry.params.state);
            redirect.searchParams.set('iss', issuer);
            if (!granted.length) {
                redirect.searchParams.set('error', 'invalid_scope');
                return res.redirect(303, redirect.href);
            }
            const code = secret();
            codes.set(code, { ...entry, enrollment: { ...organization }, scopes: granted });
            redirect.searchParams.set('code', code);
            return res.redirect(303, redirect.href);
        }
    );

    return { router, consentCode, getClient, verifyOAuthAccessToken };
};
