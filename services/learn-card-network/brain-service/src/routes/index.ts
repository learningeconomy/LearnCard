import { logSendDenial, type SendDenialReason } from '@helpers/send-denial-diagnostics';
import { environment, getRecognitionOAuthRuntimeEnvironment } from '@environment';
import http from 'node:http';

import { initTRPC, TRPCError } from '@trpc/server';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { CreateAWSLambdaContextOptions } from '@trpc/server/adapters/aws-lambda';
import { NodeHTTPCreateContextFnOptions } from '@trpc/server/adapters/node-http';
import { CreateFastifyContextOptions } from '@trpc/server/adapters/fastify';
import { OpenApiMeta } from 'trpc-to-openapi';
import jwtDecode from 'jwt-decode';
import * as Sentry from '@sentry/serverless';
import {
    ACT_AS_HEADER,
    AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX,
    CONTRACT_APPROVAL_REQUIRED,
    RECOGNITION_AUTHOR_GRANT_HEADER,
    RECOGNITION_DRAFT_GRANT_HEADER,
    RECOGNITION_FRIDAY_RUN_HEADER,
    RECOGNITION_SESSION_DESIGN_GRANT_HEADER,
} from '@learncard/types';
import { ContactMethodType } from '@learncard/types';
import { MAX_SHARE_LINK_REQUEST_BYTES, utf8ByteLength } from '@learncard/types';

import { RegExpTransformer } from '@learncard/helpers';
import { resolveTenantFromRequest, type ResolvedTenant } from '@learncard/email-templates';

import { getProfileByDid, getProfileByProfileId } from '@accesslayer/profile/read';
import {
    isProfileManaged,
    getProfilesThatManageAProfile,
} from '@accesslayer/profile/relationships/read';
import { getDidWeb } from '@helpers/did.helpers';
import { getEmptyLearnCard, isServersDidWebDID } from '@helpers/learnCard.helpers';
import { isServiceProfileExemptFromGuardianship } from '@helpers/profile.helpers';
import { invalidateChallengeForDid, isChallengeValidForDid } from '@cache/challenges';
import { ProfileType } from 'types/profile';
import { getProfileManagerById } from '@accesslayer/profile-manager/read';
import { isAuthGrantChallengeValidForDID } from '@accesslayer/auth-grant/read';
import {
    completeDelegateGrantAudit,
    createDelegateGrantAudit,
} from '@accesslayer/delegate-grant-audit/create';
import { AUTH_GRANT_FULL_ACCESS_SCOPE, AUTH_GRANT_NO_ACCESS_SCOPE } from 'src/constants/auth-grant';
import { userHasRequiredScopes } from '@helpers/auth-grant.helpers';
import { getContactMethodById } from '@accesslayer/contact-method/read';
import { VC } from '@learncard/types';
import { CONTACT_METHOD_SESSION_PREFIX } from '@helpers/contact-method.helpers';
import {
    readDelegatePresentation,
    type DelegatePresentation,
} from '@helpers/delegate-auth-presentation.helpers';
import {
    delegateAuditRecord,
    delegateResultRef,
    isDelegateUser,
    resolveDelegateRequest,
} from '@helpers/delegate-auth-request.helpers';
import {
    getRecognitionDraftTemplateIds,
    getRecognitionSessionDesignScope,
    isRecognitionAuthorScope,
    RECOGNITION_AUTHOR_GRANT_PREFIX,
    RECOGNITION_DRAFT_GRANT_PREFIX,
    RECOGNITION_SESSION_DESIGN_GRANT_PREFIX,
    RECOGNITION_STAGING_OPT_IN_SESSION_DESIGN_GRANT_PREFIX,
} from 'src/recognition/grants';
import { verifyRecognitionFridayRun } from 'src/recognition/fridayRun';
import {
    RECOGNITION_BROKER_PREFIX,
    RECOGNITION_OAUTH_GRANT_CHALLENGE_PREFIX,
    resolveRecognitionBrokerGrant,
} from 'src/recognition/oauth/bindings';
import {
    RECOGNITION_SESSION_BROKER_PREFIX,
    readRecognitionSessionBrokerSubject,
} from 'src/recognition/oauth/sessionDesignBroker';
import {
    readRecognitionPersonalSendAssertion,
    RECOGNITION_PERSONAL_SEND_HEADER,
    type RecognitionPersonalSendAssertion,
} from 'src/recognition/oauth/personalSendBroker';
import {
    getConfiguredSessionDesignGrantId,
    readSessionDesignGrant,
} from 'src/recognition/sessionDesignPolicy';

export type DidAuthVP = {
    iss: string;
    vp: {
        '@context': string[];
        type: string[];
        holder: string;
        verifiableCredential?: VC[];
    };
    nonce?: string;
};

