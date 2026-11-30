// Calls every AWS SDK client the Lambdas use against local mocks (mock.cjs, mock-h2.cjs).
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import { KMSClient, EncryptCommand } from '@aws-sdk/client-kms';
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';

const endpoint = process.env.SMOKE_ENDPOINT!;
const cfg = { region: 'us-east-1', endpoint };
const run = async () => {
    const out: Record<string, unknown> = {};
    out.secrets = (
        await new SecretsManagerClient(cfg).send(new GetSecretValueCommand({ SecretId: 'bundle' }))
    ).SecretString;
    out.kms = Buffer.from(
        (
            await new KMSClient(cfg).send(
                new EncryptCommand({ KeyId: 'k', Plaintext: Buffer.from('hi') })
            )
        ).CiphertextBlob!
    ).toString();
    out.sqs = (
        await new SQSClient(cfg).send(
            new SendMessageCommand({ QueueUrl: `${endpoint}/123/q`, MessageBody: 'hello' })
        )
    ).MessageId;
    const s3 = new S3Client({ ...cfg, forcePathStyle: true });
    out.s3put = (await s3.send(new PutObjectCommand({ Bucket: 'b', Key: 'k', Body: 'data' }))).ETag;
    out.s3get = await (
        await s3.send(new GetObjectCommand({ Bucket: 'b', Key: 'k' }))
    ).Body!.transformToString();
    out.bedrock = Buffer.from(
        (
            await new BedrockRuntimeClient({
                ...cfg,
                endpoint: process.env.SMOKE_H2_ENDPOINT,
            }).send(new InvokeModelCommand({ modelId: 'm', body: '{}' }))
        ).body
    ).toString();
    console.log(JSON.stringify(out));
};
run().catch(e => {
    console.error('SMOKE FAIL', e);
    process.exit(1);
});
