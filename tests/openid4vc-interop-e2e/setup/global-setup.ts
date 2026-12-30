/**
 * Vitest globalSetup for the OID4VC interop suite.
 *
 * Brings up the walt.id docker stack (issuer-api + verifier-api),
 * waits until both advertise their well-known metadata, then tears
 * everything down on exit. The stack is shared across every spec so
 * the (slow) cold-start cost is paid exactly once per `vitest run`.
 *
 * Opt out with `E2E_MANAGE_DOCKER=false` when you already have
 * walt.id running locally and just want to run the specs against it.
 */
import { execa } from 'execa';
import { WALTID_ISSUER_AVAILABLE, WALTID_ISSUER_SKIP_REASON } from './waltid-issuer-availability';

// walt.id prefixes OID4VCI metadata routes with `{standardVersion}` —
// metadata lives at `/draft13/.well-known/openid-credential-issuer`,
// NOT at the spec-bare `/.well-known/...` path. The plugin picks up
// the right URL automatically from each offer's `credential_issuer`
// field, so this probe only exists to confirm the service is up.
const ISSUER_METADATA = 'http://localhost:7002/draft13/.well-known/openid-credential-issuer';

// walt.id's verifier doesn't expose a root route — GET `/` returns
// 404. `/openid4vc/verify` is POST-only and returns 405 on GET, which
// is still enough to prove the listener is up.
const VERIFIER_PROBE = 'http://localhost:7003/openid4vc/verify';

// EUDI's Spring Boot actuator returns `{"status":"UP"}` once the
// application is fully booted (Netty reactor + DCQL config + signing
// keystore loaded). Cold start on arm64 emulating amd64 takes ~30s.
const EUDI_VERIFIER_HEALTH = 'http://localhost:7004/actuator/health';

const MANAGE_DOCKER = process.env.E2E_MANAGE_DOCKER !== 'false';
const COMPOSE_FILE = 'compose.yaml';

const fetchWithTimeout = async (url: string, timeout = 2_000): Promise<Response | null> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);

    try {
        return await fetch(url, { signal: ctrl.signal });
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
};

const isIssuerUp = async (): Promise<boolean> => {
    const res = await fetchWithTimeout(ISSUER_METADATA);
    if (!res || !res.ok) return false;

    // Sanity-check: the metadata we need exposes `credential_issuer`.
    try {
        const body = (await res.json()) as Record<string, unknown>;
        return typeof body.credential_issuer === 'string';
    } catch {
        return false;
    }
};

const isVerifierUp = async (): Promise<boolean> => {
    // `/openid4vc/verify` is POST-only. A GET that returns 405 (or
    // really any HTTP response) proves the listener is accepting
    // connections; `fetchWithTimeout` returns null on network error.
    const res = await fetchWithTimeout(VERIFIER_PROBE);
    return res !== null;
};

const isEudiVerifierUp = async (): Promise<boolean> => {
    const res = await fetchWithTimeout(EUDI_VERIFIER_HEALTH);
    if (!res || !res.ok) return false;
    try {
        const body = (await res.json()) as { status?: string };
        return body.status === 'UP';
    } catch {
        return false;
    }
};

const waitFor = async (
    name: string,
    probe: () => Promise<boolean>,
    timeoutMs = 120_000,
    intervalMs = 2_000
): Promise<void> => {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
        if (await probe()) {
            console.log(`  [interop] ${name} is up`);
            return;
        }
        await new Promise(r => setTimeout(r, intervalMs));
    }

    throw new Error(`[interop] ${name} did not come up within ${timeoutMs}ms`);
};

export async function setup() {
    const t0 = performance.now();

    if (MANAGE_DOCKER) {
        // The issuer services sit behind the `waltid-issuer` compose
        // profile because the image is gone from Docker Hub. Only start
        // them when the issuer specs are explicitly re-enabled.
        const profileArgs = WALTID_ISSUER_AVAILABLE ? ['--profile', 'waltid-issuer'] : [];
        console.log('[interop] docker compose up -d ...');
        await execa('docker', ['compose', '-f', COMPOSE_FILE, ...profileArgs, 'up', '-d'], {
            stdio: 'inherit',
        });
    } else {
        console.log('[interop] E2E_MANAGE_DOCKER=false — expecting stack already running');
    }

    if (!WALTID_ISSUER_AVAILABLE) {
        console.warn(WALTID_ISSUER_SKIP_REASON);
    }

    await Promise.all([
        ...(WALTID_ISSUER_AVAILABLE ? [waitFor('waltid-issuer', isIssuerUp)] : []),
        waitFor('waltid-verifier', isVerifierUp),
        // EUDI cold start can take longer on emulated arm64 — give it
        // a generous timeout. Tests opt out via E2E_SKIP_EUDI=1 if
        // they explicitly need a walt.id-only run.
        ...(process.env.E2E_SKIP_EUDI === '1'
            ? []
            : [waitFor('eudi-verifier', isEudiVerifierUp, 180_000)]),
    ]);

    console.log(`[interop] stack ready in ${((performance.now() - t0) / 1000).toFixed(1)}s`);

    return async () => {
        if (!MANAGE_DOCKER) {
            console.log('[interop] skipping docker teardown (E2E_MANAGE_DOCKER=false)');
            return;
        }

        console.log('[interop] docker compose down ...');
        const profileArgs = WALTID_ISSUER_AVAILABLE ? ['--profile', 'waltid-issuer'] : [];
        await execa('docker', ['compose', '-f', COMPOSE_FILE, ...profileArgs, 'down', '-v'], {
            stdio: 'inherit',
        });
    };
}