export type Context = {
    /** Server-provided request ID, never derived from a client header. */
    requestId?: string;
    sendAuthFailure?: SendDenialReason;
    user?: {
        did: string;
        isChallengeValid: boolean;
        /** The VP holder equals the signing identity after JWS verification. */
        isHolderVerified?: boolean;
        scope?: string;
        isAuthGrant?: boolean;
        actAsPolicy?: string;
        onBehalfOf?: string;
        /**
         * Set only by the delegate boundary: the request is made by `actorDid` under the grant
         * `grantId` and runs as that grant's owner profile.
         */
        delegate?: { actorDid: string; grantId: string; ownerProfileId: string };
    };
    recognitionDraftGrant?: {
        id: string;
        profileId: string;
        templateIds: ReadonlySet<string>;
        subject?: string;
    };
    recognitionFridayRunHeaders?: readonly unknown[];
    /** A draft grant alone never authorizes automatic Friday approvals. */
    recognitionFridayRunVerified?: boolean;
    recognitionAuthorGrant?: { id: string; profileId: string };
    recognitionSessionDesignGrant?: { id: string; profileId: string; learnerDid?: string };
    recognitionPersonalSend?: RecognitionPersonalSendAssertion;
    actAs?: string;
    contactMethod?: ContactMethodType;
    /**
     * Set only for a bearer token that carries the delegate challenge prefix, with the
     * presentation only when the token verifies. Such a request never has `user`.
     */
    delegateRequest?: { presentation?: DelegatePresentation };
    domain: string;
    tenant: ResolvedTenant;
    _guardianApprovalToken?: string;
    /**
     * Caller IP, when the transport exposes one. Used to scope abuse limits on
     * pre-auth routes, where there is no DID to key a limit on. Best-effort:
     * absent for transports without a request context (e.g. direct in-process
     * callers), so treat `undefined` as "unknown caller", not "trusted".
     */
    sourceIp?: string;
};

export type RequiredScope = { requiredScope?: string };

export type RouteMetadata = OpenApiMeta & RequiredScope;

/**
 * HCP routes throw a TRPCError carrying the HCP Core error (`{ type, detail }`,
 * Draft 3 §5.5) as `hcp`; it is surfaced as `data.hcp`. Other routes are unchanged.
 */
const hcpErrorData = (error: TRPCError): { hcp?: { type: string; detail: string } } =>
    'hcp' in error && typeof error.hcp === 'object' && error.hcp !== null
        ? { hcp: error.hcp as { type: string; detail: string } }
        : {};

export const t = initTRPC
    .context<Context>()
    .meta<RouteMetadata>()
    .create({
        transformer: {
            input: RegExpTransformer,
            output: { serialize: o => o, deserialize: o => o },
        },
        errorFormatter: ({ shape, error }) => ({
            ...shape,
            data: {
                ...shape.data,
                reason:
                    error.cause &&
                    'code' in error.cause &&
                    error.cause.code === CONTRACT_APPROVAL_REQUIRED
                        ? CONTRACT_APPROVAL_REQUIRED
                        : undefined,
                ...hcpErrorData(error),
            },
        }),
    });

