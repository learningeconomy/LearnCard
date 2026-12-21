/**
 * LC-2464 post-deploy smoke for an HCP OAuth tenant host. Read-only.
 *
 *   bun scripts/hcp-oauth-smoke.ts https://auth.staging.network.learncard.com
 *
 * Exits 1 if any check fails, 2 on bad usage.
 */
import { runHcpOAuthSmoke } from '../src/hcp/oauth/smoke';

const baseUrl = process.argv[2];
if (!baseUrl || !/^https?:\/\//.test(baseUrl)) {
    console.error(
        'Usage: bun scripts/hcp-oauth-smoke.ts <base URL, e.g. https://auth.example.com>'
    );
    process.exit(2);
}

const checks = await runHcpOAuthSmoke(baseUrl);
for (const check of checks)
    console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}  ${check.detail}`);
const failed = checks.filter(check => !check.ok).length;
console.log(
    failed ? `${failed} of ${checks.length} checks failed` : `all ${checks.length} checks passed`
);
process.exit(failed ? 1 : 0);
