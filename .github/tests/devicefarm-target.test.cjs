const assert = require('node:assert/strict');
const { test } = require('node:test');
const { resolveDeviceFarmTarget } = require('../scripts/resolve-devicefarm-target.cjs');

const mainSha = '1'.repeat(40);
const sourceSha = '2'.repeat(40);
const repository = { full_name: 'learningeconomy/LearnCard', fork: false };
const fixture = () => {
    const pull = {
        state: 'open',
        user: { login: 'author' },
        base: { ref: 'main', repo: { ...repository } },
        head: { sha: sourceSha, repo: { ...repository } },
    };
    const approval = {
        user: { login: 'reviewer', type: 'User' },
        state: 'APPROVED',
        commit_id: sourceSha,
    };
    const calls = [];
    const reviews = [approval];
    const permissions = { reviewer: 'write' };
    const listReviews = () => {};
    const github = {
        rest: {
            pulls: {
                get: async input => {
                    calls.push(['pull', input]);
                    return { data: pull };
                },
                listReviews,
            },
            repos: {
                getCollaboratorPermissionLevel: async input => {
                    calls.push(['permission', input]);
                    return { data: { permission: permissions[input.username] ?? 'read' } };
                },
            },
        },
        paginate: async (method, input) => {
            assert.equal(method, listReviews);
            assert.equal(input.per_page, 100);
            calls.push(['reviews', input]);
            return reviews;
        },
    };
    const args = {
        github,
        context: {
            ref: 'refs/heads/main',
            eventName: 'workflow_dispatch',
            sha: mainSha,
            repo: { owner: 'learningeconomy', repo: 'LearnCard' },
        },
        prNumber: '2034',
        reviewedSha: sourceSha,
    };
    return { args, pull, approval, reviews, permissions, calls };
};

test('scheduled/default manual runs pin the workflow commit without a PR lookup', async () => {
    for (const eventName of ['schedule', 'workflow_dispatch']) {
        const { args, calls } = fixture();
        args.context.eventName = eventName;
        args.prNumber = '';
        args.reviewedSha = '';
        assert.deepEqual(await resolveDeviceFarmTarget(args), {
            sha: mainSha,
            workflow_sha: mainSha,
            pr_number: '',
            approved_by: '',
        });
        assert.deepEqual(calls, []);
    }
});

test('authorizes the reviewed same-repository SHA, including a draft PR', async () => {
    const { args, pull, calls } = fixture();
    pull.draft = true;
    assert.deepEqual(await resolveDeviceFarmTarget(args), {
        sha: sourceSha,
        workflow_sha: mainSha,
        pr_number: '2034',
        approved_by: 'reviewer',
    });
    assert.deepEqual(calls[0], [
        'pull',
        { owner: 'learningeconomy', repo: 'LearnCard', pull_number: 2034 },
    ]);
});

test('rejects branch dispatches, other events, and malformed or partial input before API access', async () => {
    const mutations = [
        args => (args.context.ref = 'refs/heads/a-pr'),
        args => (args.context.eventName = 'pull_request_target'),
        args => (args.context.sha = 'main'),
        args => (args.prNumber = ''),
        args => (args.reviewedSha = ''),
        args => (args.reviewedSha = '2'.repeat(7)),
        args => (args.reviewedSha = 'A'.repeat(40)),
        args => (args.reviewedSha = `${sourceSha}\nanything`),
        args => (args.reviewedSha = `${sourceSha}\n`),
        args => (args.prNumber = '2034; anything'),
        args => (args.prNumber = '2034\n'),
        args => (args.prNumber = '-1'),
        args => (args.prNumber = '9007199254740992'),
        args => (args.context.eventName = 'schedule'),
    ];
    for (const mutate of mutations) {
        const { args, calls } = fixture();
        mutate(args);
        await assert.rejects(resolveDeviceFarmTarget(args));
        assert.deepEqual(calls, []);
    }
});

test('refuses forks, deleted heads, closed PRs, other bases, and changed PR heads', async () => {
    for (const mutate of [
        pull => (pull.head.repo.full_name = 'outside/LearnCard'),
        pull => (pull.head.repo.fork = true),
        pull => (pull.head.repo = null),
        pull => (pull.state = 'closed'),
        pull => (pull.base.ref = 'release'),
        pull => (pull.base.repo.full_name = 'outside/LearnCard'),
        pull => (pull.head.sha = '3'.repeat(40)),
    ]) {
        const { args, pull, calls } = fixture();
        mutate(pull);
        await assert.rejects(resolveDeviceFarmTarget(args));
        assert.equal(calls.length, 1);
    }
});

test('does not accept old-commit approvals, self reviews, bots, or read/triage access', async () => {
    for (const mutate of [
        input => (input.approval.commit_id = mainSha),
        input => (input.approval.user.login = 'author'),
        input => (input.approval.user.type = 'Bot'),
        input => (input.permissions.reviewer = 'read'),
        input => (input.permissions.reviewer = 'triage'),
        input => (input.reviews.length = 0),
    ]) {
        const input = fixture();
        mutate(input);
        await assert.rejects(resolveDeviceFarmTarget(input.args), /must approve/);
    }
});

test('honors review dismissal/revocation while comments do not revoke approval', async () => {
    for (const state of ['DISMISSED', 'CHANGES_REQUESTED']) {
        const { args, approval, reviews } = fixture();
        reviews.push({ ...approval, state });
        await assert.rejects(resolveDeviceFarmTarget(args));
    }
    const { args, approval, reviews } = fixture();
    reviews.push({ ...approval, state: 'COMMENTED' });
    assert.equal((await resolveDeviceFarmTarget(args)).approved_by, 'reviewer');
});

test('a second maintainer request for changes blocks another approval', async () => {
    const { args, reviews, permissions } = fixture();
    reviews.push({ user: { login: 'second', type: 'User' }, state: 'CHANGES_REQUESTED' });
    permissions.second = 'maintain';
    await assert.rejects(resolveDeviceFarmTarget(args), /request for changes from second/);
});

test('rechecks current collaborator access and fails closed on API errors', async () => {
    for (const target of ['pull', 'reviews', 'permission']) {
        const { args } = fixture();
        const reject = async () => {
            throw new Error('API unavailable');
        };
        if (target === 'pull') args.github.rest.pulls.get = reject;
        else if (target === 'reviews') args.github.paginate = reject;
        else args.github.rest.repos.getCollaboratorPermissionLevel = reject;
        await assert.rejects(resolveDeviceFarmTarget(args), /API unavailable/);
    }
});
