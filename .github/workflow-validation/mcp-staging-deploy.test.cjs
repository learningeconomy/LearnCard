const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const test = require('node:test');
const yaml = require('js-yaml');

const root = path.resolve(__dirname, '../..');
const text = readFileSync(path.join(root, '.github/workflows/deploy.yml'), 'utf8');
const workflow = yaml.load(text);
const job = workflow.jobs['deploy-ai-passport-mcp-staging'];
const stepRun = name => job.steps.find(s => s.name === name || s.id === name).run;
const selection = workflow.jobs['determine-affected'].steps.find(s => s.id === 'mcp-staging-env').run;

function fixture(t) {
    const dir = mkdtempSync(path.join(tmpdir(), 'mcp-staging-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}
function run(script, env, dir, cwd = root) {
    return spawnSync('bash', ['-euo', 'pipefail', '-c', script], {
        cwd, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, ...env },
    });
}
function git(cwd, ...args) {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
}

// Two commits: the second touches `changed` (the workflow file or an unrelated file).
function repo(t, changed) {
    const dir = fixture(t);
    mkdirSync(path.join(dir, '.github/workflows'), { recursive: true });
    writeFileSync(path.join(dir, '.github/workflows/deploy.yml'), 'a\n');
    writeFileSync(path.join(dir, 'other.txt'), 'a\n');
    git(dir, 'init', '-q');
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'base');
    writeFileSync(path.join(dir, changed), 'b\n');
    git(dir, 'commit', '-qam', 'change');
    return { dir, base: git(dir, 'rev-parse', 'HEAD~1'), head: git(dir, 'rev-parse', 'HEAD') };
}

// [event, flag, release, manual, target, affected, changed file, expected deploy]
for (const [event, flag, release, manual, target, affected, changed, expected] of [
    ['push', '', 'false', '', '', 'ai-passport-backend', 'other.txt', 'false'],
    ['push', 'true', 'false', '', '', 'ai-passport-backend', 'other.txt', 'true'],
    ['push', 'true', 'false', '', '', 'learn-card-app,ai-passport-backend', 'other.txt', 'true'],
    ['push', 'true', 'false', '', '', 'ai-passport-backend-extra', 'other.txt', 'false'],
    ['push', 'true', 'false', '', '', 'learn-card-app', 'other.txt', 'false'],
    ['push', 'true', 'false', '', '', '', 'other.txt', 'false'],
    ['push', 'true', 'false', '', '', '', '.github/workflows/deploy.yml', 'true'],
    ['push', '', 'false', '', '', '', '.github/workflows/deploy.yml', 'false'],
    ['push', 'true', 'true', '', '', 'ai-passport-backend', 'other.txt', 'false'],
    ['workflow_dispatch', '', 'false', 'true', 'staging', '', 'other.txt', 'true'],
    ['workflow_dispatch', 'true', 'false', 'false', 'staging', '', 'other.txt', 'false'],
    ['workflow_dispatch', '', 'false', 'true', 'production', '', 'other.txt', 'false'],
]) {
    test(`selection ${event}/flag=${flag}/release=${release}/manual=${manual}/${target}/${affected || 'none'}/${changed} -> ${expected}`, t => {
        const { dir, base, head } = repo(t, changed);
        const output = path.join(dir, 'gh-output');
        writeFileSync(output, '');
        const result = run(selection, {
            EVENT_NAME: event, MCP_STAGING_DEPLOY_ENABLED: flag, IS_RELEASE: release, DEPLOY_MCP: manual,
            TARGET_ENVIRONMENT: target, AFFECTED: affected, NX_BASE: base, NX_HEAD: head, GITHUB_OUTPUT: output,
        }, dir, dir);
        assert.equal(result.status, 0, result.stderr);
        assert.equal(readFileSync(output, 'utf8').trim(), `mcp_staging_deploy=${expected}`);
    });
}

test('selection deploys when the compared range cannot be diffed', t => {
    const { dir } = repo(t, 'other.txt');
    const output = path.join(dir, 'gh-output');
    writeFileSync(output, '');
    const result = run(selection, {
        EVENT_NAME: 'push', MCP_STAGING_DEPLOY_ENABLED: 'true', IS_RELEASE: 'false', DEPLOY_MCP: '', TARGET_ENVIRONMENT: '',
        AFFECTED: '', NX_BASE: 'missing-base', NX_HEAD: 'missing-head', GITHUB_OUTPUT: output,
    }, dir, dir);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(output, 'utf8').trim(), 'mcp_staging_deploy=true');
    assert.match(result.stdout, /::warning::Couldn't compare deploy\.yml/);
    assert.doesNotMatch(result.stdout, /deploy\.yml changed in/);
});

test('selection says deploy.yml changed only when git reports a difference', t => {
    const { dir, base, head } = repo(t, '.github/workflows/deploy.yml');
    const output = path.join(dir, 'gh-output');
    writeFileSync(output, '');
    const result = run(selection, {
        EVENT_NAME: 'push', MCP_STAGING_DEPLOY_ENABLED: 'true', IS_RELEASE: 'false', DEPLOY_MCP: '', TARGET_ENVIRONMENT: '',
        AFFECTED: '', NX_BASE: base, NX_HEAD: head, GITHUB_OUTPUT: output,
    }, dir, dir);
    assert.match(result.stdout, /deploy\.yml changed in/);
    assert.doesNotMatch(result.stdout, /::warning::/);
});

const prodRole = readFileSync(path.join(root, 'services/ai-passport-backend/fly.mcp.toml'), 'utf8')
    .match(/AWS_ROLE_ARN\s*=\s*"([^"]+)"/)[1];
