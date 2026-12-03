const FULL_SHA = /^[0-9a-f]{40}$/;
const isFullSha = value => typeof value === 'string' && value.length === 40 && FULL_SHA.test(value);
const TRUSTED_PERMISSIONS = new Set(['write', 'maintain', 'admin']);
const REVIEW_DECISIONS = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);

/**
 * Authorize an immutable source revision before the credentialed native jobs.
 * A PR approval is an explicit trust decision for all of its build/test code,
 * including install hooks and signing scripts; it is not a code sandbox.
 */
const resolveDeviceFarmTarget = async ({ github, context, prNumber = '', reviewedSha = '' }) => {
    if (
        context.ref !== 'refs/heads/main' ||
        !['schedule', 'workflow_dispatch'].includes(context.eventName) ||
        !isFullSha(context.sha)
    ) {
        throw new Error('Dispatch the trusted Device Farm workflow from main.');
    }

    const workflowSha = context.sha;
    if (!prNumber && !reviewedSha) {
        return { sha: workflowSha, workflow_sha: workflowSha, pr_number: '', approved_by: '' };
    }
    if (
        context.eventName !== 'workflow_dispatch' ||
        !/^[1-9][0-9]*$/.test(prNumber) ||
        !Number.isSafeInteger(Number(prNumber)) ||
        String(Number(prNumber)) !== prNumber ||
        !isFullSha(reviewedSha)
    ) {
        throw new Error(
            'Supply both a PR number and its full, lowercase 40-character reviewed SHA.'
        );
    }

    const { owner, repo } = context.repo;
    const repository = `${owner}/${repo}`.toLowerCase();
    const pull_number = Number(prNumber);
    const { data: pull } = await github.rest.pulls.get({ owner, repo, pull_number });
    if (
        pull.state !== 'open' ||
        pull.base.ref !== 'main' ||
        pull.base.repo?.full_name?.toLowerCase() !== repository ||
        pull.head.repo?.full_name?.toLowerCase() !== repository ||
        pull.head.repo?.fork !== false
    ) {
        throw new Error(
            'Only open, same-repository PRs targeting main are eligible; forks are refused.'
        );
    }
    if (pull.head.sha !== reviewedSha) {
        throw new Error(
            'The reviewed SHA must match the current PR head. Re-review after new commits.'
        );
    }

    // GitHub returns reviews oldest first. Comments do not revoke a decision;
    // a later request for changes or dismissal must not revive an old approval.
    const reviews = await github.paginate(github.rest.pulls.listReviews, {
        owner,
        repo,
        pull_number,
        per_page: 100,
    });
    const decisions = new Map();
    for (const review of reviews) {
        if (
            review.user?.type !== 'User' ||
            !review.user.login ||
            review.user.login.toLowerCase() === pull.user.login.toLowerCase() ||
            !REVIEW_DECISIONS.has(review.state)
        ) {
            continue;
        }
        decisions.set(review.user.login.toLowerCase(), review);
    }

    let approver;
    for (const review of decisions.values()) {
        const { data } = await github.rest.repos.getCollaboratorPermissionLevel({
            owner,
            repo,
            username: review.user.login,
        });
        if (!TRUSTED_PERMISSIONS.has(data.permission)) continue;
        if (review.state === 'CHANGES_REQUESTED') {
            throw new Error(
                `Resolve the outstanding request for changes from ${review.user.login}.`
            );
        }
        if (review.state === 'APPROVED' && review.commit_id === reviewedSha) approver = review;
    }
    if (!approver) {
        throw new Error('A non-author maintainer must approve this exact SHA before a device run.');
    }

    return {
        sha: reviewedSha,
        workflow_sha: workflowSha,
        pr_number: String(pull_number),
        approved_by: approver.user.login,
    };
};

module.exports = { resolveDeviceFarmTarget };