const createContextInternal = async (
    options:
        | CreateAWSLambdaContextOptions<APIGatewayProxyEventV2>
        | CreateFastifyContextOptions
        | NodeHTTPCreateContextFnOptions<http.IncomingMessage, http.ServerResponse>
        | { req: { headers: Map<string, string> } }
): Promise<Context> => {
    const event = 'event' in options ? options.event : options.req;
    const headerEntries =
        event.headers instanceof Map
            ? Array.from(event.headers as Map<string, string>)
            : Object.entries(event.headers);
    const rawActAs = headerEntries.find(
        ([name]) => name.toLowerCase() === ACT_AS_HEADER.toLowerCase()
    )?.[1];
    const actAs = Array.isArray(rawActAs) ? rawActAs.join(',') : rawActAs;
    const authHeader =
        event.headers instanceof Map
            ? (event.headers as Map<string, string>).get('authorization')
            : event.headers.authorization;
    const _guardianApprovalToken =
        event.headers instanceof Map
            ? (event.headers as Map<string, string>).get('x-guardian-approval')
            : (event.headers as Record<string, string | undefined>)['x-guardian-approval'];
    const domainName = 'requestContext' in event ? event.requestContext.domainName : '';

    const _domain =
        !domainName || environment.IS_OFFLINE
            ? `localhost%3A${environment.PORT || 3000}`
            : domainName.replace(/:/g, '%3A');

    const domain = environment.DOMAIN_NAME || _domain;

    // API Gateway v2 puts the caller IP on requestContext.http.sourceIp. Other
    // transports (Fastify/NodeHTTP/in-process) may not carry one at all.
    const sourceIp =
        'requestContext' in event
            ? (event.requestContext as { http?: { sourceIp?: string } }).http?.sourceIp
            : undefined;

    // Resolve tenant from request headers (X-Tenant-Id → Origin → env → default)
    const rawHeaders =
        'event' in options
            ? (options.event.headers as Record<string, string | undefined>)
            : event.headers instanceof Map
              ? Object.fromEntries(event.headers as Map<string, string>)
              : (event.headers as Record<string, string | string[] | undefined>);

    const tenant = resolveTenantFromRequest(
        rawHeaders as Record<string, string | string[] | undefined>
    );

    const personalSendHeaders = headerEntries.filter(
        ([name]) => name.toLowerCase() === RECOGNITION_PERSONAL_SEND_HEADER
    );
    if (personalSendHeaders.length) {
        const context = { domain, tenant, sourceIp };
        if (personalSendHeaders.length !== 1 || authHeader || actAs) return context;
        const recognitionPersonalSend = readRecognitionPersonalSendAssertion(
            personalSendHeaders[0]?.[1]
        );
        return { ...context, recognitionPersonalSend };
    }

    if (authHeader && authHeader.split(' ').length === 2) {
        const [scheme, jwt] = authHeader.split(' ');

        if (scheme === 'Bearer' && jwt) {
            if (jwt.startsWith(RECOGNITION_SESSION_BROKER_PREFIX)) {
                const context = { domain, tenant, sourceIp };
                const grantId = getConfiguredSessionDesignGrantId();
                const expectedGrant = headerEntries.find(
                    ([name]) =>
                        name.toLowerCase() === RECOGNITION_SESSION_DESIGN_GRANT_HEADER.toLowerCase()
                )?.[1];
                if (actAs || !grantId || expectedGrant !== grantId) return context;
                const { RECOGNITION_PILOT_CLIENT_ID: clientId } =
                    getRecognitionOAuthRuntimeEnvironment();
                if (!clientId) return context;
                const learnerDid = readRecognitionSessionBrokerSubject(jwt, grantId, clientId);
                if (!learnerDid) return context;
                const grant = await readSessionDesignGrant(grantId, learnerDid);
                if (grant?.mode !== 'staging-opt-in') return context;
                return {
                    ...context,
                    recognitionSessionDesignGrant: {
                        id: grant.id,
                        profileId: grant.provider.profileId,
                        learnerDid,
                    },
                };
            }

            if (jwt.startsWith(RECOGNITION_BROKER_PREFIX)) {
                const expectedGrant = headerEntries.find(
                    ([name]) => name.toLowerCase() === RECOGNITION_DRAFT_GRANT_HEADER.toLowerCase()
                )?.[1];
                const recognitionDraftGrant = actAs
                    ? undefined
                    : await resolveRecognitionBrokerGrant(jwt, domain, expectedGrant);
                return { domain, tenant, sourceIp, recognitionDraftGrant };
            }

            // The delegate prefix decides, valid or not. A delegate token is
            // never resolved through the legacy grant check or the cached-challenge check below,
            // a refused one has nothing to fall back to, and no per-user input is carried along.
            const delegate = await readDelegatePresentation(jwt);

            if (delegate.isDelegateToken) {
                return {
                    delegateRequest: { presentation: delegate.presentation },
                    domain,
                    tenant,
                    sourceIp,
                };
            }

            const learnCard = await getEmptyLearnCard();

            const result = await learnCard.invoke.verifyPresentation(jwt, { proofFormat: 'jwt' });

            if (
                result.warnings.length === 0 &&
                result.errors.length === 0 &&
                result.checks.includes('JWS')
            ) {
                const decodedJwt = jwtDecode<DidAuthVP>(jwt);

                const did = decodedJwt.vp?.holder;
                const challenge = decodedJwt.nonce;
                if (typeof did !== 'string' || !did) return { domain, tenant, sourceIp };

                // DIDKit verifies the JWT issuer and can replace the embedded VP holder with it.
                const isHolderVerified = decodedJwt.iss === did;

                if (!challenge)
                    return {
                        user: { did, isChallengeValid: false, scope: AUTH_GRANT_NO_ACCESS_SCOPE },
                        actAs,
                        domain,
                        tenant,
                        sourceIp,
                    };

                let isChallengeValid = false;
                let scope = AUTH_GRANT_FULL_ACCESS_SCOPE;
                let isAuthGrant = false;
                let actAsPolicy: string | undefined;

                if (typeof challenge !== 'string') return { domain, tenant, sourceIp };

                // These grants are usable exclusively through their Recognition OAuth boundaries.
                if (
                    challenge.startsWith(RECOGNITION_OAUTH_GRANT_CHALLENGE_PREFIX) ||
                    challenge.startsWith(RECOGNITION_STAGING_OPT_IN_SESSION_DESIGN_GRANT_PREFIX)
                ) {
                    return { domain, tenant, sourceIp };
                }

                // A Recognition nonce stays on this path even if its grant was revoked or expired.
                const isRecognitionAuthor = challenge.startsWith(RECOGNITION_AUTHOR_GRANT_PREFIX);
                const isSessionDesign = challenge.startsWith(
                    RECOGNITION_SESSION_DESIGN_GRANT_PREFIX
                );
                if (
                    isRecognitionAuthor ||
                    isSessionDesign ||
                    challenge.startsWith(RECOGNITION_DRAFT_GRANT_PREFIX)
                ) {
                    const context = { domain, tenant, sourceIp };
                    if (!isHolderVerified || actAs) return context;

                    const grant = await isAuthGrantChallengeValidForDID(challenge, did);
                    const grantHeader = isRecognitionAuthor
                        ? RECOGNITION_AUTHOR_GRANT_HEADER
                        : isSessionDesign
                          ? RECOGNITION_SESSION_DESIGN_GRANT_HEADER
                          : RECOGNITION_DRAFT_GRANT_HEADER;
                    // Recognition MCP sets this header. Direct Brain clients may use the grant token alone.
                    const expectedGrantId = headerEntries.find(
                        ([name]) => name.toLowerCase() === grantHeader.toLowerCase()
                    )?.[1];
                    if (
                        !grant.isChallengeValid ||
                        !grant.id ||
                        !grant.profileId ||
                        (expectedGrantId !== undefined && expectedGrantId !== grant.id) ||
                        grant.actAs ||
                        did !== getDidWeb(domain, grant.profileId)
                    ) {
                        return context;
                    }

                    // Legacy procedures require ctx.user. Recognition grants use a separate context.
                    if (isSessionDesign) {
                        return getRecognitionSessionDesignScope(grant.scope)
                            ? {
                                  ...context,
                                  recognitionSessionDesignGrant: {
                                      id: grant.id,
                                      profileId: grant.profileId,
                                  },
                              }
                            : context;
                    }
                    if (isRecognitionAuthor) {
                        return isRecognitionAuthorScope(grant.scope)
                            ? {
                                  ...context,
                                  recognitionAuthorGrant: {
                                      id: grant.id,
                                      profileId: grant.profileId,
                                  },
                              }
                            : context;
                    }
                    const templateIds = getRecognitionDraftTemplateIds(grant.scope);
                    if (!templateIds) return context;

                    const runHeaders = headerEntries
                        .filter(([name]) => name.toLowerCase() === RECOGNITION_FRIDAY_RUN_HEADER)
                        .map(([, value]) => value);
                    return {
                        ...context,
                        recognitionDraftGrant: {
                            id: grant.id,
                            profileId: grant.profileId,
                            templateIds,
                        },
                        ...(runHeaders.length && {
                            recognitionFridayRunHeaders: runHeaders,
                        }),
                    };
                }

                // If the user is using a provisional auth token for a contact method:
                if (challenge?.includes(CONTACT_METHOD_SESSION_PREFIX)) {
                    if (isServersDidWebDID(did)) {
                        const contactMethodId = challenge.split(':')[1];
                        if (!contactMethodId) throw new TRPCError({ code: 'NOT_FOUND' });

                        const contactMethod = await getContactMethodById(contactMethodId);
                        if (!contactMethod) throw new TRPCError({ code: 'NOT_FOUND' });
                        return {
                            contactMethod,
                            actAs,
                            domain,
                            tenant,
                            sourceIp,
                        };
                    }
                    // If the user is using a real auth grant i.e. an API Token.
                } else if (challenge?.includes(AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX)) {
                    const {
                        isChallengeValid: _isChallengeValid,
                        scope: _scope,
                        actAs: policy,
                    } = await isAuthGrantChallengeValidForDID(challenge, did);

                    isAuthGrant = true;
                    actAsPolicy = policy;
                    isChallengeValid = _isChallengeValid;
                    scope = _scope;
                    // If the user is using a real challenge signed by their private key.
                } else {
                    const cacheResponse = await isChallengeValidForDid(did, challenge);
                    await invalidateChallengeForDid(did, challenge);
                    isChallengeValid = Boolean(cacheResponse);
                    scope = AUTH_GRANT_FULL_ACCESS_SCOPE;
                }

                if (isChallengeValid && isHolderVerified) Sentry.setUser({ id: did });

                return {
                    user: {
                        did,
                        isChallengeValid,
                        isHolderVerified,
                        scope,
                        isAuthGrant,
                        actAsPolicy,
                    },
                    actAs,
                    domain,
                    tenant,
                    _guardianApprovalToken,
                    sourceIp,
                };
            }
            return {
                domain,
                tenant,
                _guardianApprovalToken,
                sourceIp,
                actAs,
                sendAuthFailure: 'invalid_presentation',
            };
        }
    }

    return { domain, tenant, _guardianApprovalToken, sourceIp, actAs };
};

