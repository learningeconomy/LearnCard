/* global require, __dirname, console */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS configuration contract. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const root = path.resolve(__dirname, '../..');
const service = path.join(root, 'services/learn-card-network/lca-api');
const config = yaml.load(fs.readFileSync(path.join(service, 'serverless.yml'), 'utf8'));
assert.match(fs.readFileSync(path.join(service, 'bundle.mjs'), 'utf8'), /target: 'node24'/);
assert.equal(
    require('serverless-esbuild/dist/helper').providerRuntimeMatcher.aws['nodejs24.x'],
    'node24'
);

const policy = config.resources.Resources.LcaDevBedrockGenerationPolicy;
assert.equal(policy.Type, 'AWS::IAM::Policy');
assert.equal(policy.Condition, 'LcaDevBedrockGeneration');
assert.deepEqual(policy.Properties.Roles, [{ Ref: 'SigningAuthorityExecutionRole' }]);
const condition = config.resources.Conditions.LcaDevBedrockGeneration;
assert.deepEqual(condition, {
    'Fn::And': [
        { 'Fn::Equals': ['${sls:stage}', 'dev'] },
        { 'Fn::Equals': [{ Ref: 'AWS::Region' }, 'us-east-1'] },
    ],
});
const enabled = (stage, region) =>
    stage === condition['Fn::And'][0]['Fn::Equals'][1] &&
    region === condition['Fn::And'][1]['Fn::Equals'][1];
assert.equal(enabled('dev', 'us-east-1'), true);
assert.equal(enabled('production', 'us-east-1'), false);
assert.equal(enabled('dev', 'us-west-2'), false);

const render = (value, account) => {
    if (Array.isArray(value)) return value.map(item => render(item, account));
    if (value && typeof value === 'object') {
        if (value['Fn::Sub'])
            return value['Fn::Sub']
                .replaceAll('${AWS::AccountId}', account)
                .replaceAll('${AWS::Partition}', 'aws');
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, render(item, account)])
        );
    }
    return value;
};
for (const account of ['206533012615', '111122223333']) {
    const statements = render(policy.Properties.PolicyDocument, account).Statement;
    assert.equal(statements.length, 6);
    const [bearer, profiles, project, sol, luna, image] = statements;
    assert.deepEqual(bearer.Condition, {
        StringEquals: { 'bedrock:bearerTokenType': 'SHORT_TERM' },
    });
    assert.equal(bearer.Resource, '*');
    assert.equal(bearer.Action, 'bedrock:CallWithBearerToken');
    assert.deepEqual(profiles.Action, ['bedrock:GetInferenceProfile', 'bedrock:InvokeModel']);
    assert.deepEqual(
        profiles.Resource,
        ['us.openai.gpt-6.2-sol', 'us.openai.gpt-6-luna'].map(
            id => `arn:aws:bedrock:us-east-1:${account}:inference-profile/${id}`
        )
    );
    assert.equal(profiles.Condition, undefined);
    assert.equal(project.Resource, `arn:aws:bedrock:us-east-1:${account}:project/default`);
    assert.deepEqual(project.Condition.StringEquals['bedrock:ModelArn'], profiles.Resource);
    for (const [statement, model, profile] of [
        [sol, 'openai.gpt-6.2-sol', profiles.Resource[0]],
        [luna, 'openai.gpt-6-luna', profiles.Resource[1]],
    ]) {
        assert.equal(statement.Action, 'bedrock:InvokeModel');
        assert.deepEqual(
            statement.Resource,
            ['us-east-1', 'us-east-2', 'us-west-2'].map(
                region => `arn:aws:bedrock:${region}::foundation-model/${model}`
            )
        );
        assert.deepEqual(statement.Condition, {
            StringEquals: { 'bedrock:InferenceProfileArn': profile },
        });
    }
    // Default image provider: exactly one model in us-west-2, InvokeModel only.
    assert.deepEqual(image, {
        Sid: 'StableImageCoreUsWest2',
        Effect: 'Allow',
        Action: 'bedrock:InvokeModel',
        Resource: 'arn:aws:bedrock:us-west-2::foundation-model/stability.stable-image-core-v1:1',
    });
    const actions = statements.flatMap(statement => [statement.Action].flat());
    assert.ok(
        !actions.some(action => /Stream|\*/.test(action)),
        'no streaming or wildcard actions'
    );
    for (const statement of statements.slice(1)) {
        for (const resource of [statement.Resource].flat()) {
            assert.ok(!resource.includes('*'), `no wildcard resource: ${resource}`);
        }
    }
}
const { verifyLayer } = require(path.join(root, 'scripts/verify-node24-didkit-layer.cjs'));
assert.throws(() => verifyLayer('/missing', 20), /Node 24/);
assert.throws(() => verifyLayer('/missing', 24), /Missing Lambda/);
console.log(
    'LCA Node 24 runtime, native preflight and dev Bedrock text/image policy contracts passed'
);
