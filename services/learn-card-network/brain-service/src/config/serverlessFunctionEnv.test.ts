import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { load } = require('js-yaml');
const functions: {
    provider: (input?: {
        options?: Record<string, unknown>;
        env?: NodeJS.ProcessEnv;
    }) => Record<string, unknown>;
} = require('../../serverless.function-env.cjs');

const INFRA_KEYS = {
    LAMBDA_STAGE: 'dev',
    PORT: '3000',
    REDIS_HOST: { 'Fn::GetAtt': ['ElasticCacheCluster', 'RedisEndpoint.Address'] },
    REDIS_PORT: { 'Fn::GetAtt': ['ElasticCacheCluster', 'RedisEndpoint.Port'] },
    NOTIFICATIONS_QUEUE_URL: '${construct:notifications-queue.queueUrl}',
    INBOX_QUEUE_URL: '${construct:inbox-queue.queueUrl}',
    CAMPAIGN_QUEUE_URL: '${construct:campaign-queue.queueUrl}',
};

beforeEach(() => {
    vi.stubEnv('RUNTIME_SECRETS_ID', '');
    vi.stubEnv('GIT_SHA', '');
    vi.stubEnv('SEED', 'seed');
    vi.stubEnv('CAMPAIGN_UNSUBSCRIBE_SECRET', 'synthetic-campaign-unsubscribe-secret');
    vi.stubEnv('POSTMARK_BROADCAST_STREAM', 'deploy-time-stream');
    vi.stubEnv('NEO4J_PASSWORD', 'neo4j-password');
    vi.stubEnv('SHARE_LINK_REQUEST_HASH_SECRET', 'hash-secret');
    vi.stubEnv('SENTRY_AUTH_TOKEN', 'build-token');
    vi.stubEnv('TRUSTED_ISSUERS_WHITELIST', 'did:web:issuer');
});
afterEach(() => vi.unstubAllEnvs());