/** Preserve trusted transport correlation independently of authentication outcome. */
export const createContext = async (
    options: Parameters<typeof createContextInternal>[0]
): Promise<Context> => {
    const event = 'event' in options ? options.event : options.req;
    const requestId =
        'requestContext' in event
            ? event.requestContext.requestId
            : (event as { lcRequestId?: string }).lcRequestId;
    try {
        const context = await createContextInternal(options);
        const headers = event.headers;
        const authorization =
            headers instanceof Map
                ? (headers as Map<string, string>).get('authorization')
                : (headers as Record<string, string | undefined>).authorization;
        return {
            ...context,
            ...(requestId !== undefined && { requestId }),
            ...(!context.user &&
                authorization && {
                    sendAuthFailure: context.sendAuthFailure ?? ('authentication_failed' as const),
                }),
        };
    } catch (error) {
        // Context creation can fail before the tRPC error handler runs. Do not
        // include exception text: SDK errors can contain request data.
        const operationPath =
            'rawPath' in event
                ? event.rawPath
                : 'url' in event
                  ? event.url?.split('?')[0]
                  : undefined;
        const sendInTrpcBatch =
            operationPath?.startsWith('/trpc/') &&
            operationPath
                .slice('/trpc/'.length)
                .replace(/%2c/gi, ',')
                .split(',')
                .includes('boost.send');
        if (operationPath === '/api/send' || operationPath === '/send' || sendInTrpcBatch) {
            logSendDenial({ reason: 'context_error', requestId });
        }
        throw error;
    }
};

const sentryTransactionNameMiddleware = t.middleware(({ ctx, next, path }) => {
    Sentry.configureScope(scope => {
        scope.setTransactionName(`trpc-${path}`);
    });
    return next({ ctx });
});

// Sentry's tRPC middleware type predates this repo's generic context. Cast
// through the tRPC builder's expected parameter type instead of `any`.
type SentryTrpcMiddleware = Parameters<typeof t.middleware>[0];

const sentryInputCaptureMiddleware = Sentry.Handlers.trpcMiddleware({
    attachRpcInput: true,
}) as unknown as SentryTrpcMiddleware;

const sentryNoInputCaptureMiddleware = Sentry.Handlers.trpcMiddleware({
    attachRpcInput: false,
}) as unknown as SentryTrpcMiddleware;

