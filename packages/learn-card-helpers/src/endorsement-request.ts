import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';

/** Accept both stored query strings and full invitation URLs, independent of parameter order. */
export const getEndorsementRequestParts = (
    shareLinkInfo?: string
): [string, string, string, string | null] | undefined => {
    if (!shareLinkInfo) return undefined;

    const params = new URLSearchParams(shareLinkInfo.slice(shareLinkInfo.indexOf('?') + 1));
    const uri = params.get('uri');
    const seed = params.get('seed');
    const pin = params.get('pin');
    if (!uri || !seed || !pin) return undefined;

    return [uri, seed, pin, params.get('credentialId')];
};

const digest = (parts: (string | null)[]): string => bytesToHex(sha256(JSON.stringify(parts)));

/** Lookup keys must not put the invitation's seed or PIN in a GET URL. */
export const getEndorsementRequestDigest = (shareLinkInfo: string): string | undefined => {
    const parts = getEndorsementRequestParts(shareLinkInfo);
    return parts && digest(parts);
};

/** Older invitations omitted the target ID. Only a targetless lookup can match the link alone. */
export const getSentEndorsementRequestIds = (metadata?: Record<string, unknown>): string[] => {
    if (metadata?.type !== 'endorsement' || typeof metadata.sharedUri !== 'string') return [];
    const parts = getEndorsementRequestParts(metadata.sharedUri);
    if (!parts) return [];

    const [uri, seed, pin, target] = parts;
    const credentialId = target ?? metadata.credentialId;
    const ids = [digest([uri, seed, pin, null])];
    if (typeof credentialId === 'string') ids.push(digest([uri, seed, pin, credentialId]));
    return ids;
};
