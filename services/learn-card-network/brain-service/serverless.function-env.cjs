const { functionEnvironment, pickNonEmpty } = require('@learncard/service-config/function-env.cjs');

// User-approved brain-service deployment credentials. In bundle mode these are delivered
// through the runtime-secrets bundle and omitted here; in fallback mode (no bundle) the
// existing per-value GitHub environment secrets are retained. Only genuine credentials
// belong in this list — non-secret allowlists, tuning flags and per-stage values are
// delivered through checked-in stage config at cold start, never forwarded here.
const PROVIDER_SECRETS = [
    'SEED',
    'NEO4J_URI',
    'NEO4J_USERNAME',
    'NEO4J_PASSWORD',
    'POSTMARK_API_KEY',
    'MESSAGEBIRD_AUTH_TOKEN',
    'SENTRY_DSN',
    'POSTHOG_API_KEY',
    // LC-2206: legacy Google skill-search read and legacy vector writes; remove after the
    // Nova read flag has been on for the rollback window.
    'SKILL_EMBEDDING_GOOGLE_API_KEY',
    'SKILLS_PROVIDER_API_KEY',
    'TWILIO_ACCOUNT_SID',
    'TWILIO_AUTH_TOKEN',
    'SMART_RESUME_CLIENT_ID',
    'SMART_RESUME_ACCESS_KEY',
    'SMART_RESUME_CONTRACT_URI',
    'CREDENTIAL_REFRESH_DIGEST_SECRET',
    'CREDENTIAL_REFRESH_DIGEST_KEY_VERSION',
    'CREDENTIAL_REFRESH_DIGEST_PREVIOUS_KEYS',
    'SHARE_LINK_REQUEST_HASH_SECRET',
    'APP_STORE_ADMIN_PROFILE_IDS',
    'CAMPAIGN_ADMIN_PROFILE_IDS',
    'CAMPAIGN_UNSUBSCRIBE_SECRET',
    'LOGIN_PROVIDER_DID',
    'NOTIFICATIONS_SERVICE_WEBHOOK_URL',
];

// Recognition's initial rollout is opt-in for LearnCard staging. These URLs are
// operator-selected alongside the signer and broker key for that deployment.
const RECOGNITION_STAGING_FALLBACK = [
    'RECOGNITION_OAUTH_ISSUER_URL',
    'RECOGNITION_RESOURCE_URL',
    'RECOGNITION_PERSONAL_ARTWORK_ORIGIN',
    'RECOGNITION_SITE_URL',
    'RECOGNITION_OAUTH_BROKER_KEY',
    'RECOGNITION_OAUTH_SIGNING_KEY',
];

// Serverless v3 supplies CLI options to file functions and recursively resolves the strings
// it returns, so CloudFormation intrinsics (Fn::GetAtt) and construct references survive.
// Every brain-service function shares the one generated execution role, so the bundle pointer
// and the credential fallbacks sit together on the provider. Bundle mode emits only infra plus
// the pointer; fallback mode retains the per-value GitHub secrets. Checked-in stage config
// supplies ordinary tuning and allowlists at cold start.
exports.provider = ({ options = {}, env = process.env } = {}) => ({
    LAMBDA_STAGE: options.stage || 'dev',
    // Non-secret product selector for the shared stage files (config.<tenant>.<stage>.json).
    CONFIG_TENANT: env.CONFIG_TENANT || 'learncard',
    // LC-2464: HCP OAuth opt-in (src/config/hcpOAuthDeployment.ts), emitted only when set.
    ...pickNonEmpty(['HCP_OAUTH_DEPLOYMENT'], env),
    PORT: String(options.httpPort || '3000'),
    READABLE_DELIVERY_KMS_KEY_ARN: { 'Fn::GetAtt': ['ReadableDeliveryKey', 'Arn'] },
    REDIS_HOST: { 'Fn::GetAtt': ['ElasticCacheCluster', 'RedisEndpoint.Address'] },
    REDIS_PORT: { 'Fn::GetAtt': ['ElasticCacheCluster', 'RedisEndpoint.Port'] },
    NOTIFICATIONS_QUEUE_URL: '${construct:notifications-queue.queueUrl}',
    INBOX_QUEUE_URL: '${construct:inbox-queue.queueUrl}',
    CAMPAIGN_QUEUE_URL: '${construct:campaign-queue.queueUrl}',
    // The deploy commit, emitted only when set so an empty string never counts toward the
    // 4KB per-function environment limit.
    ...pickNonEmpty(['GIT_SHA'], env),
    ...(options.stage === 'dev' && (env.CONFIG_TENANT || 'learncard') === 'learncard'
        ? pickNonEmpty(
              ['RECOGNITION_PERSONAL_CHAT_CLIENT_ID', 'RECOGNITION_PERSONAL_CHAT_SENDER_PROFILE_ID'],
              env
          )
        : {}),
    ...functionEnvironment({
        always: ['RUNTIME_SECRETS_ID'],
        fallback:
            options.stage === 'dev' && (env.CONFIG_TENANT || 'learncard') === 'learncard'
                ? [...PROVIDER_SECRETS, ...RECOGNITION_STAGING_FALLBACK]
                : PROVIDER_SECRETS,
        env,
    }),
});
