const { resolveDeployRange } = require('./resolve-deploy-range.cjs');

/** Must match `name:` of the deploy-ai-passport-mcp-staging job in deploy.yml. */
const STAGING_JOB_NAME = 'Deploy AI Passport MCP (Staging)';
const JOBS_PAGE_SIZE = 100;
const MAX_JOBS_PAGES = 3;
// Each candidate run costs one jobs lookup. Past this many, redeploying is cheaper than
// scanning further, and a staging redeploy is idempotent.
const MAX_RUN_LOOKUPS = 50;

/**
 * The comparison base for the MCP staging job: the newest successful automatic Deploy
 * ancestor in which this job itself succeeded. The shared Deploy baseline can't be used
 * because a successful Deploy that skipped this job (switch off, nothing affected) would
 * otherwise acknowledge MCP changes that were never deployed. With no such run, or when
 * history can't be read, resolveDeployRange falls back to the empty tree, so every project
 * is affected and the job deploys once to catch up.
 */
const resolveMcpStagingRange = async ({ github, repo, head, runId, cwd, warn }) => {
    let lookups = 0;
    const stagingJobSucceeded = async run => {
        if (lookups >= MAX_RUN_LOOKUPS) throw new Error('MCP staging job history limit.');
        lookups += 1;
        for (let page = 1; page <= MAX_JOBS_PAGES; page += 1) {
            const { data } = await github.rest.actions.listJobsForWorkflowRun({
                ...repo,
                run_id: run.id,
                filter: 'latest',
                per_page: JOBS_PAGE_SIZE,
                page,
            });
            if (!Array.isArray(data.jobs)) throw new Error('Invalid workflow jobs response.');
            if (data.jobs.some(job => job.name === STAGING_JOB_NAME && job.conclusion === 'success')) {
                return true;
            }
            if (data.jobs.length < JOBS_PAGE_SIZE) return false;
        }
        return false;
    };
    return resolveDeployRange({
        github,
        repo,
        head,
        runId,
        release: false,
        acceptRun: stagingJobSucceeded,
        cwd,
        warn,
    });
};

module.exports = { resolveMcpStagingRange, STAGING_JOB_NAME, MAX_RUN_LOOKUPS };
