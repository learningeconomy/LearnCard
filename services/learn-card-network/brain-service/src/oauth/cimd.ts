/**
 * OAuth Client ID Metadata Documents (draft-ietf-oauth-client-id-metadata-document-03,
 * MCP 2026-07-28 Client Registration).
 *
 * An https `client_id` is a URL whose JSON document describes the client. The AS fetches
 * it with SSRF guards (no special-use addresses, pinned DNS, no redirects, 5 KB, short
 * timeout), validates it, and caches only valid documents within a min/max TTL.
 */
import { BlockList, isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';
import https from 'node:https';
import type { LookupFunction } from 'node:net';

export const CIMD_MAX_BYTES = 5 * 1024;
export const CIMD_TIMEOUT_MS = 3000;
export const CIMD_MIN_TTL_SECONDS = 5 * 60;
export const CIMD_MAX_TTL_SECONDS = 24 * 60 * 60;
export const CIMD_DEFAULT_TTL_SECONDS = 60 * 60;
/** Grant types this AS issues; a client's list is intersected with it (CIMD §6). */
export const AS_GRANT_TYPES = ['authorization_code', 'refresh_token'] as const;

// ---------------------------------------------------------------------------------------
// Client Identifier URL (CIMD §3)
// ---------------------------------------------------------------------------------------

/** True when the AS treats `clientId` as a CIMD Client Identifier URL. */
export const looksLikeCimdClientId = (clientId: string): boolean => clientId.startsWith('https://');

/** CIMD §3 rules on the raw string; null when valid, else the reason. */
export const cimdUrlProblem = (clientId: string): string | null => {
    if (!looksLikeCimdClientId(clientId)) return 'client_id URL must use https';
    let url: URL;
    try {
        url = new URL(clientId);
    } catch {
        return 'client_id is not a valid URL';
    }
    if (url.username || url.password) return 'client_id URL must not contain userinfo';
    if (url.hash || clientId.includes('#')) return 'client_id URL must not contain a fragment';
    if (url.search || clientId.includes('?')) return 'client_id URL must not contain a query';
    if (url.pathname === '/' || url.pathname === '') return 'client_id URL must have a path';
    const segments = clientId.slice(clientId.indexOf('/', 'https://'.length)).split('/');
    if (
        segments.some(segment => segment === '.' || segment === '..' || /^%2e{1,2}$/i.test(segment))
    )
        return 'client_id URL must not contain dot segments';
    return null;
};

// ---------------------------------------------------------------------------------------
// SSRF: special-use addresses (RFC 6890 and successors)
// ---------------------------------------------------------------------------------------

const specialUse = new BlockList();
for (const [network, prefix] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.31.196.0', 24],
    ['192.52.193.0', 24],
    ['192.88.99.0', 24],
    ['192.168.0.0', 16],
    ['192.175.48.0', 24],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4],
] as const)
    specialUse.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
    ['::', 128],
    ['::1', 128],
    ['64:ff9b::', 96],
    ['64:ff9b:1::', 48],
    ['100::', 64],
    ['2001::', 23],
    ['2001:db8::', 32],
    ['2002::', 16],
    ['fc00::', 7],
    ['fe80::', 10],
    ['fec0::', 10],
    ['ff00::', 8],
] as const)
    specialUse.addSubnet(network, prefix, 'ipv6');

const loopback = new BlockList();
loopback.addSubnet('127.0.0.0', 8, 'ipv4');
loopback.addAddress('::1', 'ipv6');

const mappedV4 = (address: string): string | null => {
    const match = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    return match ? match[1]! : null;
};

export const isSpecialUseAddress = (address: string): boolean => {
    const v4 = mappedV4(address);
    if (v4) return isSpecialUseAddress(v4);
    const family = isIP(address);
    if (family === 4) return specialUse.check(address, 'ipv4');
    if (family === 6) return specialUse.check(address, 'ipv6') || /^::ffff:/i.test(address);
    return true;
};

const isLoopbackAddress = (address: string): boolean => {
    const v4 = mappedV4(address) ?? address;
    const family = isIP(v4);
    return family === 4 ? loopback.check(v4, 'ipv4') : family === 6 && loopback.check(v4, 'ipv6');
};

export type ResolveHost = (hostname: string) => Promise<{ address: string; family: number }[]>;

const defaultResolve: ResolveHost = hostname => dnsLookup(hostname, { all: true, verbatim: true });

// ---------------------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------------------

export class CimdError extends Error {
    constructor(
        readonly kind: 'transient' | 'terminal',
        message: string
    ) {
        super(message);
        this.name = 'CimdError';
    }
}

