import { TRPCError } from '@trpc/server';
import { z } from 'zod';

const PREFIX = 'v1.';
const cursorFields = z.tuple([z.string(), z.string(), z.string(), z.string(), z.string().min(1)]);

/** The last ordering tuple, bound to the contract and caller whose list it traverses. */
export const encodeContractRequestCursor = (
    contractId: string,
    viewerProfileId: string,
    requestedAt: string,
    requestId: string,
    key: string
): string =>
    PREFIX +
    Buffer.from(
        JSON.stringify([contractId, viewerProfileId, requestedAt, requestId, key])
    ).toString('base64url');

export const decodeContractRequestCursor = (
    cursor: string | undefined,
    contractId: string,
    viewerProfileId: string
): { requestedAt: string; requestId: string; key: string } | undefined => {
    if (cursor === undefined) return undefined;
    try {
        if (!cursor.startsWith(PREFIX) || cursor.length > 2048) throw new Error('Invalid cursor');
        const encoded = cursor.slice(PREFIX.length);
        const fields = cursorFields.parse(JSON.parse(Buffer.from(encoded, 'base64url').toString()));
        if (
            fields[0] !== contractId ||
            fields[1] !== viewerProfileId ||
            Buffer.from(JSON.stringify(fields)).toString('base64url') !== encoded
        )
            throw new Error('Invalid cursor');
        return { requestedAt: fields[2], requestId: fields[3], key: fields[4] };
    } catch {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid contract request cursor' });
    }
};
