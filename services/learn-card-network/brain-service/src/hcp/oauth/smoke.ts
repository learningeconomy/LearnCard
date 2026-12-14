/**
 * Post-deploy smoke for one HCP OAuth tenant host (LC-2464). Read-only: four unauthenticated
 * requests, no tokens, no writes. `scripts/hcp-oauth-smoke.ts` is the CLI.
 *
 *  - GET  /.well-known/oauth-authorization-server     200, `issuer` is the base URL
 *  - GET  /.well-known/oauth-protected-resource/mcp   200, `resource` is `<base>/mcp`
 *  - GET  /.well-known/jwks.json                      200, every key EC P-384 ES384
 *  - POST /mcp without a token                        401 with a Bearer challenge
 */
export type HcpOAuthSmokeCheck = { name: string; ok: boolean; detail: string };

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const trim = (url: string) => url.replace(/\/$/, '');

const readJson = async (response: Response): Promise<Record<string, unknown> | null> => {
    try {
        const body: unknown = await response.json();
        return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
    } catch {
        return null;
    }
};

const b64urlLength = (value: unknown) =>
    typeof value === 'string' ? Buffer.from(value, 'base64url').length : -1;

export const runHcpOAuthSmoke = async (
    baseUrl: string,
    fetchImpl: FetchLike = fetch
): Promise<HcpOAuthSmokeCheck[]> => {
    const base = trim(new URL(baseUrl).toString());
    const resource = `${base}/mcp`;
    const checks: HcpOAuthSmokeCheck[] = [];
    const check = async (name: string, run: () => Promise<string | null>): Promise<void> => {
        try {
            const problem = await run();
            checks.push({ name, ok: problem === null, detail: problem ?? 'ok' });
        } catch (error) {
            checks.push({ name, ok: false, detail: (error as Error).message });
        }
    };
    const get = (path: string) =>
        fetchImpl(`${base}${path}`, {
            headers: { accept: 'application/json' },
            redirect: 'manual',
        });

    await check('GET /.well-known/oauth-authorization-server', async () => {
        const response = await get('/.well-known/oauth-authorization-server');
        if (response.status !== 200) return `status ${response.status}, expected 200`;
        const body = await readJson(response);
        if (body?.issuer !== base) return `issuer ${String(body?.issuer)}, expected ${base}`;
        return null;
    });

    await check('GET /.well-known/oauth-protected-resource/mcp', async () => {
        const response = await get('/.well-known/oauth-protected-resource/mcp');
        if (response.status !== 200) return `status ${response.status}, expected 200`;
        const body = await readJson(response);
        if (body?.resource !== resource)
            return `resource ${String(body?.resource)}, expected ${resource}`;
        return null;
    });

    await check('GET /.well-known/jwks.json (P-384)', async () => {
        const response = await get('/.well-known/jwks.json');
        if (response.status !== 200) return `status ${response.status}, expected 200`;
        const keys = (await readJson(response))?.keys;
        if (!Array.isArray(keys) || keys.length === 0) return 'no keys';
        for (const key of keys as Record<string, unknown>[]) {
            if (key.kty !== 'EC' || key.crv !== 'P-384' || key.alg !== 'ES384')
                return `key ${String(key.kid)} is ${String(key.kty)} ${String(key.crv)} ${String(key.alg)}, expected EC P-384 ES384`;
            if (b64urlLength(key.x) !== 48 || b64urlLength(key.y) !== 48)
                return `key ${String(key.kid)} coordinates are not 48 bytes`;
            if ('d' in key) return `key ${String(key.kid)} publishes a private part`;
        }
        return null;
    });

    await check('POST /mcp without a token is 401', async () => {
        const response = await fetchImpl(`${base}/mcp`, {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/json',
                accept: 'application/json, text/event-stream',
            },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        });
        if (response.status !== 401) return `status ${response.status}, expected 401`;
        const challenge = response.headers.get('www-authenticate') ?? '';
        if (!/^Bearer\b/i.test(challenge)) return `WWW-Authenticate "${challenge}" is not Bearer`;
        return null;
    });

    return checks;
};
