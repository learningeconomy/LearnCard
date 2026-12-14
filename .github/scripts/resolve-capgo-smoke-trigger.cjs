const { parseDefaultChannel } = require('../../tools/capgo/readDefaultChannel.cjs');

const SHA = /^[0-9a-f]{40}$/;
const UPLOAD_JOB = 'Upload staging bundle / Upload CapGo Bundle';

// A successful workflow can mean "nothing to deploy". Require the actual upload
// job to have succeeded before associating a native smoke with the deploy.
const resolveCapgoSmokeTrigger = async ({ github, context }) => {
    const run = context.payload.workflow_run;
    const { owner, repo } = context.repo;
    const repository = `${owner}/${repo}`.toLowerCase();
    if (
        context.eventName !== 'workflow_run' ||
        context.payload.action !== 'completed' ||
        !run ||
        run.conclusion !== 'success' ||
        run.event !== 'push' ||
        run.head_branch !== 'main' ||
        run.repository?.full_name?.toLowerCase() !== repository ||
        run.head_repository?.full_name?.toLowerCase() !== repository ||
        !Number.isSafeInteger(run.id) ||
        run.id < 1 ||
        !SHA.test(run.head_sha || '') ||
        run.path !== '.github/workflows/capgo-staging.yml'
    )
        return { eligible: false };

    const jobs = await github.paginate(github.rest.actions.listJobsForWorkflowRun, {
        owner,
        repo,
        run_id: run.id,
        per_page: 100,
    });
    const upload = jobs.filter(job => job.name === UPLOAD_JOB);
    if (upload.length !== 1 || upload[0].conclusion !== 'success') return { eligible: false };

    const read = async path => {
        const { data } = await github.rest.repos.getContent({
            owner,
            repo,
            path,
            ref: run.head_sha,
        });
        if (Array.isArray(data) || data.type !== 'file' || data.encoding !== 'base64') {
            throw new Error(`Cannot read deployment metadata: ${path}`);
        }
        return Buffer.from(data.content, 'base64').toString('utf8');
    };
    const [config, manifest] = await Promise.all([
        read('apps/learn-card-app/capacitor.config.ts'),
        read('apps/learn-card-app/package.json'),
    ]);
    const channel = parseDefaultChannel(config);
    const { version } = JSON.parse(manifest);
    if (
        !channel ||
        !/^[a-zA-Z0-9._-]+$/.test(channel) ||
        typeof version !== 'string' ||
        !/^[a-zA-Z0-9._+-]+$/.test(version)
    ) {
        throw new Error('Cannot determine the deployed CapGo channel and bundle version.');
    }
    return {
        eligible: true,
        deploy_run_id: String(run.id),
        sha: run.head_sha,
        channel: `${channel}-staging`,
        bundle_version: `${version}-staging.${run.head_sha.slice(0, 7)}`,
    };
};
module.exports = { resolveCapgoSmokeTrigger };