export type CimdFetchOptions = {
    resolve?: ResolveHost;
    /**
     * Dev and tests only (CIMD §10.7): allow documents on loopback addresses. Refused in
     * production by `createCimdResolver`.
     */
    allowLoopback?: boolean;
    timeoutMs?: number;
    maxBytes?: number;
    /** Extra trusted CA (PEM) for local TLS in tests. */
    ca?: string | Buffer;
};

type FetchedDocument = { body: string; cacheControl: string | undefined };

/**
 * The one address check for CIMD fetches (CIMD §10.7), used by the DNS lookup callback
 * and, for IP-literal hosts (Node skips `lookup` for those), before https.request.
 */
const addressProblem = (address: string, allowLoopback: boolean): CimdError | null => {
    if (allowLoopback && isLoopbackAddress(address)) return null;
    if (isSpecialUseAddress(address))
        return new CimdError('terminal', 'client_id host resolves to a special-use address');
    return null;
};

/** The host as an IP literal (brackets stripped from IPv6), or null for a name. */
const literalAddress = (hostname: string): string | null => {
    const bare = hostname.replace(/^\[|\]$/g, '');
    return isIP(bare) ? bare : null;
};

/** A DNS lookup that vets every address, then pins the connection to a vetted one. */
const guardedLookup =
    (resolve: ResolveHost, allowLoopback: boolean): LookupFunction =>
    (hostname, options, callback) => {
        const vet = async () => {
            const literal = literalAddress(hostname);
            const addresses = literal
                ? [{ address: literal, family: isIP(literal) }]
                : await resolve(hostname);
            if (addresses.length === 0)
                throw new CimdError('transient', 'client_id host did not resolve');
            for (const { address } of addresses) {
                const problem = addressProblem(address, allowLoopback);
                if (problem) throw problem;
            }
            return addresses[0]!;
        };
        // Node asks for `all` addresses when autoSelectFamily is on; answer with only the
        // vetted one either way, so the socket connects to the address that was checked.
        const all = (options as { all?: boolean } | undefined)?.all === true;
        vet().then(
            ({ address, family }) =>
                all
                    ? (
                          callback as unknown as (
                              e: null,
                              a: { address: string; family: number }[]
                          ) => void
                      )(null, [{ address, family }])
                    : callback(null, address, family),
            error => callback(error as NodeJS.ErrnoException, '', 0)
        );
    };

export const fetchCimdDocument = (
    clientId: string,
    options: CimdFetchOptions = {}
): Promise<FetchedDocument> => {
    const maxBytes = options.maxBytes ?? CIMD_MAX_BYTES;
    const timeoutMs = options.timeoutMs ?? CIMD_TIMEOUT_MS;
    const url = new URL(clientId);
    // Node connects straight to an IP-literal host without calling `lookup`, so vet
    // literals here, before any connection is opened.
    const literal = literalAddress(url.hostname);
    const problem = literal ? addressProblem(literal, options.allowLoopback === true) : null;
    if (problem) return Promise.reject(problem);
    return new Promise((resolvePromise, reject) => {
        let settled = false;
        const done = (error: Error | null, value?: FetchedDocument) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (error) reject(error);
            else resolvePromise(value!);
        };
        const request = https.request(
            url,
            {
                method: 'GET',
                headers: { Accept: 'application/json', 'User-Agent': 'LearnCard-HCP-OAuth/1' },
                lookup: guardedLookup(
                    options.resolve ?? defaultResolve,
                    options.allowLoopback === true
                ),
                agent: false,
                ...(options.ca ? { ca: options.ca } : {}),
            },
            response => {
                const status = response.statusCode ?? 0;
                if (status !== 200) {
                    response.resume();
                    // A redirect is never followed (CIMD §6); any non-200 is an error.
                    return done(
                        new CimdError(
                            status >= 500 ? 'transient' : 'terminal',
                            status >= 300 && status < 400
                                ? 'client metadata document redirected (not followed)'
                                : `client metadata document returned HTTP ${status}`
                        )
                    );
                }
                const type = String(response.headers['content-type'] ?? '').toLowerCase();
                if (!/^application\/([a-z0-9.+-]*\+)?json\b/.test(type)) {
                    response.resume();
                    return done(new CimdError('terminal', 'client metadata document is not JSON'));
                }
                const chunks: Buffer[] = [];
                let size = 0;
                response.on('data', (chunk: Buffer) => {
                    size += chunk.length;
                    if (size > maxBytes) {
                        request.destroy();
                        return done(
                            new CimdError(
                                'terminal',
                                `client metadata document exceeds ${maxBytes} bytes`
                            )
                        );
                    }
                    chunks.push(chunk);
                });
                response.on('end', () =>
                    done(null, {
                        body: Buffer.concat(chunks).toString('utf8'),
                        cacheControl: response.headers['cache-control'],
                    })
                );
                response.on('error', error =>
                    done(
                        new CimdError('transient', `client metadata fetch failed: ${error.message}`)
                    )
                );
            }
        );
        const timer = setTimeout(() => {
            request.destroy();
            done(new CimdError('transient', 'client metadata fetch timed out'));
        }, timeoutMs);
        request.on('error', error =>
            done(
                error instanceof CimdError
                    ? error
                    : new CimdError('transient', `client metadata fetch failed: ${error.message}`)
            )
        );
        request.end();
    });
};