/**
 * Complete-request byte bound for owner share-link routes, enforced on the RAW
 * input before Zod parsing/stripping. Individual field validators cannot bound a
 * request whose unknown or duplicate fields are stripped first, so this measures
 * the whole serialized body (UTF-8) and fails closed over the shared 1 MiB cap.
 *
 * It is composed into the base so it runs before authentication and before any
 * input parser, and can never be skipped by a malformed or unauthenticated call.
 */
const enforceShareLinkRequestByteBound = t.middleware(async ({ ctx, next, getRawInput }) => {
    const raw = await getRawInput();

    let bytes: number;
    if (raw === undefined || raw === null) {
        bytes = 0;
    } else if (typeof raw === 'string') {
        bytes = utf8ByteLength(raw);
    } else {
        let serialized: string;
        try {
            serialized = JSON.stringify(raw);
        } catch {
            throw new TRPCError({ code: 'BAD_REQUEST', message: 'invalid share-link request' });
        }
        bytes = utf8ByteLength(serialized);
    }

    if (bytes > MAX_SHARE_LINK_REQUEST_BYTES) {
        throw new TRPCError({
            code: 'PAYLOAD_TOO_LARGE',
            message: 'share-link request exceeds the 1 MiB limit',
        });
    }

    return next({ ctx });
});

/** The one answer to every refused delegate request: a caller must not learn why. */
export const DELEGATE_REQUEST_REFUSED_MESSAGE = 'Delegate token not accepted';

/**
 * A request that carries a delegate token is refused on every procedure, except that a valid
 * delegate reaches the routes of `DELEGATE_ROUTE_ALLOWLIST` as the owner profile of its grant.
 * Composed into the one base every procedure starts from, so it runs before input parsing and
 * before any handler, and a route added later is closed to delegates by default.
 */
const enforceDelegateBoundary = t.middleware(async ({ ctx, next, path, meta }) => {
    if (!ctx.delegateRequest) return next();

    const requiredScope: unknown = meta?.requiredScope;
    const resolution = await resolveDelegateRequest({
        presentation: ctx.delegateRequest.presentation,
        path,
        requiredScope,
    });

    if (!resolution.allowed) {
        // Recorded only when a stored grant was found and its own delegate key signed the token.
        // Best effort: the refusal is the same fixed answer whether or not its record could be
        // written.
        if (resolution.attribution) {
            try {
                await createDelegateGrantAudit(
                    delegateAuditRecord({ ...resolution.attribution, path, requiredScope })
                );
            } catch (error) {
                console.error('A refused delegate request was not recorded', error);
            }
        }

        if (path === 'boost.send')
            logSendDenial({ reason: 'delegate_denied', status: 401, requestId: ctx.requestId });
        throw new TRPCError({ code: 'UNAUTHORIZED', message: DELEGATE_REQUEST_REFUSED_MESSAGE });
    }

    const { user } = resolution;

    // No delegated issuance without its record: written before the handler runs, and an error
    // here propagates, so the handler does not run.
    const auditId = await createDelegateGrantAudit(
        delegateAuditRecord({ ...user.delegate, path, requiredScope })
    );

    // Typed as the plain context: `user` stays optional for every procedure built on this base.
    const delegated: Context = { ...ctx, user, delegateRequest: undefined };

    const result = await next({ ctx: delegated });

    // Best effort: the handler has answered, and a record without an outcome reads "not known".
    try {
        await completeDelegateGrantAudit(
            auditId,
            result.ok ? 'succeeded' : 'failed',
            result.ok ? delegateResultRef(path, result.data) : undefined
        );
    } catch (error) {
        console.error('The outcome of a delegated request was not recorded', error);
    }

    return result;
});

/** Every procedure chain starts here, never from `t.procedure`. */
const baseProcedure = t.procedure.use(enforceDelegateBoundary);

export const openRoute = baseProcedure
    .use(t.middleware(sentryInputCaptureMiddleware))
    .use(sentryTransactionNameMiddleware);

const openRouteWithPrivateInput = baseProcedure
    .use(t.middleware(sentryNoInputCaptureMiddleware))
    .use(sentryTransactionNameMiddleware);

/**
 * LC-2187 public share-link paths must never be cached by an intermediary or a
 * browser. tRPC has no per-procedure header API, so the actual HTTP adapters
 * (Fastify and Lambda, both tRPC and OpenAPI) apply `Cache-Control` from the
 * resolved procedure path through this single helper.
 */
export const PUBLIC_SHARE_LINK_ROUTE_PREFIX = 'publicShareLinks.';

export const publicShareLinkCacheControlHeaders = (
    paths: readonly string[] | undefined
): Record<string, string> =>
    (paths ?? []).some(
        path =>
            path.startsWith(PUBLIC_SHARE_LINK_ROUTE_PREFIX) ||
            path.startsWith('recognitionPersonalSend.') ||
            path.startsWith('readableDelivery.') ||
            path === 'recognitionOAuth.openPersonalEmailProposal' ||
            path === 'recognitionOAuth.confirmPersonalEmailProposal' ||
            path === 'campaigns.unsubscribe'
    )
        ? { 'Cache-Control': 'private, no-store' }
        : {};

/**
 * Route base for procedures whose input carries owner-private material (titles,
 * notes, ciphertext envelopes, recovery JWEs) and whose error paths must not
 * attach raw request bodies to Sentry. It runs the same Sentry error/transaction
 * handling but with input attachment disabled, so no branch — malformed,
 * unauthenticated or failing — can capture the payload, and it enforces the
 * complete-request byte bound before input parsing.
 */
export const openRouteWithoutInputCapture = openRouteWithPrivateInput.use(
    enforceShareLinkRequestByteBound
);

