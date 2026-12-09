const assert = require('node:assert/strict');
const fs = require('node:fs');

const [stage, service, path = '.serverless/cloudformation-template-update-stack.json'] = process.argv.slice(2);
const template = JSON.parse(fs.readFileSync(path));
const resources = template.Resources;
assert.equal(resources.ServerlessDeploymentBucket?.Type, 'AWS::S3::Bucket');
assert.ok(Object.values(resources).some(resource => resource.Type === 'AWS::Lambda::LayerVersion'));
const functions = Object.values(resources).filter(resource =>
    resource.Type === 'AWS::Lambda::Function' && resource.Properties.Environment?.Variables?.LAMBDA_STAGE
);
assert.ok(functions.length > 0, 'No service functions found');
for (const fn of functions) {
    const { Runtime, Layers, Environment } = fn.Properties;
    assert.equal(Runtime, 'nodejs24.x');
    assert.equal(Environment.Variables.LAMBDA_STAGE, stage);
    assert.ok(Layers?.length, 'Service function is missing its DIDKit layer');
    assert.deepEqual(Environment.Variables.REDIS_HOST, {
        'Fn::GetAtt': ['ElasticCacheCluster', 'RedisEndpoint.Address'],
    });
    assert.deepEqual(Environment.Variables.REDIS_PORT, {
        'Fn::GetAtt': ['ElasticCacheCluster', 'RedisEndpoint.Port'],
    });
    if (service === 'lca-api') {
        assert.deepEqual(Environment.Variables.SA_SEED_KMS_KEY_ARN, {
            'Fn::GetAtt': ['SigningAuthoritySeedKey', 'Arn'],
        });
    }
    if (service === 'brain-service') {
        for (const key of ['NOTIFICATIONS_QUEUE_URL', 'INBOX_QUEUE_URL', 'CAMPAIGN_QUEUE_URL']) {
            const value = Environment.Variables[key];
            assert.ok(value && !JSON.stringify(value).includes('${construct:'), `${key} unresolved`);
        }
    }
}
console.log(`Verified ${functions.length} ${service} Lambda templates for stage ${stage}.`);