// ---------------------------------------------------------------------------------------
// Validate (CIMD §4, §4.1, §6; MCP Client Registration)
// ---------------------------------------------------------------------------------------

const LOOPBACK_REDIRECT_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost']);

export const isLoopbackRedirect = (uri: string): boolean => {
    try {
        const url = new URL(uri);
        return url.protocol === 'http:' && LOOPBACK_REDIRECT_HOSTS.has(url.hostname);
    } catch {
        return false;
    }
};

const validRedirect = (uri: unknown): uri is string => {
    if (typeof uri !== 'string' || uri.length > 2048) return false;
    try {
        const url = new URL(uri);
        if (url.hash) return false;
        return url.protocol === 'https:' || isLoopbackRedirect(uri);
    } catch {
        return false;
    }
};

const SYMMETRIC_AUTH_METHODS = new Set([
    'client_secret_post',
    'client_secret_basic',
    'client_secret_jwt',
]);

/**
 * CIMD -03 §4.1 and §5: no shared-secret method may appear; the plural
 * `token_endpoint_auth_methods_supported` wins when present (the singular, if also
 * present, must be in it); with neither, the method is `none` (never RFC 7591's
 * client_secret_basic default). This AS supports only `none`, so a document that does
 * not offer it is `invalid_client`.
 */
export const cimdAuthMethodProblem = (record: Record<string, unknown>): string | null => {
    const singular = record.token_endpoint_auth_method;
    const plural = record.token_endpoint_auth_methods_supported;
    if (singular !== undefined && typeof singular !== 'string')
        return 'token_endpoint_auth_method must be a string';
    if (
        plural !== undefined &&
        (!Array.isArray(plural) || !plural.every(value => typeof value === 'string'))
    )
        return 'token_endpoint_auth_methods_supported must be an array of strings';
    const methods = (plural as string[] | undefined) ?? (singular ? [singular] : ['none']);
    if (
        [...methods, ...(singular ? [singular] : [])].some(method =>
            SYMMETRIC_AUTH_METHODS.has(method)
        )
    )
        return 'client metadata document must not use a shared-secret auth method';
    if (plural && singular && !(plural as string[]).includes(singular))
        return 'token_endpoint_auth_method must be one of token_endpoint_auth_methods_supported';
    if (!methods.includes('none'))
        return 'this server supports only public clients (token endpoint auth method "none")';
    return null;
};

export type CimdClient = {
    client_id: string;
    client_name: string;
    redirect_uris: string[];
    grant_types: string[];
    response_types: string[];
    token_endpoint_auth_method: 'none';
    /** CIMD clients are discovered rather than registered. */
    created_at: number;
    kind: 'cimd';
    /** Every redirect_uri is loopback: a local app (show a note, MCP security §Localhost). */
    localhostOnly: boolean;
};

export const validateCimdDocument = (clientId: string, body: string): CimdClient => {
    const terminal = (message: string): never => {
        throw new CimdError('terminal', message);
    };
    let doc: unknown;
    try {
        doc = JSON.parse(body);
    } catch {
        return terminal('client metadata document is not valid JSON');
    }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc))
        return terminal('client metadata document must be a JSON object');
    const record = doc as Record<string, unknown>;
    if (record.client_id !== clientId)
        return terminal('client metadata document client_id does not match its URL');
    if ('client_secret' in record || 'client_secret_expires_at' in record)
        return terminal('client metadata document must not contain a client_secret');
    if (typeof record.client_name !== 'string' || !record.client_name.trim())
        return terminal('client metadata document needs a client_name');
    const redirects = record.redirect_uris;
    if (!Array.isArray(redirects) || redirects.length === 0 || !redirects.every(validRedirect))
        return terminal('client metadata document needs https or loopback redirect_uris');
    const authProblem = cimdAuthMethodProblem(record);
    if (authProblem) return terminal(authProblem);
    if ('jwks' in record && 'jwks_uri' in record)
        return terminal('client metadata document must not have both jwks and jwks_uri');

    const declaredGrants = Array.isArray(record.grant_types)
        ? record.grant_types.filter((value): value is string => typeof value === 'string')
        : ['authorization_code'];
    const grantTypes = AS_GRANT_TYPES.filter(type => declaredGrants.includes(type));
    if (!grantTypes.includes('authorization_code'))
        return terminal('client metadata document grant_types must include authorization_code');
    const declaredResponses = Array.isArray(record.response_types)
        ? record.response_types
        : ['code'];
    if (!declaredResponses.includes('code'))
        return terminal('client metadata document response_types must include code');

    return {
        client_id: clientId,
        client_name: record.client_name.trim().slice(0, 200),
        redirect_uris: redirects as string[],
        grant_types: grantTypes,
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        created_at: 0,
        kind: 'cimd',
        localhostOnly: (redirects as string[]).every(isLoopbackRedirect),
    };
};