export const resolveProfileFromContextDid = async (
    didFromContext: string | undefined,
    domain: string
): Promise<ProfileType | null> => {
    if (!didFromContext) return null;

    const didParts = didFromContext.split(':');
    let did = didFromContext;

    // User authenticated with their did:web. Resolve it and use their controller did to find profile.
    if (didParts[1] === 'web' && didParts[2] === domain) {
        if (didParts[3] === 'manager') return null;

        // For managed profiles (did:web:domain:users:profileId), try direct profileId lookup first.
        // Managed DID docs have a `controller` pointing to the parent, so following controller
        // would incorrectly resolve to the parent's profile instead of the managed one.
        if (didParts[3] === 'users' && didParts[4]) {
            const directProfile = await getProfileByProfileId(didParts[4]);
            if (directProfile) return directProfile;
        }

        const learnCard = await getEmptyLearnCard();
        const didDoc = await learnCard.invoke.resolveDid(
            did,
            environment.IS_OFFLINE ? { noCache: true } : undefined
        );

        if (!didDoc.controller) return null;

        const controller = Array.isArray(didDoc.controller)
            ? didDoc.controller.at(0)
            : didDoc.controller;

        if (!controller) return null;

        did = controller;
    }

    return getProfileByDid(did);
};

type ActingUser = NonNullable<Context['user']> & { profile: ProfileType | null };

const resolveActAs = async (
    user: ActingUser,
    actAs: string | undefined,
    domain: string
): Promise<ActingUser> => {
    const requested = actAs?.trim();
    if (!requested) return user;

    const { profile } = user;
    const prefix = `did:web:${domain}:users:`;
    const profileId = requested.startsWith(prefix) ? requested.slice(prefix.length) : requested;
    if (!profileId || /[:/?#]/.test(profileId)) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid act-as profile identifier' });
    }

    // Two DB lookups per request when the act-as header is present (target profile,
    // then its managers) — acceptable at backend issuance volume; not worth caching.
    const target = await getProfileByProfileId(profileId);
    if (!target)
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Act-as target profile not found' });

    const managers = await getProfilesThatManageAProfile(target.profileId);
    if (!profile || !managers.some(manager => manager.profileId === profile.profileId)) {
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: `You do not manage profile "${profileId}".`,
        });
    }

    const policy = user.actAsPolicy;
    const permitted =
        policy === '*' ||
        policy
            ?.split(',')
            .map(id => id.trim())
            .includes(target.profileId);
    if (user.isAuthGrant && !permitted) {
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: `This API token may not act as "${profileId}". Grant actAs on the token.`,
        });
    }

    if (user.isHolderVerified) Sentry.setUser({ id: target.profileId });
    return { ...user, profile: target, did: target.did, onBehalfOf: profile.profileId };
};

const withDid = (base: typeof openRoute) =>
    base.use(async ({ ctx, next, path }) => {
        if (!ctx.user?.did) {
            if (path === 'boost.send')
                logSendDenial({
                    reason: ctx.sendAuthFailure ?? 'missing_bearer',
                    status: 401,
                    requestId: ctx.requestId,
                });
            throw new TRPCError({ code: 'UNAUTHORIZED' });
        }

        // The owner comes from the stored grant, never from a lookup by DID or from the act-as
        // header, and no manager relationship is consulted.
        if (isDelegateUser(ctx.user)) return next({ ctx: { ...ctx, user: ctx.user } });

        const profile = await resolveProfileFromContextDid(ctx.user.did, ctx.domain);

        if (profile && ctx.user.isChallengeValid && ctx.user.isHolderVerified)
            Sentry.setUser({ id: profile.profileId });

        let user;
        try {
            user = ctx.user.isChallengeValid
                ? await resolveActAs({ ...ctx.user, profile }, ctx.actAs, ctx.domain)
                : { ...ctx.user, profile };
        } catch (error) {
            if (
                path === 'boost.send' &&
                error instanceof TRPCError &&
                (error.code === 'BAD_REQUEST' ||
                    error.code === 'NOT_FOUND' ||
                    error.code === 'FORBIDDEN')
            ) {
                logSendDenial({
                    reason: 'act_as_denied',
                    status:
                        error.code === 'BAD_REQUEST' ? 400 : error.code === 'NOT_FOUND' ? 404 : 403,
                    requestId: ctx.requestId,
                    profileId: ctx.user.isHolderVerified ? profile?.profileId : undefined,
                });
            }
            throw error;
        }

        return next({ ctx: { ...ctx, user } });
    });

export const didRoute = withDid(openRoute);

const withChallenge = (base: typeof didRoute) =>
    base.use(({ ctx, next, path }) => {
        if (!ctx.user?.isChallengeValid) {
            if (path === 'boost.send')
                logSendDenial({
                    reason: 'invalid_challenge',
                    status: 401,
                    requestId: ctx.requestId,
                });
            throw new TRPCError({ code: 'UNAUTHORIZED' });
        }

        return next({ ctx: { ...ctx, user: ctx.user } });
    });

export const didAndChallengeRoute = withChallenge(didRoute);

const requireMetaScope = t.middleware(({ ctx, next, meta, path }) => {
    if (!meta?.requiredScope) {
        return next();
    }

    const userScope = ctx.user?.scope || AUTH_GRANT_NO_ACCESS_SCOPE;

    const hasRequiredScope = userHasRequiredScopes(userScope, meta.requiredScope);

    if (!hasRequiredScope) {
        if (path === 'boost.send')
            logSendDenial({ reason: 'missing_scope', status: 401, requestId: ctx.requestId });
        throw new TRPCError({
            code: 'UNAUTHORIZED',
            message: `This operation requires ${meta.requiredScope} scope`,
        });
    }

    return next();
});

