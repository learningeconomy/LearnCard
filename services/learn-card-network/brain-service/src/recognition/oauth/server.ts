import { createHash, randomUUID } from 'node:crypto';

import express, { type Express, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import {
    RecognitionPersonalProfileIdValidator,
    RecognitionPersonalWalletDidValidator,
} from '@learncard/types';

import {
    CimdError,
    cimdUrlProblem,
    isLoopbackRedirect,
    type CimdClient,
    type CimdResolver,
} from '../../oauth/cimd';
import type { OAuthKv } from '../../oauth/kv';
import { createCodeVerifier, verifyPkceS256 } from '../../oauth/pkce';
import { createOAuthHttpRateLimiter } from '../../oauth/rate-limit';
import {
    DEFAULT_RECOGNITION_CIMD_ORIGINS,
    RECOGNITION_OAUTH_AUTHORIZE_PATH,
    RECOGNITION_OAUTH_JWKS_PATH,
    RECOGNITION_OAUTH_METADATA_PATH,
    RECOGNITION_OAUTH_REVOCATION_PATH,
    RECOGNITION_OAUTH_SCOPE,
    RECOGNITION_OAUTH_TOKEN_PATH,
    validateRecognitionCimdOrigins,
    validateRecognitionOAuthUrls,
    type RecognitionOAuthUrls,
} from './config';
import {
    readPersonalSendGrant,
    revokePersonalSendGrant,
    type RecognitionPersonalSendGrant,
} from './personalSendGrant';
import type { RecognitionOAuthSigner } from './signer';

const REQUEST_TTL_SECONDS = 10 * 60;
const CODE_TTL_SECONDS = 2 * 60;
const ACCESS_TTL_SECONDS = 15 * 60;
const OAUTH_RESPONSE_PARAMS = ['code', 'error', 'error_description', 'error_uri', 'iss', 'state'];

const isOneTimeValue = (value: string): boolean =>
    value.length === 43 && !/[^A-Za-z0-9_-]/.test(value);
const isPkceVerifier = (value: string): boolean =>
    value.length >= 43 && value.length <= 128 && !/[^A-Za-z0-9._~-]/.test(value);

const hasUnsupportedClientAuthentication = (req: Request, body: Record<string, unknown>): boolean =>
    req.headers.authorization !== undefined ||
    body.client_secret !== undefined ||
    body.client_assertion !== undefined ||
    body.client_assertion_type !== undefined;

const pendingSchema = z.object({
    clientId: z.string().min(1),
    clientName: z.string().min(1),
    redirectUri: z.string().min(1),
    resource: z.string().min(1),
    scope: z.literal(RECOGNITION_OAUTH_SCOPE),
    codeChallenge: z.string().refine(isOneTimeValue),
    state: z.string().optional(),
});

const approvalSchema = z
    .object({
        subject: z.string().min(1),
        grantId: z.string().min(1),
        personalProfileId: RecognitionPersonalProfileIdValidator.optional(),
        personalSendInChat: z.literal(true).optional(),
        sessionDesignOptIn: z.literal(true).optional(),
    })
    .refine(({ grantId, personalProfileId, personalSendInChat, sessionDesignOptIn, subject }) =>
        personalProfileId
            ? !sessionDesignOptIn &&
              z.uuid().safeParse(grantId).success &&
              RecognitionPersonalWalletDidValidator.safeParse(subject).success
            : !personalSendInChat
    );

const codeSchema = z.object({ request: pendingSchema, approval: approvalSchema });

export type RecognitionPendingAuthorization = z.infer<typeof pendingSchema>;
export type RecognitionOAuthApproval = z.infer<typeof approvalSchema>;

type RecognitionConsentDecision = {
    approve: () => Promise<RecognitionOAuthApproval>;
    /** Roll back a grant created by this consent. An existing pilot grant has no rollback. */
    revoke?: (grantId: string) => Promise<void>;
};

export class RecognitionConsentRestartError extends Error {
    constructor(
        reason:
            | 'ticket_consumption_unconfirmed'
            | 'grant_creation_failed'
            | 'code_storage_failed'
            | 'consent_cleanup_failed'
    ) {
        super(reason);
        this.name = 'RecognitionConsentRestartError';
    }
}

export type RecognitionOAuthServerOptions = RecognitionOAuthUrls & {
    signer: RecognitionOAuthSigner;
    kv: OAuthKv;
    cimd: CimdResolver;
    clientMetadataOrigins?: readonly string[];
    allowPersonalSendInChat?: (clientId: string, subject: string, profileId: string) => boolean;
    now?: () => Date;
};

export type RecognitionOAuthServer = {
    app: Express;
    getPendingRequest: (ticket: string) => Promise<RecognitionPendingAuthorization | null>;
    completeConsent: (
        ticket: string,
        prepareDecision: (
            request: RecognitionPendingAuthorization
        ) => Promise<RecognitionConsentDecision | null>
    ) => Promise<{ redirectUrl: string } | null>;
    resolveClient: (clientId: string) => Promise<CimdClient | null>;
};

const allowsRedirect = (client: CimdClient, redirectUri: string): boolean => {
    const allowedCallback = (uri: string): URL | null => {
        try {
            const url = new URL(uri);
            if (
                url.username ||
                url.password ||
                uri.includes('#') ||
                OAUTH_RESPONSE_PARAMS.some(name => url.searchParams.has(name))
            ) {
                return null;
            }
            return url.protocol === 'https:' || isLoopbackRedirect(uri) ? url : null;
        } catch {
            return null;
        }
    };

    const requested = allowedCallback(redirectUri);
    if (!requested) return false;
    if (client.redirect_uris.includes(redirectUri)) return true;
    if (!isLoopbackRedirect(redirectUri)) return false;

    requested.port = '';
    return client.redirect_uris.some(uri => {
        const registered = allowedCallback(uri);
        if (!registered || !isLoopbackRedirect(uri)) return false;
        registered.port = '';
        return registered.href === requested.href;
    });
};

const respond = (
    request: Pick<RecognitionPendingAuthorization, 'redirectUri' | 'state'>,
    issuerUrl: string,
    result: { code: string } | { error: string }
): string => {
    const url = new URL(request.redirectUri);
    url.searchParams.set('iss', issuerUrl);
    if (request.state !== undefined) url.searchParams.set('state', request.state);
    if ('code' in result) url.searchParams.set('code', result.code);
    else url.searchParams.set('error', result.error);
    return url.href;
};

const safeRoute =
    (handler: (request: Request, response: Response) => Promise<unknown>): RequestHandler =>
    (request, response) => {
        void handler(request, response).catch(() => {
            if (!response.headersSent) {
                response.status(503).json({ error: 'temporarily_unavailable' });
            }
        });
    };

/** A scoped Recognition issuer for CIMD clients with LearnCard-authenticated consent. */
export const createRecognitionOAuthServer = (
    options: RecognitionOAuthServerOptions
): RecognitionOAuthServer => {
    const { issuerUrl, resourceUrl, consentUrl } = validateRecognitionOAuthUrls(options);
    const { signer, kv, cimd, allowPersonalSendInChat, now = () => new Date() } = options;
    const issuerOrigin = new URL(issuerUrl).origin;
    const resourceOrigin = new URL(resourceUrl).origin;
    const trustedOrigins = validateRecognitionCimdOrigins(
        options.clientMetadataOrigins ?? DEFAULT_RECOGNITION_CIMD_ORIGINS
    );
    const storeKey = (
        type: 'request' | 'code' | 'refresh' | 'spent-refresh',
        value: string
    ): string => 'recognition-oauth:' + issuerUrl + ':' + type + ':' + value;
    const nowSeconds = (): number => Math.floor(now().getTime() / 1000);
    const metadata = {
        issuer: issuerUrl,
        authorization_endpoint: issuerOrigin + RECOGNITION_OAUTH_AUTHORIZE_PATH,
        token_endpoint: issuerOrigin + RECOGNITION_OAUTH_TOKEN_PATH,
        jwks_uri: issuerOrigin + RECOGNITION_OAUTH_JWKS_PATH,
        scopes_supported: [RECOGNITION_OAUTH_SCOPE],
        response_types_supported: ['code'],
        grant_types_supported: allowPersonalSendInChat
            ? ['authorization_code', 'refresh_token']
            : ['authorization_code'],
        ...(allowPersonalSendInChat && {
            revocation_endpoint: issuerOrigin + RECOGNITION_OAUTH_REVOCATION_PATH,
            revocation_endpoint_auth_methods_supported: ['none'],
        }),
        token_endpoint_auth_methods_supported: ['none'],
        code_challenge_methods_supported: ['S256'],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
    };

    const resolveClient: RecognitionOAuthServer['resolveClient'] = async clientId => {
        if (clientId.length > 2048 || cimdUrlProblem(clientId)) return null;
        const clientUrl = new URL(clientId);
        if (
            !trustedOrigins.has(clientUrl.origin) ||
            clientUrl.origin === issuerOrigin ||
            clientUrl.origin === resourceOrigin
        ) {
            return null;
        }
        try {
            const client = await cimd.resolve(clientId);
            return client.client_id === clientId && client.token_endpoint_auth_method === 'none'
                ? client
                : null;
        } catch (error) {
            if (error instanceof CimdError && error.kind === 'terminal') return null;
            throw error;
        }
    };

    const getPendingRequest: RecognitionOAuthServer['getPendingRequest'] = async ticket => {
        if (!isOneTimeValue(ticket)) return null;
        const record = await kv.get(storeKey('request', ticket));
        return record === null ? null : pendingSchema.parse(JSON.parse(record));
    };

    const completeConsent: RecognitionOAuthServer['completeConsent'] = async (
        ticket,
        prepareDecision
    ) => {
        const request = await getPendingRequest(ticket);
        if (!request) return null;

        // Selection checks are read-only and can fail without spending the ticket.
        const decision = await prepareDecision(request);
        const requestKey = storeKey('request', ticket);
        try {
            if ((await kv.take(requestKey)) === null) return null;
        } catch (error) {
            if ((await kv.get(requestKey).catch(() => null)) === null) {
                throw new RecognitionConsentRestartError('ticket_consumption_unconfirmed');
            }
            throw error;
        }
        if (!decision) {
            return { redirectUrl: respond(request, issuerUrl, { error: 'access_denied' }) };
        }

        const code = createCodeVerifier();
        const redirectUrl = respond(request, issuerUrl, { code });
        const approval = await decision.approve().catch(() => {
            throw new RecognitionConsentRestartError('grant_creation_failed');
        });
        const codeKey = storeKey('code', code);
        let codeRecord: string | undefined;
        try {
            const verifiedApproval = approvalSchema.parse(approval);
            if (verifiedApproval.personalSendInChat) {
                const grant = await readPersonalSendGrant(
                    kv,
                    verifiedApproval.grantId,
                    nowSeconds()
                );
                if (
                    !grant ||
                    grant.clientId !== request.clientId ||
                    grant.subject !== verifiedApproval.subject ||
                    grant.profileId !== verifiedApproval.personalProfileId ||
                    !allowPersonalSendInChat?.(grant.clientId, grant.subject, grant.profileId)
                ) {
                    throw new Error('Invalid Recognition personal send consent');
                }
            }
            codeRecord = JSON.stringify({ request, approval: verifiedApproval });
            if (await kv.setIfAbsent(codeKey, codeRecord, CODE_TTL_SECONDS)) {
                return { redirectUrl };
            }
        } catch {
            // A lost Redis reply can leave behind a code even when the write appears to fail.
            // Revoke the grant regardless of whether Redis can confirm or remove that code.
        }
        const cleanup = await Promise.allSettled([
            decision.revoke?.(approval.grantId),
            (async () => {
                if (codeRecord && (await kv.get(codeKey)) === codeRecord) {
                    await kv.delete(codeKey);
                }
            })(),
        ]);
        throw new RecognitionConsentRestartError(
            cleanup.some(result => result.status === 'rejected')
                ? 'consent_cleanup_failed'
                : 'code_storage_failed'
        );
    };

    const authorize = async (req: Request, res: Response): Promise<unknown> => {
        const query = req.query;
        const { client_id: clientId, redirect_uri: redirectUri, state } = query;
        if (typeof clientId !== 'string' || typeof redirectUri !== 'string') {
            return res.status(400).json({ error: 'invalid_request' });
        }
        const client = await resolveClient(clientId);
        if (!client) return res.status(400).json({ error: 'invalid_client' });
        if (!allowsRedirect(client, redirectUri)) {
            return res.status(400).json({ error: 'invalid_request' });
        }
        if (state !== undefined && (typeof state !== 'string' || state.length > 1024)) {
            return res.status(400).json({ error: 'invalid_request' });
        }
        const returnError = (error: string) =>
            res.redirect(303, respond({ redirectUri, state }, issuerUrl, { error }));

        if (query.response_type !== 'code') return returnError('unsupported_response_type');
        if (query.resource !== resourceUrl) return returnError('invalid_target');
        if (query.scope !== undefined && query.scope !== RECOGNITION_OAUTH_SCOPE) {
            return returnError('invalid_scope');
        }
        const codeChallenge = query.code_challenge;
        if (
            query.code_challenge_method !== 'S256' ||
            typeof codeChallenge !== 'string' ||
            !isOneTimeValue(codeChallenge)
        ) {
            return returnError('invalid_request');
        }

        const ticket = createCodeVerifier();
        const pending: RecognitionPendingAuthorization = {
            clientId,
            clientName: client.client_name ?? new URL(clientId).hostname,
            redirectUri,
            resource: resourceUrl,
            scope: RECOGNITION_OAUTH_SCOPE,
            codeChallenge,
            state,
        };
        if (
            !(await kv.setIfAbsent(
                storeKey('request', ticket),
                JSON.stringify(pending),
                REQUEST_TTL_SECONDS
            ))
        ) {
            throw new Error('Recognition OAuth request already exists');
        }
        const destination = new URL(consentUrl);
        destination.searchParams.set('request', ticket);
        return res.redirect(303, destination.href);
    };

    const personalSendGrant = async (grantId: string, clientId: string) => {
        const grant = await readPersonalSendGrant(kv, grantId, nowSeconds());
        if (
            grant?.clientId === clientId &&
            allowPersonalSendInChat?.(clientId, grant.subject, grant.profileId)
        ) {
            return grant;
        }
        return undefined;
    };

    // Bind the opaque refresh token to the original resource and public client without storing it.
    const refreshFingerprint = (clientId: string, refreshToken: string): string =>
        createHash('sha256')
            .update(JSON.stringify([clientId, resourceUrl, refreshToken]))
            .digest('hex');

    const issueTokens = async (
        res: Response,
        clientId: string,
        approval: RecognitionOAuthApproval,
        grant?: RecognitionPersonalSendGrant,
        rotatedFingerprint?: string
    ): Promise<unknown> => {
        const issuedAt = nowSeconds();
        const expiresAt = Math.min(issuedAt + ACCESS_TTL_SECONDS, grant?.expiresAt ?? Infinity);
        if (expiresAt <= issuedAt) return res.status(400).json({ error: 'invalid_grant' });

        const accessToken = await signer.signJwt(
            {
                iss: issuerUrl,
                aud: resourceUrl,
                sub: approval.subject,
                client_id: clientId,
                grant_id: approval.grantId,
                ...(approval.personalProfileId && {
                    personal_profile_id: approval.personalProfileId,
                }),
                ...(approval.sessionDesignOptIn && { session_design_opt_in: true }),
                ...(grant && { personal_send_in_chat: true }),
                ...(grant?.templatesEnabled && { personal_templates_enabled: true }),
                scope: RECOGNITION_OAUTH_SCOPE,
                iat: issuedAt,
                exp: expiresAt,
                jti: randomUUID(),
            },
            'at+jwt'
        );

        let refreshToken: string | undefined;
        if (grant) {
            const remaining = grant.expiresAt - nowSeconds();
            if (remaining <= 0 || !(await personalSendGrant(grant.grantId, clientId))) {
                return res.status(400).json({ error: 'invalid_grant' });
            }
            refreshToken = createCodeVerifier();
            const refreshKey = storeKey('refresh', refreshFingerprint(clientId, refreshToken));
            if (!(await kv.setIfAbsent(refreshKey, grant.grantId, remaining))) {
                throw new Error('Recognition OAuth refresh token already exists');
            }

            // Sign and store the replacement before committing rotation. Only the
            // request that marks the old token spent may return a token response.
            if (
                rotatedFingerprint &&
                !(await kv.setIfAbsent(
                    storeKey('spent-refresh', rotatedFingerprint),
                    '1',
                    remaining
                ))
            ) {
                await revokePersonalSendGrant(kv, grant.grantId);
                return res.status(400).json({ error: 'invalid_grant' });
            }
        }

        return res.json({
            access_token: accessToken,
            token_type: 'Bearer',
            scope: RECOGNITION_OAUTH_SCOPE,
            expires_in: expiresAt - issuedAt,
            ...(refreshToken && { refresh_token: refreshToken }),
        });
    };

    const refresh = async (body: Record<string, unknown>, res: Response): Promise<unknown> => {
        if (!allowPersonalSendInChat) {
            return res.status(400).json({ error: 'unsupported_grant_type' });
        }
        if (body.resource !== undefined && body.resource !== resourceUrl) {
            return res.status(400).json({ error: 'invalid_target' });
        }
        if (body.scope !== undefined && body.scope !== RECOGNITION_OAUTH_SCOPE) {
            return res.status(400).json({ error: 'invalid_scope' });
        }
        const { refresh_token: refreshToken, client_id: clientId } = body;
        if (
            typeof refreshToken !== 'string' ||
            !isOneTimeValue(refreshToken) ||
            typeof clientId !== 'string' ||
            !clientId ||
            clientId.length > 2048
        ) {
            return res.status(400).json({ error: 'invalid_request' });
        }

        const fingerprint = refreshFingerprint(clientId, refreshToken);
        const grantId = await kv.get(storeKey('refresh', fingerprint));
        const grant = grantId ? await personalSendGrant(grantId, clientId) : undefined;
        const remaining = grant ? grant.expiresAt - nowSeconds() : 0;
        if (!grant || remaining <= 0) return res.status(400).json({ error: 'invalid_grant' });

        // Keep the original hash linked to the grant so replay closes the entire token family.
        if (await kv.get(storeKey('spent-refresh', fingerprint))) {
            await revokePersonalSendGrant(kv, grant.grantId);
            return res.status(400).json({ error: 'invalid_grant' });
        }
        return issueTokens(
            res,
            clientId,
            {
                grantId: grant.grantId,
                subject: grant.subject,
                personalProfileId: grant.profileId,
                personalSendInChat: true,
            },
            grant,
            fingerprint
        );
    };

    const revoke = async (req: Request, res: Response): Promise<unknown> => {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (hasUnsupportedClientAuthentication(req, body)) {
            return res.status(400).json({ error: 'invalid_client' });
        }
        const { token, client_id: clientId } = body;
        if (
            typeof token !== 'string' ||
            !token ||
            typeof clientId !== 'string' ||
            !clientId ||
            clientId.length > 2048
        ) {
            return res.status(400).json({ error: 'invalid_request' });
        }
        if (isOneTimeValue(token)) {
            const key = storeKey('refresh', refreshFingerprint(clientId, token));
            const grantId = await kv.get(key);
            const grant = grantId
                ? await readPersonalSendGrant(kv, grantId, nowSeconds())
                : undefined;
            if (grant?.clientId === clientId) await revokePersonalSendGrant(kv, grant.grantId);
        }
        return res.status(200).end();
    };

    const exchange = async (req: Request, res: Response): Promise<unknown> => {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (hasUnsupportedClientAuthentication(req, body)) {
            return res.status(400).json({ error: 'invalid_client' });
        }
        if (body.grant_type === 'refresh_token') return refresh(body, res);
        if (body.grant_type !== 'authorization_code') {
            return res.status(400).json({ error: 'unsupported_grant_type' });
        }
        if (body.resource !== resourceUrl) return res.status(400).json({ error: 'invalid_target' });

        const {
            code,
            client_id: clientId,
            code_verifier: verifier,
            redirect_uri: redirectUri,
        } = body;
        if (
            typeof code !== 'string' ||
            !isOneTimeValue(code) ||
            typeof clientId !== 'string' ||
            typeof redirectUri !== 'string' ||
            typeof verifier !== 'string' ||
            !isPkceVerifier(verifier)
        ) {
            return res.status(400).json({ error: 'invalid_request' });
        }

        const codeRecord = await kv.take(storeKey('code', code));
        if (codeRecord === null) return res.status(400).json({ error: 'invalid_grant' });
        const { request, approval } = codeSchema.parse(JSON.parse(codeRecord));
        if (
            request.clientId !== clientId ||
            request.redirectUri !== redirectUri ||
            request.resource !== resourceUrl ||
            !verifyPkceS256(verifier, request.codeChallenge)
        ) {
            return res.status(400).json({ error: 'invalid_grant' });
        }

        if (approval.personalSendInChat) {
            const grant = await personalSendGrant(approval.grantId, request.clientId);
            if (
                !grant ||
                grant.subject !== approval.subject ||
                grant.profileId !== approval.personalProfileId
            ) {
                return res.status(400).json({ error: 'invalid_grant' });
            }
            return issueTokens(res, request.clientId, approval, grant);
        }
        return issueTokens(res, request.clientId, approval);
    };

    const app = express();
    app.disable('x-powered-by');
    const rateLimit = createOAuthHttpRateLimiter();
    const noStore: RequestHandler = (_req, res, next) => {
        res.set({
            'Cache-Control': 'no-store',
            Pragma: 'no-cache',
            'Referrer-Policy': 'no-referrer',
        });
        next();
    };

    app.get(RECOGNITION_OAUTH_METADATA_PATH, (_req, res) => res.json(metadata));
    app.get(
        RECOGNITION_OAUTH_JWKS_PATH,
        safeRoute(async (_req, res) => res.json(await signer.jwks()))
    );
    app.get(RECOGNITION_OAUTH_AUTHORIZE_PATH, noStore, rateLimit, safeRoute(authorize));
    app.post(
        RECOGNITION_OAUTH_TOKEN_PATH,
        noStore,
        rateLimit,
        express.urlencoded({ extended: false, limit: '8kb' }),
        safeRoute(exchange)
    );
    if (allowPersonalSendInChat) {
        app.post(
            RECOGNITION_OAUTH_REVOCATION_PATH,
            noStore,
            rateLimit,
            express.urlencoded({ extended: false, limit: '8kb' }),
            safeRoute(revoke)
        );
    }
    app.use((_error: unknown, _request: Request, res: Response, _next: express.NextFunction) => {
        res.status(400).json({ error: 'invalid_request' });
    });

    return { app, getPendingRequest, completeConsent, resolveClient };
};