/** Cache-Control → effective TTL in seconds; 0 means do not cache (CIMD §6.2). */
export const cimdTtlSeconds = (cacheControl: string | undefined): number => {
    const value = (cacheControl ?? '').toLowerCase();
    if (/(^|,)\s*(no-store|no-cache|private)\b/.test(value)) return 0;
    const maxAge = /(^|,)\s*max-age\s*=\s*"?(\d+)"?/.exec(value);
    const seconds = maxAge ? Number.parseInt(maxAge[2]!, 10) : CIMD_DEFAULT_TTL_SECONDS;
    return Math.min(CIMD_MAX_TTL_SECONDS, Math.max(CIMD_MIN_TTL_SECONDS, seconds));
};

// ---------------------------------------------------------------------------------------
// Resolver with cache
// ---------------------------------------------------------------------------------------

/** String KV with TTL; the brain's Redis cache satisfies it. */
export type CimdCacheStore = {
    get(key: string): Promise<string | null | undefined>;
    set(key: string, value: string, ttlSeconds: number): Promise<unknown>;
    delete(key: string): Promise<unknown>;
};

export const createMemoryCimdCache = (): CimdCacheStore => {
    const entries = new Map<string, { value: string; expiresAt: number }>();
    return {
        async get(key) {
            const entry = entries.get(key);
            if (!entry) return null;
            if (entry.expiresAt <= Date.now()) {
                entries.delete(key);
                return null;
            }
            return entry.value;
        },
        async set(key, value, ttlSeconds) {
            entries.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
        },
        async delete(key) {
            entries.delete(key);
        },
    };
};

export type CimdResolver = {
    /** A validated client, or a CimdError (`transient` or `terminal`). */
    resolve(clientId: string): Promise<CimdClient>;
};

export type CimdResolverOptions = CimdFetchOptions & {
    cache?: CimdCacheStore;
    /** Identifiers a client_id must not equal (own issuer, resources) (CIMD §10.1). */
    reservedIds?: readonly string[];
    nodeEnv?: string;
};

// Preserve the existing key format. Each service supplies its own cache namespace.
const cacheKey = (clientId: string) => `hcp-oauth:cimd:${clientId}`;
const staleKey = (clientId: string) => `hcp-oauth:cimd-stale:${clientId}`;
/** How long the last good document survives for transient-failure fallback (CIMD §6.1). */
const STALE_TTL_SECONDS = 7 * 24 * 60 * 60;

export const createCimdResolver = (options: CimdResolverOptions = {}): CimdResolver => {
    if (options.allowLoopback && options.nodeEnv === 'production')
        throw new Error(
            'HCP OAuth: CIMD loopback fetches are not allowed when NODE_ENV is production'
        );
    const cache = options.cache ?? createMemoryCimdCache();
    const reserved = new Set((options.reservedIds ?? []).map(id => id.replace(/\/$/, '')));

    return {
        async resolve(clientId) {
            const problem = cimdUrlProblem(clientId);
            if (problem) throw new CimdError('terminal', problem);
            if (reserved.has(clientId.replace(/\/$/, '')))
                throw new CimdError(
                    'terminal',
                    "client_id must not be this server's own identifier"
                );

            const cached = await cache.get(cacheKey(clientId));
            if (cached) return JSON.parse(cached) as CimdClient;

            let fetched: FetchedDocument;
            try {
                fetched = await fetchCimdDocument(clientId, options);
            } catch (error) {
                const cimdError =
                    error instanceof CimdError
                        ? error
                        : new CimdError('transient', 'client metadata fetch failed');
                if (cimdError.kind === 'transient') {
                    const stale = await cache.get(staleKey(clientId));
                    if (stale) return JSON.parse(stale) as CimdClient;
                } else {
                    await cache.delete(staleKey(clientId));
                }
                throw cimdError;
            }

            let client: CimdClient;
            try {
                client = validateCimdDocument(clientId, fetched.body);
            } catch (error) {
                await cache.delete(staleKey(clientId));
                throw error;
            }
            const serialized = JSON.stringify(client);
            const ttl = cimdTtlSeconds(fetched.cacheControl);
            if (ttl > 0) await cache.set(cacheKey(clientId), serialized, ttl);
            if (ttl > 0) await cache.set(staleKey(clientId), serialized, STALE_TTL_SECONDS);
            else await cache.delete(staleKey(clientId));
            return client;
        },
    };
};