export const scopedRoute = didAndChallengeRoute.use(requireMetaScope);

export const openProfileRoute = didRoute.use(async ({ ctx, next }) => {
    const { profile } = ctx.user;

    if (!profile) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Profile not found. Please make a profile!',
        });
    }

    return next({ ctx: { ...ctx, user: { ...ctx.user, profile } } });
});

const withProfile = (base: typeof didAndChallengeRoute) =>
    base.use(async ({ ctx, next, meta, path }) => {
        const { profile } = ctx.user;

        if (!profile) {
            if (path === 'boost.send')
                logSendDenial({ reason: 'missing_profile', status: 404, requestId: ctx.requestId });
            throw new TRPCError({
                code: 'NOT_FOUND',
                message: 'Profile not found. Please make a profile!',
            });
        }

        if (!meta?.requiredScope) {
            return next({ ctx: { ...ctx, user: { ...ctx.user, profile } } });
        }

        const userScope = ctx.user?.scope || AUTH_GRANT_NO_ACCESS_SCOPE;

        const hasRequiredScope = userHasRequiredScopes(userScope, meta.requiredScope);

        if (!hasRequiredScope) {
            if (path === 'boost.send')
                logSendDenial({
                    reason: 'missing_scope',
                    status: 401,
                    requestId: ctx.requestId,
                    profileId: ctx.user.isHolderVerified ? profile.profileId : undefined,
                });
            throw new TRPCError({
                code: 'UNAUTHORIZED',
                message: `This operation requires ${meta.requiredScope} scope`,
            });
        }

        return next({ ctx: { ...ctx, user: { ...ctx.user, profile } } });
    });

export const profileRoute = withProfile(didAndChallengeRoute);

/** Same auth chain, composed on a base that never attaches private RPC input to Sentry. */
export const didRouteWithoutInputCapture = withDid(openRouteWithoutInputCapture);
export const didAndChallengeRouteWithoutInputCapture = withChallenge(didRouteWithoutInputCapture);
export const profileRouteWithoutInputCapture = withProfile(didAndChallengeRouteWithoutInputCapture);

/**
 * DID + challenge auth on a base that never attaches RPC input to Sentry, without the
 * share-link byte bound. For private payloads whose callers may have no profile.
 */
const privateDidAndChallengeRoute = withChallenge(withDid(openRouteWithPrivateInput));

export const recognitionDraftRoute = openRouteWithPrivateInput.use(
    async ({ ctx, next, path, getRawInput }) => {
        const { recognitionDraftGrant, recognitionFridayRunHeaders } = ctx;
        if (!recognitionDraftGrant || ctx.recognitionFridayRunVerified === false) {
            throw new TRPCError({ code: 'UNAUTHORIZED' });
        }

        if (recognitionFridayRunHeaders) {
            if (
                recognitionFridayRunHeaders.length !== 1 ||
                !verifyRecognitionFridayRun(
                    recognitionFridayRunHeaders[0],
                    recognitionDraftGrant.id,
                    path,
                    await getRawInput()
                )
            ) {
                throw new TRPCError({ code: 'UNAUTHORIZED' });
            }
            return next({ ctx: { recognitionDraftGrant, recognitionFridayRunVerified: true } });
        }

        return next({ ctx: { recognitionDraftGrant } });
    }
);

export const recognitionAuthorRoute = openRouteWithPrivateInput.use(async ({ ctx, next }) => {
    if (!ctx.recognitionAuthorGrant) throw new TRPCError({ code: 'UNAUTHORIZED' });

    return next({ ctx: { recognitionAuthorGrant: ctx.recognitionAuthorGrant } });
});

export const recognitionSessionDesignRoute = openRouteWithPrivateInput.use(
    async ({ ctx, next }) => {
        if (!ctx.recognitionSessionDesignGrant) throw new TRPCError({ code: 'UNAUTHORIZED' });
        return next({ ctx: { recognitionSessionDesignGrant: ctx.recognitionSessionDesignGrant } });
    }
);

/** `privateDidAndChallengeRoute` that also enforces `meta.requiredScope` for API tokens. */
export const privateScopedRoute = privateDidAndChallengeRoute.use(requireMetaScope);

/** Credential payloads need the same privacy/auth chain, not the share-link byte limit. */
export const credentialProfileRoute = withProfile(privateDidAndChallengeRoute);

export const openProfileManagerRoute = openRoute.use(async ({ ctx, next }) => {
    if (!ctx.user?.did) throw new TRPCError({ code: 'UNAUTHORIZED' });

    const didParts = ctx.user.did.split(':');

    if (
        didParts.length !== 5 ||
        didParts[1] !== 'web' ||
        didParts[2] !== ctx.domain ||
        didParts[3] !== 'manager'
    ) {
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Please make this request using a Profile Manager did',
        });
    }

    const id = didParts[4];

    if (!id) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Could not get manager id' });

    const manager = await getProfileManagerById(id);

    if (manager) Sentry.setUser({ id: manager.id, username: manager.displayName });

    return next({ ctx: { ...ctx, user: { ...ctx.user, manager } } });
});

