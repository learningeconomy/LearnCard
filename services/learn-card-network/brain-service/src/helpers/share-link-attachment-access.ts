import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { getShareLinkRequestHashSecret } from './share-link-lifecycle';
import type { ShareLinkRecord } from '../models/ShareLink';

const sign = (text: string): string =>
    createHmac('sha256', getShareLinkRequestHashSecret()).update(text).digest('base64url');
type ShareAccessContext = [
    record: ShareLinkRecord,
    namespace: string,
    sourceIp: string | undefined,
    now: Date,
];

const createShareReadAccess = (
    scope: string,
    ttlMs: number,
    resource: (record: ShareLinkRecord) => unknown[]
) => {
    const binding = (record: ShareLinkRecord, namespace: string, sourceIp?: string): string =>
        sign(
            JSON.stringify([
                `${scope}-access-v1`,
                namespace,
                record.ownerProfileId,
                record.id,
                record.contentVersion,
                ...resource(record),
                record.passcodeHash ?? null,
                sourceIp ?? null,
            ])
        );

    /** Opaque keyed binding never exposes the password verifier or internal owner/namespace. */
    const mint = (...[record, namespace, sourceIp, now]: ShareAccessContext) => {
        const expiresAt = now.getTime() + ttlMs;
        const body = Buffer.from(
            JSON.stringify({
                v: 1,
                expiresAt,
                nonce: randomUUID(),
                binding: binding(record, namespace, sourceIp),
            })
        ).toString('base64url');
        return { token: `${body}.${sign(`${scope}-grant-v1:${body}`)}`, expiresAt };
    };

    /** A grant only amortizes a successful password check; active/current authorization remains mandatory. */
    const verify = (
        token: string,
        ...[record, namespace, sourceIp, now]: ShareAccessContext
    ): boolean => {
        try {
            const parts = token.split('.');
            const bodyPart = parts[0];
            const signature = parts[1];
            if (
                parts.length !== 2 ||
                !bodyPart ||
                !signature ||
                signature.length !== 43 ||
                token.length > 2048
            )
                return false;
            const bytes = Buffer.from(bodyPart, 'base64url');
            if (bytes.toString('base64url') !== bodyPart) return false;
            const actual = Buffer.from(signature, 'base64url');
            const expected = Buffer.from(sign(`${scope}-grant-v1:${bodyPart}`), 'base64url');
            if (
                actual.length !== expected.length ||
                actual.toString('base64url') !== signature ||
                !timingSafeEqual(actual, expected)
            )
                return false;
            const body: unknown = JSON.parse(bytes.toString('utf8'));
            if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
            const value = body as Record<string, unknown>;
            if (
                value.v !== 1 ||
                typeof value.expiresAt !== 'number' ||
                !Number.isSafeInteger(value.expiresAt) ||
                value.expiresAt <= now.getTime() ||
                value.expiresAt > now.getTime() + ttlMs ||
                value.binding !== binding(record, namespace, sourceIp)
            )
                return false;
            return true;
        } catch {
            return false;
        }
    };

    return { mint, verify };
};

const attachmentAccess = createShareReadAccess('attachment', 60 * 1000, record => [
    record.attachmentId,
    record.attachmentChunkCount,
]);
const clrEndorsementAccess = createShareReadAccess('clr-endorsement', 10 * 60 * 1000, () => []);

export const mintShareAttachmentAccessToken = (...context: ShareAccessContext): string =>
    attachmentAccess.mint(...context).token;
export const verifyShareAttachmentAccessToken = attachmentAccess.verify;
export const mintClrEndorsementAccess = clrEndorsementAccess.mint;
export const verifyClrEndorsementAccess = clrEndorsementAccess.verify;