describe('brain-service serverless provider environment', () => {
    it('defines a production-only denial-surge alarm without notification actions', () => {
        const service = load(
            readFileSync(new URL('../../serverless.yml', import.meta.url), 'utf8')
        );
        expect(service.resources.Conditions.SendDenialAlarmProduction).toEqual({
            'Fn::Equals': ['${sls:stage}', 'production'],
        });
        const alarm = service.resources.Resources.SendDenialSurgeAlarm;
        expect(alarm.Type).toBe('AWS::CloudWatch::Alarm');
        expect(alarm.Condition).toBe('SendDenialAlarmProduction');
        expect(alarm.Properties).toMatchObject({
            Namespace: 'LearnCard/BrainApi',
            MetricName: 'Denials',
            Dimensions: [
                { Name: 'stage', Value: 'production' },
                { Name: 'operation', Value: 'boost.send' },
            ],
            Statistic: 'Sum',
            Period: 300,
            EvaluationPeriods: 3,
            DatapointsToAlarm: 2,
            Threshold: 20,
            ComparisonOperator: 'GreaterThanOrEqualToThreshold',
            TreatMissingData: 'notBreaching',
        });
        expect(alarm.Properties).not.toHaveProperty('AlarmActions');
        expect(alarm.Properties).not.toHaveProperty('OKActions');
        expect(alarm.Properties).not.toHaveProperty('InsufficientDataActions');
    });

    it('logs approved gateway metadata with Lambda text format for embedded metrics', () => {
        const service = load(
            readFileSync(new URL('../../serverless.yml', import.meta.url), 'utf8')
        );
        expect(JSON.parse(service.provider.logs.httpApi.format)).toEqual({
            requestId: '$context.requestId',
            requestTimeEpoch: '$context.requestTimeEpoch',
            method: '$context.httpMethod',
            routeKey: '$context.routeKey',
            status: '$context.status',
            integrationStatus: '$context.integrationStatus',
            integrationLatency: '$context.integrationLatency',
            responseLatency: '$context.responseLatency',
        });
        expect(service.resources.extensions.HttpApiLogGroup.Properties.RetentionInDays).toBe(30);
        expect(service.provider.httpApi.cors.exposedResponseHeaders).toContain('X-Request-Id');
        for (const lambda of ['ApiLambdaFunction', 'TrpcLambdaFunction']) {
            expect(service.resources.extensions[lambda].Properties.LoggingConfig.LogFormat).toBe(
                'Text'
            );
        }
    });

    it('binds readable delivery to its retained KMS key and never forwards the local wrapping key', () => {
        const service = load(
            readFileSync(new URL('../../serverless.yml', import.meta.url), 'utf8')
        );
        const key = service.resources.Resources.ReadableDeliveryKey;
        expect(key.DeletionPolicy).toBe('Retain');
        expect(key.Properties.EnableKeyRotation).toBe(true);
        const cryptographicPolicy = key.Properties.KeyPolicy.Statement.find(
            (statement: { Sid: string }) => statement.Sid === 'ReadableDeliveryEncryption'
        );
        expect(cryptographicPolicy).toMatchObject({
            Principal: { AWS: { 'Fn::GetAtt': ['IamRoleLambdaExecution', 'Arn'] } },
            Action: ['kms:Encrypt', 'kms:Decrypt'],
            Condition: {
                StringEquals: { 'kms:EncryptionContext:purpose': 'learncard-readable-delivery-v1' },
            },
        });
        const env = functions.provider({
            env: {
                NODE_ENV: 'production',
                READABLE_DELIVERY_LOCAL_KEY: 'synthetic-local-only',
                READABLE_DELIVERY_KMS_KEY_ARN: 'override',
            },
        });
        expect(env.READABLE_DELIVERY_KMS_KEY_ARN).toEqual({
            'Fn::GetAtt': ['ReadableDeliveryKey', 'Arn'],
        });
        expect(env).not.toHaveProperty('READABLE_DELIVERY_LOCAL_KEY');
    });

    it('routes the shared notifications worker through NAT to the internet', () => {
        const service = load(
            readFileSync(new URL('../../serverless.yml', import.meta.url), 'utf8')
        );
        const resources = service.resources.Resources;
        const properties = (name: string) => resources[name].Properties;

        // All notifications use this worker, including third-party profile webhooks.
        expect(service.constructs['notifications-queue'].worker.vpc).toEqual({
            securityGroupIds: [{ 'Fn::GetAtt': ['ServerlessSecurityGroup', 'GroupId'] }],
            subnetIds: [{ Ref: 'PrivateSubnetA' }],
        });
        expect(properties('SubnetRouteTableAssociationLambdaPrivateA')).toEqual({
            SubnetId: { Ref: 'PrivateSubnetA' },
            RouteTableId: { Ref: 'PrivateRouteTable' },
        });
        expect(properties('PrivateRoute')).toEqual({
            RouteTableId: { Ref: 'PrivateRouteTable' },
            DestinationCidrBlock: '0.0.0.0/0',
            NatGatewayId: { Ref: 'NatGateway' },
        });
        expect(properties('NatGateway')).toEqual({
            AllocationId: { 'Fn::GetAtt': ['IP', 'AllocationId'] },
            SubnetId: { Ref: 'PublicSubnetA' },
        });
        expect(properties('IP').Domain).toBe('vpc');
        expect(properties('SubnetRouteTableAssociationLambdaPublicA')).toEqual({
            SubnetId: { Ref: 'PublicSubnetA' },
            RouteTableId: { Ref: 'PublicRouteTable' },
        });
        expect(properties('PublicRoute')).toEqual({
            RouteTableId: { Ref: 'PublicRouteTable' },
            DestinationCidrBlock: '0.0.0.0/0',
            GatewayId: { Ref: 'InternetGateway' },
        });
        expect(properties('VPCGatewayAttachment')).toEqual({
            VpcId: { Ref: 'VPC' },
            InternetGatewayId: { Ref: 'InternetGateway' },
        });
        for (const name of [
            'PrivateSubnetA',
            'PublicSubnetA',
            'PrivateRouteTable',
            'PublicRouteTable',
            'ServerlessSecurityGroup',
        ]) {
            expect(properties(name).VpcId).toEqual({ Ref: 'VPC' });
        }
        // With no explicit egress rules, AWS supplies the default allow-all outbound rule.
        expect(properties('ServerlessSecurityGroup')).not.toHaveProperty('SecurityGroupEgress');
    });

    it('always emits Redis and queue infrastructure as unresolved references', () => {
        expect(functions.provider({ options: { stage: 'dev' } })).toMatchObject(INFRA_KEYS);
    });

    it('derives LAMBDA_STAGE and PORT from the CLI options, never a stage passthrough', () => {
        const result = functions.provider({ options: { stage: 'production', httpPort: 4000 } });
        expect(result.LAMBDA_STAGE).toBe('production');
        expect(result.PORT).toBe('4000');
    });

    it('defaults LAMBDA_STAGE and PORT when no CLI options are supplied', () => {
        const result = functions.provider();
        expect(result.LAMBDA_STAGE).toBe('dev');
        expect(result.PORT).toBe('3000');
    });

    it('emits GIT_SHA only when it is set to a non-empty value', () => {
        expect(functions.provider()).not.toHaveProperty('GIT_SHA');
        vi.stubEnv('GIT_SHA', 'deadbeef');
        expect(functions.provider()).toMatchObject({ GIT_SHA: 'deadbeef' });
    });

    it('omits every fallback credential and the pointer stays set in bundle mode', () => {
        vi.stubEnv('RUNTIME_SECRETS_ID', 'brain-service/dev/runtime-secrets');
        const result = functions.provider({ options: { stage: 'dev' } });
        expect(result).toMatchObject({
            ...INFRA_KEYS,
            RUNTIME_SECRETS_ID: 'brain-service/dev/runtime-secrets',
        });
        expect(result).not.toHaveProperty('SEED');
        expect(result).not.toHaveProperty('CAMPAIGN_UNSUBSCRIBE_SECRET');
        expect(result).not.toHaveProperty('POSTMARK_BROADCAST_STREAM');
        expect(result).not.toHaveProperty('NEO4J_PASSWORD');
        expect(result).not.toHaveProperty('SHARE_LINK_REQUEST_HASH_SECRET');
    });

    it('retains only the approved fallback credentials when no bundle is configured', () => {
        const result = functions.provider();
        expect(result.SEED).toBe('seed');
        expect(result.NEO4J_PASSWORD).toBe('neo4j-password');
        expect(result.SHARE_LINK_REQUEST_HASH_SECRET).toBe('hash-secret');
        expect(result.RUNTIME_SECRETS_ID).toBeUndefined();
    });

    it('forwards Recognition fallback settings only for opted-in LearnCard staging', () => {
        const recognition = {
            RECOGNITION_OAUTH_ISSUER_URL: 'https://issuer.example/recognition/oauth',
            RECOGNITION_RESOURCE_URL: 'https://recognition.example/',
            RECOGNITION_PERSONAL_ARTWORK_ORIGIN: 'https://badges.example',
            RECOGNITION_SITE_URL: 'https://learncard.example',
            RECOGNITION_OAUTH_BROKER_KEY: 'fixture-broker',
            RECOGNITION_OAUTH_SIGNING_KEY: 'fixture-signer',
        };
        const staging = { stage: 'dev' };
        const env: NodeJS.ProcessEnv = { NODE_ENV: 'test', ...recognition };
        expect(functions.provider({ options: staging, env })).toMatchObject(recognition);
        const disabled = [
            functions.provider({ options: staging, env: { NODE_ENV: 'test' } }),
            functions.provider({ env }),
            functions.provider({ options: { stage: 'production' }, env }),
            functions.provider({
                options: staging,
                env: { ...env, CONFIG_TENANT: 'scout' },
            }),
            functions.provider({
                options: staging,
                env: { ...env, RUNTIME_SECRETS_ID: 'staging-bundle' },
            }),
        ];
        for (const result of disabled) {
            for (const key of Object.keys(recognition)) expect(result).not.toHaveProperty(key);
        }
    });

    it('never forwards Sentry build credentials or non-secret allowlists as fallbacks', () => {
        const result = functions.provider();
        expect(result).not.toHaveProperty('SENTRY_AUTH_TOKEN');
        expect(result).not.toHaveProperty('SENTRY_ORG');
        expect(result).not.toHaveProperty('SENTRY_PROJECT');
        expect(result).not.toHaveProperty('TRUSTED_ISSUERS_WHITELIST');
        expect(result).not.toHaveProperty('TRUSTED_BRAIN_SERVICES');
        expect(result).not.toHaveProperty('BRAIN_SERVICE_REGISTRY_URL');
        expect(result).not.toHaveProperty('DCC_KNOWN_REGISTRIES_URL');
    });

    it('resolves the provider through Serverless v3, preserving nested references in both modes', async () => {
        const source = require('serverless/lib/configuration/variables/sources/file');
        for (const bundle of ['', 'bundle']) {
            vi.stubEnv('RUNTIME_SECRETS_ID', bundle);
            const result = await source.resolve({
                serviceDir: new URL('../../', import.meta.url).pathname,
                params: [new URL('../../serverless.function-env.cjs', import.meta.url).pathname],
                address: 'provider',
                options: { stage: 'dev' },
                resolveConfigurationProperty: vi.fn(),
                resolveVariable: vi.fn(),
            });
            expect(result.value).toEqual(functions.provider({ options: { stage: 'dev' } }));
            expect(result.value.NOTIFICATIONS_QUEUE_URL).toBe(
                '${construct:notifications-queue.queueUrl}'
            );
            expect(result.value.INBOX_QUEUE_URL).toBe('${construct:inbox-queue.queueUrl}');
        }
    });
});
