/* global require, __dirname, console */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS configuration contract. */
// Lambda deploy/offline contract for the three Serverless v4 network services.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');
const yaml = require('js-yaml');

const root = path.resolve(__dirname, '../..');
const workflow = yaml.load(
    fs.readFileSync(path.join(root, '.github/workflows/deploy.yml'), 'utf8')
);

const services = [
    { dir: 'brain-service', job: 'deploy-brain-service', step: 'Deploy Brain Service Lambda' },
    { dir: 'lca-api', job: 'deploy-lca-api', step: 'Deploy LCA API Service Lambda' },
    { dir: 'learn-cloud-service', job: 'deploy-learn-cloud', step: 'Deploy LearnCloud Lambda' },
];

for (const { dir, job, step } of services) {
    const service = path.join(root, 'services/learn-card-network', dir);
    const load = file => yaml.load(fs.readFileSync(path.join(service, file), 'utf8'));
    const serviceRequire = createRequire(path.join(service, 'package.json'));
    const manifest = serviceRequire('./package.json');
    const version = '4.39.0';
    assert.equal(manifest.devDependencies.serverless, version);
    assert.equal(serviceRequire('serverless/package.json').version, version);
    assert.ok(!fs.existsSync(path.join(service, 'serverless.local.yml')));

    for (const file of ['serverless.yml', 'serverless-local.yml']) {
        const config = load(file);
        assert.equal(config.frameworkVersion, version, `${dir}/${file} CLI release`);
        assert.equal(config.provider.runtime, 'nodejs24.x', `${dir}/${file} runtime`);
        assert.equal(config.custom.esbuild.target, 'node24', `${dir}/${file} esbuild target`);
        assert.deepEqual(config.build, { esbuild: false }, `${dir}/${file} must use its plugin`);
        assert.ok(config.plugins.includes('serverless-esbuild'), `${dir}/${file} build plugin`);
        assert.equal(config.plugins.includes('serverless-offline'), file === 'serverless-local.yml');
        for (const fn of Object.values(config.functions ?? {}))
            assert.equal(fn.runtime, undefined, `${dir}/${file} functions inherit the provider`);
        assert.notEqual(config.configValidationMode, 'error');
    }

    const deployed = load('serverless.yml');
    assert.equal(deployed.provider.deploymentMethod, 'changesets');
    assert.equal(deployed.provider.enableLegacyDeploymentBucket, true);
    assert.equal(deployed.custom.prune.automatic, true);
    assert.equal(deployed.custom.prune.number, 3);
    assert.deepEqual(deployed.layers.didkitNative.compatibleRuntimes, ['nodejs24.x']);
    assert.deepEqual(deployed.layers.didkitNative.compatibleArchitectures, ['x86_64']);

    // serverless-esbuild < 1.57 does not know nodejs24.x and aborts with "not a supported runtime".
    assert.equal(manifest.devDependencies['serverless-esbuild'], '1.57.2');
    assert.ok(
        manifest.scripts['serverless-deploy'].includes(
            'prepare-didkit-native-layer.cjs && node ../../../scripts/verify-node24-didkit-layer.cjs && serverless deploy'
        ),
        `${dir} must verify the native layer before deploying`
    );

    const steps = workflow.jobs[job].steps;
    assert.equal(
        steps.find(candidate => candidate.name === step)?.env.SERVERLESS_ACCESS_KEY,
        '${{ secrets.SERVERLESS_ACCESS_KEY }}'
    );
    const validation = steps.find(candidate => candidate.name === 'Validate deployment target');
    assert.equal(validation.env.SERVERLESS_ACCESS_KEY, '${{ secrets.SERVERLESS_ACCESS_KEY }}');
    const validate = key =>
        spawnSync('bash', ['-e', '-c', validation.run.replace(/\$\{\{[^}]+\}\}/g, 'fixture')], {
            encoding: 'utf8',
            env: { SERVERLESS_ACCESS_KEY: key },
        });
    const missingKey = validate('');
    assert.equal(missingKey.status, 1, missingKey.stderr);
    assert.match(missingKey.stdout, /SERVERLESS_ACCESS_KEY is required/);
    const configuredKey = validate('fixture-access-key');
    assert.equal(configuredKey.status, 0, configuredKey.stdout + configuredKey.stderr);
    const nodeIndex = steps.findIndex(candidate => candidate.uses?.startsWith('actions/setup-node@'));
    assert.ok(nodeIndex >= 0, `${job} must set up Node 24 before the native layer preflight`);
    assert.equal(steps[nodeIndex].with['node-version-file'], '.nvmrc');
    assert.ok(
        nodeIndex < steps.findIndex(step => step.uses === './.github/actions/setup'),
        `${job} sets up Node before the composite action`
    );
}

assert.match(fs.readFileSync(path.join(root, '.nvmrc'), 'utf8'), /^v24\./);
console.log('Brain, LCA API and LearnCloud Serverless 4.39 / Node 24 Lambda contracts passed');
