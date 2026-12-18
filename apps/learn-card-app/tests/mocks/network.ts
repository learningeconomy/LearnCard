import type { Page } from '@playwright/test';
import path from 'path';
import { createTrpcMock, type BrainOutputs, type TrpcMock } from './trpc';

// A .zip HAR is a single self-contained artifact (manifest + response bodies).
// A plain .har path would instead scatter each body into a hash-named file.
const HAR_PATH = path.resolve(__dirname, 'har/issue.har.zip');

// Set PWHAR=update and run against the real docker stack to (re)record the HAR.
const RECORDING = process.env.PWHAR === 'update';

// All backend traffic on the local ports — brain (4000), cloud (4100), SSS (5100).
// Scoped by port so the app's own :3000 assets are untouched, but broad enough to
// catch non-tRPC calls too (e.g. did:web resolution at /users/<id>/did.json).
const BACKEND_URLS = /localhost:(4000|4100|5100)\//;

/**
 * Composes the mocked backend for a page:
 *  - HAR baseline replays the recorded auth/boot handshake + reads (or records
 *    them when PWHAR=update). This covers the finicky wallet-init dance verbatim.
 *  - A typed `createTrpcMock` layered on top (registered last → matched first)
 *    lets a test override specific tRPC procedures deterministically via the
 *    returned mock; unknown procedures fall through to the HAR baseline.
 *
 * In record mode the typed layer is not installed so every real call is captured.
 * Call this BEFORE navigating/logging in. Returns the mock for optional overrides.
 */
export const installNetwork = async (page: Page): Promise<TrpcMock> => {
    await page.routeFromHAR(HAR_PATH, {
        url: BACKEND_URLS,
        update: RECORDING,
        // Replay must fail loudly on an unrecorded, un-overridden backend call so
        // missing coverage surfaces instead of silently hanging.
        notFound: RECORDING ? 'fallback' : 'abort',
    });

    const trpc = createTrpcMock(page);
    if (!RECORDING) {
        // Both clients randomize challenge refill sizes. HAR matching includes
        // the request body, so recorded sizes cannot cover every auth bootstrap.
        let challenge = 0;
        trpc.on('utilities.getChallenges', input => {
            const amount = (input as { amount?: number } | undefined)?.amount ?? 100;
            return Array.from(
                { length: amount },
                () => `mock-challenge-${++challenge}`
            ) satisfies BrainOutputs['utilities']['getChallenges'];
        });
        // The global learner source can share a tRPC batch with boot/profile reads.
        trpc.on(
            'campaigns.getMyCampaigns',
            () => [] satisfies BrainOutputs['campaigns']['getMyCampaigns']
        );
        // The telemetry-consent read (LC-2297) can share an LCA batch with notifications
        // and other reads. A batch is only mocked when every procedure in it has a handler,
        // so without this default a mixed batch falls through to the HAR, which never
        // recorded it, and is aborted (e.g. the inbox silently keeps stale notifications).
        // Same values the HAR recorded for standalone calls, so specs that relied on them see
        // no change; specs can still override it with their own `mock.on`.
        trpc.on('preferences.getPreferencesForDid', () => ({
            aiEnabled: true,
            aiAutoDisabled: false,
            analyticsEnabled: true,
            analyticsAutoDisabled: false,
            bugReportsEnabled: true,
            isMinor: false,
        }));
        // LC-2419: deleting a credential also withdraws the My info entries drawn from it
        // (hcp.v1.credentials.forget). That call can join a batch with the sample-removal
        // cleanup (contracts.deleteCredentialFromAllContracts), and a batch falls through to
        // the HAR, which never recorded HCP, and is aborted unless every procedure has a
        // handler. Answer it like a brain with nothing to withdraw.
        trpc.on('hcp.v1.credentials.forget', () => ({ withdrawn: [] }));
        // The Your info card (LC-2462) reads hcp.v1.entries.list on Privacy & Data, and that
        // read can share a brain batch with contracts.getAllContractRequestsForProfile.
        // Without a default the batch falls through to the HAR and is aborted, which
        // leaves Pending invitations on its error state. Specs can still override it.
        trpc.on(
            'hcp.v1.entries.list',
            () =>
                ({
                    subject: { id: 'did:key:mock-hcp-subject' },
                    entries: [],
                    truncated: false,
                }) satisfies BrainOutputs['hcp']['v1']['entries']['list']
        );
        // The Data Sharing drawer also reads the grant lists and the audit log, which
        // join the same brain batch as contracts.getAllContractRequestsForProfile.
        // Without defaults that batch is aborted and pending invitations never load.
        trpc.on(
            'hcp.v1.grants.list',
            () => [] satisfies BrainOutputs['hcp']['v1']['grants']['list']
        );
        trpc.on(
            'hcp.v1.audit.list',
            () =>
                ({
                    events: [],
                    nextCursor: null,
                }) satisfies BrainOutputs['hcp']['v1']['audit']['list']
        );
        await trpc.install();
    }

    // Opt-in diagnostics: `PWNETLOG=1` prints aborted backend calls + page errors
    // so a failing mocked flow reveals which request/exception is uncovered.
    if (process.env.PWNETLOG) {
        page.on('requestfailed', req => {
            const url = req.url();
            if (/localhost:(4000|4100|5100)|\/(trpc|api|keys|xapi)\b/.test(url)) {
                console.log('[mock:requestfailed]', req.method(), url, req.failure()?.errorText);
            }
        });
        page.on('console', msg => {
            if (msg.type() === 'error') console.log('[mock:console.error]', msg.text());
        });
        page.on('pageerror', err => console.log('[mock:pageerror]', err.message));
    }

    return trpc;
};

export { ABORT } from './trpc';