const good = {
    FLY_API_TOKEN: 'synthetic', PINNED_APP: 'mcp-learncard-staging',
    MCP_AWS_ROLE_ARN: 'arn:aws:iam::111111111111:role/staging-runtime',
    MCP_BEDROCK_GUARDRAIL_ID: 'gr-staging', MCP_BEDROCK_GUARDRAIL_VERSION: '3',
    MCP_QDRANT_HOST: 'qdrant.internal', MCP_QDRANT_PORT: '', MCP_QDRANT_HTTPS: 'true', MCP_QDRANT_PREFIX: 'stg',
    MCP_MONGO_DB: '', MCP_REDIS_PREFIX: '', MCP_LLM_PROVIDER: '', MCP_EMBEDDINGS_PROVIDER: '', MCP_EMBEDDINGS_READ_GENERATION: '',
    MCP_EMBEDDINGS_WRITE_GENERATION: '', MCP_EMBEDDINGS_DUAL_WRITE: '', MCP_BEDROCK_EMBEDDINGS_ENABLED: '',
};
function validate(t, overrides = {}) {
    const dir = fixture(t);
    const output = path.join(dir, 'gh-output');
    writeFileSync(output, '');
    const result = run(stepRun('fly-target'), { ...good, ...overrides, RUNNER_TEMP: dir, GITHUB_OUTPUT: output }, dir);
    return { result, dir, output };
}

test('validate passes and passes only the vars that are set, as --env pairs', t => {
    const { result, dir, output } = validate(t);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(
        readFileSync(path.join(dir, 'mcp-staging-env-overrides'), 'utf8'),
        [
            '--env', `AWS_ROLE_ARN=${good.MCP_AWS_ROLE_ARN}`,
            '--env', 'BEDROCK_GUARDRAIL_ID=gr-staging',
            '--env', 'BEDROCK_GUARDRAIL_VERSION=3',
            '--env', 'QDRANT_HOST=qdrant.internal',
            '--env', 'QDRANT_HTTPS=true',
            '--env', 'QDRANT_PREFIX=stg', '',
        ].join('\n'),
    );
    assert.equal(
        readFileSync(path.join(dir, 'mcp-staging-env-names'), 'utf8'),
        'AWS_ROLE_ARN\nBEDROCK_GUARDRAIL_ID\nBEDROCK_GUARDRAIL_VERSION\nQDRANT_HOST\nQDRANT_HTTPS\nQDRANT_PREFIX\n',
    );
    const out = readFileSync(output, 'utf8');
    assert.match(out, /^app=mcp-learncard-staging$/m);
    assert.match(out, /^issuer=https:\/\/staging-lca-backend\.fly\.dev\/$/m);
    assert.match(out, /^resource=https:\/\/mcp-learncard-staging\.fly\.dev\/$/m);
    assert.doesNotMatch(result.stdout + result.stderr, /staging-runtime/, 'the log names env keys, not values');
});

