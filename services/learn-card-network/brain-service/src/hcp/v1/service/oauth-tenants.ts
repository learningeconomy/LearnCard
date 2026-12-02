/**
 * Which `auth.<tenant>` hosts this brain serves as the HCP OAuth AS (LC-2464).
 *
 * `HCP_OAUTH_TENANTS` (checked-in stage config, not a secret) is a JSON array:
 *
 *   [{ "host": "auth.learncard.app",
 *      "issuer": "https://auth.learncard.app",
 *      "resource": "https://auth.learncard.app/mcp",
 *      "consentOrigin": "https://learncard.app",
 *      "consentPath": "/connect-app" }]
 *
 * A request is matched on its Host header by exact string; an unknown host is a 404.
 * Issuer, resource, client DIDs and the consent URL always come from the record, never
 * from the request. Empty (the default) means no production AS is served.
 */
import { z } from 'zod';

/** The app route that takes OAuth consent (not the dev-only `/hcp/connect`). */
export const DEFAULT_CONSENT_PATH = '/connect-app';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

export const isLoopbackHost = (hostname: string): boolean =>
    LOOPBACK.has(hostname) || hostname.endsWith('.localhost');

const trim = (url: string) => url.replace(/\/$/, '');

const TenantSchema = z
    .object({
        host: z.string().min(1),
        issuer: z.url({ protocol: /^https?$/ }),
        resource: z.url({ protocol: /^https?$/ }).optional(),
        consentOrigin: z.url({ protocol: /^https?$/ }),
        consentPath: z
            .string()
            .regex(/^\/[A-Za-z0-9/_-]*$/)
            .optional(),
    })
    .strict();

export type HcpOAuthTenant = {
    /** Exact Host header (lowercase, with port if non-default). */
    host: string;
    issuer: string;
    /** RFC 8707 resource / token audience: the MCP endpoint URL. */
    resource: string;
    consentOrigin: string;
    consentPath: string;
};

const fail = (message: string): never => {
    throw new Error(`HCP_OAUTH_TENANTS: ${message}`);
};

export const parseHcpOAuthTenants = (raw: string | undefined): HcpOAuthTenant[] => {
    if (!raw || !raw.trim()) return [];
    let json: unknown;
    try {
        json = JSON.parse(raw);
    } catch {
        return fail('must be a JSON array');
    }
    const parsed = z.array(TenantSchema).safeParse(json);
    if (!parsed.success) return fail(parsed.error.issues.map(issue => issue.message).join('; '));

    const tenants = parsed.data.map(entry => {
        const issuer = trim(entry.issuer);
        const issuerUrl = new URL(issuer);
        const host = entry.host.toLowerCase();
        if (issuerUrl.host !== host) fail(`issuer ${issuer} is not on host ${host}`);
        if (issuerUrl.pathname !== '/' || issuerUrl.search || issuerUrl.hash)
            fail(`issuer ${issuer} must be an origin (no path, query or fragment)`);
        if (issuerUrl.protocol !== 'https:' && !isLoopbackHost(issuerUrl.hostname))
            fail(`issuer ${issuer} must use https`);
        const resource = trim(entry.resource ?? `${issuer}/mcp`);
        const resourceUrl = new URL(resource);
        if (resourceUrl.origin !== issuerUrl.origin)
            fail(`resource ${resource} must be on the issuer's origin`);
        if (resourceUrl.search || resourceUrl.hash)
            fail(`resource ${resource} has a query or fragment`);
        const consentOrigin = trim(entry.consentOrigin);
        if (new URL(consentOrigin).origin !== consentOrigin)
            fail(`consentOrigin ${consentOrigin} must be an origin`);
        return {
            host,
            issuer,
            resource,
            consentOrigin,
            consentPath: entry.consentPath ?? DEFAULT_CONSENT_PATH,
        };
    });

    const hosts = new Set<string>();
    for (const tenant of tenants) {
        if (hosts.has(tenant.host)) fail(`duplicate host ${tenant.host}`);
        hosts.add(tenant.host);
    }
    return tenants;
};

/** A tenant served on a public (non-loopback) host: production rules apply. */
export const isProductionTenant = (tenant: Pick<HcpOAuthTenant, 'issuer'>): boolean =>
    !isLoopbackHost(new URL(tenant.issuer).hostname);

export const tenantForHost = (
    tenants: readonly HcpOAuthTenant[],
    hostHeader: string | undefined
): HcpOAuthTenant | null => {
    if (!hostHeader) return null;
    const host = hostHeader.trim().toLowerCase();
    return tenants.find(tenant => tenant.host === host) ?? null;
};

export const tenantForIssuer = (
    tenants: readonly HcpOAuthTenant[],
    issuer: string | undefined
): HcpOAuthTenant | null => {
    if (!issuer) return null;
    return tenants.find(tenant => tenant.issuer === trim(issuer)) ?? null;
};

/** The app URL the AS hands the browser to for consent. */
export const consentUrlFor = (tenant: Pick<HcpOAuthTenant, 'consentOrigin' | 'consentPath'>) =>
    `${tenant.consentOrigin}${tenant.consentPath}`;