export const profileManagerRoute = openProfileManagerRoute.use(async ({ ctx, next }) => {
    const { manager } = ctx.user;

    if (!manager) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Profile Manager not found. Please make a profile manager!',
        });
    }

    return next({ ctx: { ...ctx, user: { ...ctx.user, manager } } });
});

export const verifiedContactRoute = openRoute.use(async ({ ctx, next }) => {
    if (!ctx.contactMethod) throw new TRPCError({ code: 'UNAUTHORIZED' });

    return next({ ctx: { ...ctx, contactMethod: ctx.contactMethod } });
});

export type GuardianApprovalToken = {
    iss: string;
    sub: string;
    iat?: number;
    exp: number;
    scope: string;
};

// Match the existing guardian UI's five-minute approval window.
const GUARDIAN_APPROVAL_MAX_TTL_SECONDS = 5 * 60;
const GUARDIAN_APPROVAL_CLOCK_SKEW_SECONDS = 60;

/**
 * Whether the caller is a guardian-managed child and, if so, which guardian approved this
 * request (the signed `x-guardian-approval` presentation). Shared by `guardianGatedRoute`
 * and by routes that cannot be built on it.
 */
export const resolveGuardianContext = async (
    ctx: { domain: string; _guardianApprovalToken?: string },
    profile: Pick<ProfileType, 'profileId' | 'isServiceProfile' | 'type'>
): Promise<{
    isChildAccount: boolean;
    guardianIdentity: { profileId: string; did: string } | undefined;
}> => {
    const guardianApprovalToken = ctx._guardianApprovalToken;
    // Service profiles (orgs) are managed for admin purposes, not guardianship.
    const isChildAccount =
        !isServiceProfileExemptFromGuardianship(profile.isServiceProfile, profile.type) &&
        (await isProfileManaged(profile.profileId));
    let guardianIdentity: { profileId: string; did: string } | undefined;

    if (isChildAccount && guardianApprovalToken) {
        try {
            const learnCard = await getEmptyLearnCard();
            const result = await learnCard.invoke.verifyPresentation(guardianApprovalToken, {
                proofFormat: 'jwt',
            });

            // Verifier warnings are advisory; errors and a missing JWS check are fatal.
            // Identity and current manager authorization are checked independently below.
            if (result.errors.length === 0 && result.checks.includes('JWS')) {
                const jwtHeader = jwtDecode<{ kid?: string }>(guardianApprovalToken, {
                    header: true,
                });
                const jwtPayload = jwtDecode<{
                    iss?: string;
                    vp?: { holder?: string; proof?: { challenge?: string } };
                    nonce?: string;
                }>(guardianApprovalToken);
                const challenge = jwtPayload.vp?.proof?.challenge ?? jwtPayload.nonce;
                const claims: GuardianApprovalToken | null =
                    typeof challenge === 'string' ? JSON.parse(challenge) : null;
                const now = Date.now() / 1000;
                const signerDid =
                    typeof jwtHeader.kid === 'string' ? jwtHeader.kid.split('#')[0] : undefined;

                // Verification proves the key's signature; bind every identity claim to that key.
                // Older clients omit iat. Allow clock skew without extending the signed lifetime
                // or accepting a token whose actual expiry has passed.
                if (
                    claims &&
                    signerDid &&
                    jwtPayload.iss === signerDid &&
                    jwtPayload.vp?.holder === signerDid &&
                    claims.iss === signerDid &&
                    typeof claims.exp === 'number' &&
                    Number.isFinite(claims.exp) &&
                    claims.exp > now &&
                    claims.exp <=
                        now +
                            GUARDIAN_APPROVAL_MAX_TTL_SECONDS +
                            GUARDIAN_APPROVAL_CLOCK_SKEW_SECONDS &&
                    (claims.iat === undefined ||
                        (typeof claims.iat === 'number' &&
                            Number.isFinite(claims.iat) &&
                            claims.iat <= now + GUARDIAN_APPROVAL_CLOCK_SKEW_SECONDS &&
                            claims.exp > claims.iat &&
                            claims.exp - claims.iat <= GUARDIAN_APPROVAL_MAX_TTL_SECONDS)) &&
                    claims.scope === 'guardian-approval' &&
                    claims.sub === getDidWeb(ctx.domain, profile.profileId)
                ) {
                    const managers = await getProfilesThatManageAProfile(profile.profileId);
                    const guardian = managers.find(
                        manager =>
                            signerDid === manager.did ||
                            signerDid === getDidWeb(ctx.domain, manager.profileId)
                    );
                    if (guardian) {
                        guardianIdentity = { profileId: guardian.profileId, did: signerDid };
                    } else {
                        console.warn('guardian_approval: unauthorized_manager');
                    }
                } else {
                    console.warn('guardian_approval: invalid_claims');
                }
            } else {
                console.warn('guardian_approval: verification_failed');
            }
        } catch {
            // Malformed or unverifiable presentations never authorize a guardian-only mutation.
            console.warn('guardian_approval: malformed_or_unverifiable');
        }
    }

    return { isChildAccount, guardianIdentity };
};

export const guardianGatedRoute = profileRoute.use(async ({ ctx, next }) => {
    const { profile } = ctx.user;
    const { isChildAccount, guardianIdentity } = await resolveGuardianContext(ctx, profile);

    return next({
        ctx: {
            ...ctx,
            isChildAccount,
            hasGuardianApproval: guardianIdentity !== undefined,
            guardianIdentity,
        },
    });
});