// The manual runbook passes MONGO_DB with --env, so CI has to carry it too (name map: MCP_MONGO_DB -> MONGO_DB).
test('validate passes MONGO_DB through as --env when MCP_MONGO_DB is set', t => {
    const { result, dir } = validate(t, { MCP_MONGO_DB: 'staging_db' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const overrides = readFileSync(path.join(dir, 'mcp-staging-env-overrides'), 'utf8').split('\n');
    assert.ok(overrides.includes('MONGO_DB=staging_db'));
    assert.ok(readFileSync(path.join(dir, 'mcp-staging-env-names'), 'utf8').split('\n').includes('MONGO_DB'));
});

test('validate passes embedding settings through when set', t => {
    const { result, dir } = validate(t, {
        MCP_EMBEDDINGS_READ_GENERATION: 'nova1024v1', MCP_EMBEDDINGS_DUAL_WRITE: 'false', MCP_REDIS_PREFIX: 'stg:redis',
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const overrides = readFileSync(path.join(dir, 'mcp-staging-env-overrides'), 'utf8');
    for (const pair of ['EMBEDDINGS_READ_GENERATION=nova1024v1', 'EMBEDDINGS_DUAL_WRITE=false', 'REDIS_PREFIX=stg:redis']) {
        assert.ok(overrides.split('\n').includes(pair), pair);
    }
});

for (const missing of ['MCP_AWS_ROLE_ARN', 'MCP_BEDROCK_GUARDRAIL_ID', 'MCP_BEDROCK_GUARDRAIL_VERSION', 'MCP_QDRANT_HOST', 'FLY_API_TOKEN']) {
    test(`validate fails without ${missing}`, t => {
        const { result } = validate(t, { [missing]: '' });
        assert.equal(result.status, 1, result.stdout + result.stderr);
        assert.match(result.stdout, new RegExp(missing));
    });
}

for (const [label, overrides] of [
    ['the production role ARN', { MCP_AWS_ROLE_ARN: prodRole }],
    ['a DRAFT guardrail version', { MCP_BEDROCK_GUARDRAIL_VERSION: 'DRAFT' }],
    ['a loopback Qdrant host', { MCP_QDRANT_HOST: '127.0.0.1' }],
    ['a Qdrant URL', { MCP_QDRANT_HOST: 'https://qdrant.internal' }],
    ['a bad Qdrant port', { MCP_QDRANT_PORT: '70000' }],
    ['a bad Qdrant TLS flag', { MCP_QDRANT_HTTPS: 'yes' }],
    ['a bad Redis prefix', { MCP_REDIS_PREFIX: 'bad prefix' }],
    ['a multi-line value', { MCP_QDRANT_PREFIX: 'a\nb' }],
    ['a production Fly app', { PINNED_APP: 'mcp-learncard' }],
]) {
    test(`validate rejects ${label}`, t => {
        const { result } = validate(t, overrides);
        assert.equal(result.status, 1, result.stdout + result.stderr);
    });
}

const secretsFor = names => JSON.stringify(names.map(Name => ({ Name })));
const bootSecrets = 'MONGO_URI SEED JWT_SECRET REDIS_HOST REDIS_PORT AI_PRIVACY_KEY'.split(' ');
// One machine on the live app. `env` keys mirror a real machine: toml [env], the --env flags of the
// last deploy, and the two keys Fly adds.
const liveEnv = [
    'AWS_REGION', 'DOMAIN', 'MCP_SERVER_URL', 'LEARNCARD_DID_WEB', 'FLY_PROCESS_GROUP', 'PRIMARY_REGION',
    'AWS_ROLE_ARN', 'BEDROCK_GUARDRAIL_ID', 'BEDROCK_GUARDRAIL_VERSION', 'QDRANT_HOST', 'QDRANT_HTTPS', 'QDRANT_PREFIX',
];
const machinesFor = (env, group = 'app') => JSON.stringify([
    { config: { image: 'x', env: Object.fromEntries(env.map(k => [k, 'v'])), metadata: { fly_process_group: group } } },
]);
function drift(t, { secrets = bootSecrets, machines = machinesFor(liveEnv), managed = 'AWS_ROLE_ARN\nBEDROCK_GUARDRAIL_ID\nBEDROCK_GUARDRAIL_VERSION\nQDRANT_HOST\nQDRANT_HTTPS\nQDRANT_PREFIX\n', fail = '' } = {}) {
    const dir = fixture(t);
    writeFileSync(path.join(dir, 'managed'), managed);
    writeFileSync(path.join(dir, 'flyctl'), `#!/usr/bin/env bash
[[ "$FAIL" == "$1 $2" ]] && exit 23
case "$1 $2" in
  "secrets list") printf '%s\\n' "$FAKE_SECRETS" ;;
  "machines list") printf '%s\\n' "$FAKE_MACHINES" ;;
  *) exit 99 ;;
esac
`, { mode: 0o755 });
    return run(stepRun('Check Fly secrets and env drift'), {
        FLY_APP: 'fixture', MANAGED: path.join(dir, 'managed'), FAIL: fail,
        FAKE_SECRETS: secretsFor(secrets), FAKE_MACHINES: machines,
    }, dir);
}

test('drift guard passes when every live env key is in the toml or passed by this deploy', t => {
    const result = drift(t);
    assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('drift guard passes for an app with no machines yet', t => {
    assert.equal(drift(t, { machines: '[]' }).status, 0);
});

test('drift guard ignores Fly-added keys and other process groups', t => {
    const result = drift(t, { machines: machinesFor([...liveEnv, 'FLY_REGION', 'SOMETHING_ELSE'], 'worker') });
    assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('drift guard names a live env key this deploy would drop, never its value', t => {
    const result = drift(t, { managed: 'AWS_ROLE_ARN\nBEDROCK_GUARDRAIL_ID\nBEDROCK_GUARDRAIL_VERSION\nQDRANT_HOST\n' });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /QDRANT_HTTPS QDRANT_PREFIX/);
    assert.match(result.stdout, /MCP_<name>/);
});

test('drift guard fails on a boot secret that is missing', t => {
    const result = drift(t, { secrets: bootSecrets.filter(n => n !== 'JWT_SECRET') });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /JWT_SECRET/);
});

test('drift guard does not require AWS_WEB_IDENTITY_TOKEN_FILE (Fly init maintains it)', t => {
    assert.equal(drift(t, { secrets: bootSecrets }).status, 0);
});

for (const shadow of ['QDRANT_HOST', 'AWS_ROLE_ARN', 'DOMAIN', 'MCP_SERVER_URL', 'LCA_URL', 'AWS_BEARER_TOKEN_BEDROCK']) {
    test(`drift guard blocks a ${shadow} secret that would shadow the deploy`, t => {
        const result = drift(t, { secrets: [...bootSecrets, shadow] });
        assert.equal(result.status, 1, result.stdout + result.stderr);
        assert.match(result.stdout, new RegExp(shadow));
    });
}

test('drift guard accepts a MONGO_DB env key that the deploy passes (manual runbook deploy, then CI)', t => {
    const result = drift(t, {
        machines: machinesFor([...liveEnv, 'MONGO_DB']),
        managed: 'AWS_ROLE_ARN\nBEDROCK_GUARDRAIL_ID\nBEDROCK_GUARDRAIL_VERSION\nQDRANT_HOST\nQDRANT_HTTPS\nQDRANT_PREFIX\nMONGO_DB\n',
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('drift guard names MONGO_DB when the app has it as env and the Environment has no MCP_MONGO_DB', t => {
    const result = drift(t, { machines: machinesFor([...liveEnv, 'MONGO_DB']) });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /MONGO_DB/);
});

test('drift guard blocks a MONGO_DB secret only when the deploy also passes MONGO_DB', t => {
    const managed = 'AWS_ROLE_ARN\nBEDROCK_GUARDRAIL_ID\nBEDROCK_GUARDRAIL_VERSION\nQDRANT_HOST\nQDRANT_HTTPS\nQDRANT_PREFIX\nMONGO_DB\n';
    const both = drift(t, { secrets: [...bootSecrets, 'MONGO_DB'], managed });
    assert.equal(both.status, 1, both.stdout + both.stderr);
    assert.match(both.stdout, /secret named MONGO_DB/);
});

test('drift guard leaves unrelated secrets alone (MONGO_DB, QDRANT_API_KEY)', t => {
    assert.equal(drift(t, { secrets: [...bootSecrets, 'MONGO_DB', 'QDRANT_API_KEY', 'REDIS_PASSWORD'] }).status, 0);
});

for (const fail of ['secrets list', 'machines list']) {
    test(`drift guard fails closed when \`flyctl ${fail}\` fails`, t => {
        assert.notEqual(drift(t, { fail }).status, 0);
    });
}

test('the staging job deploys the staging toml to the staging app, from its own Environment', () => {
    assert.equal(job.environment, 'ai-passport-mcp-staging');
    assert.deepEqual(job.needs, ['determine-affected', 'test-affected']);
    const deploy = stepRun('Deploy to Fly');
    assert.match(deploy, /--config services\/ai-passport-backend\/fly\.mcp\.staging\.toml/);
    assert.doesNotMatch(deploy, /fly\.mcp\.toml/);
    const body = JSON.stringify(job);
    assert.doesNotMatch(body, /206533012615/);
    assert.doesNotMatch(body, /ai-passport-mcp-production/);
    assert.equal(job.steps.find(s => s.id === 'fly-target').env.PINNED_APP, 'mcp-learncard-staging');
});

test('the staging job runs after green tests, or when no tests were selected', () => {
    for (const fragment of [/test-affected\.result == 'success'/, /test-affected\.result == 'skipped'/, /affected == ''/, /mcp_staging_deploy == 'true'/]) {
        assert.match(job.if, fragment);
    }
});

test('the production job and its toml are untouched by the staging job', () => {
    const prod = workflow.jobs['deploy-ai-passport-mcp'];
    assert.equal(prod.environment, '${{ matrix.environment }}');
    assert.match(prod.steps.find(s => s.name === 'Deploy to Fly').run, /--config services\/ai-passport-backend\/fly\.mcp\.toml/);
    assert.doesNotMatch(JSON.stringify(prod), /mcp-learncard-staging|fly\.mcp\.staging/);
});
