export const RECOGNITION_OAUTH_PATH = '/recognition/oauth';
export const RECOGNITION_OAUTH_AUTHORIZE_PATH = RECOGNITION_OAUTH_PATH + '/authorize';
export const RECOGNITION_OAUTH_TOKEN_PATH = RECOGNITION_OAUTH_PATH + '/token';
export const RECOGNITION_OAUTH_REVOCATION_PATH = RECOGNITION_OAUTH_PATH + '/revoke';
export const RECOGNITION_OAUTH_JWKS_PATH = RECOGNITION_OAUTH_PATH + '/jwks.json';
export const RECOGNITION_OAUTH_METADATA_PATH =
    '/.well-known/oauth-authorization-server' + RECOGNITION_OAUTH_PATH;
export const RECOGNITION_OAUTH_SCOPE = 'recognition:draft';
export const DEFAULT_RECOGNITION_CIMD_ORIGINS = [
    'https://chatgpt.com',
    'https://claude.ai',
] as const;

export type RecognitionOAuthUrls = {
    issuerUrl: string;
    resourceUrl: string;
    consentUrl: string;
    /** Local browser development only. The issuer and resource still require HTTPS. */
    allowLoopbackConsent?: boolean;
};

const readUrl = (value: string, label: string, allowLoopback = false): URL => {
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        throw new TypeError('Set a valid ' + label);
    }
    const loopback = allowLoopback && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//.test(value);
    if (
        (url.protocol !== 'https:' && !loopback) ||
        url.username ||
        url.password ||
        value.includes('?') ||
        value.includes('#')
    ) {
        throw new TypeError('Set a plain HTTPS URL for ' + label);
    }
    return url;
};

export const validateRecognitionOAuthUrls = ({
    issuerUrl,
    resourceUrl,
    consentUrl,
    allowLoopbackConsent,
}: RecognitionOAuthUrls): RecognitionOAuthUrls => {
    const issuer = readUrl(issuerUrl, 'Recognition issuer');
    const resource = readUrl(resourceUrl, 'Recognition resource');
    const consent = readUrl(consentUrl, 'Recognition consent', allowLoopbackConsent);

    if (issuer.pathname !== RECOGNITION_OAUTH_PATH || issuer.href !== issuerUrl) {
        throw new TypeError('The Recognition issuer must use the canonical /recognition/oauth URL');
    }
    if (resource.pathname !== '/' || resource.origin === issuer.origin) {
        throw new TypeError('The Recognition resource must use a dedicated HTTPS origin');
    }
    if (consent.pathname !== '/recognition/connect') {
        throw new TypeError('The Recognition consent URL must use /recognition/connect');
    }

    return { issuerUrl: issuer.href, resourceUrl: resource.href, consentUrl: consent.href };
};

export const validateRecognitionCimdOrigins = (origins: readonly string[]): ReadonlySet<string> => {
    if (!origins.length) throw new TypeError('Configure trusted Recognition CIMD origins');
    return new Set(
        origins.map(value => {
            const url = readUrl(value, 'Recognition CIMD origin');
            if (url.pathname !== '/') throw new TypeError('Trusted CIMD entries must be origins');
            return url.origin;
        })
    );
};
