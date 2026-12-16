import { Capacitor } from '@capacitor/core';
import { getEndorsementRequestParts, getSentEndorsementRequestIds } from '@learncard/helpers';

export type EndorsementRequestState = {
    text?: string;
    email?: string;
};

export const initialEndorsementRequestState: EndorsementRequestState = {
    text: '',
    email: '',
};

type SentEndorsement = {
    metadata?: Record<string, unknown>;
};

export type EndorsementRequestCredentialInfo = {
    uri: string;
    seed: string;
    pin: string;
    credentialId?: string;
};

export const getEndorsementRequestBaseUrl = (
    tenantBaseUrl: string,
    browserOrigin = globalThis.location?.origin,
    isNativePlatform = Capacitor.isNativePlatform()
): string => {
    if (isNativePlatform) return tenantBaseUrl;
    if (!browserOrigin) return tenantBaseUrl;

    try {
        const origin = new URL(browserOrigin);

        return origin.protocol === 'http:' || origin.protocol === 'https:'
            ? origin.origin
            : tenantBaseUrl;
    } catch {
        return tenantBaseUrl;
    }
};

export const createEndorsementShareLinkInfo = ({
    uri,
    seed,
    pin,
    credentialId,
}: EndorsementRequestCredentialInfo): string =>
    new URLSearchParams({
        uri,
        seed,
        pin,
        ...(credentialId ? { credentialId } : {}),
    }).toString();

export const getEndorsementRequestId = (shareLinkInfo?: string): string | undefined => {
    const requestParts = getEndorsementRequestParts(shareLinkInfo);

    return requestParts ? JSON.stringify(requestParts) : undefined;
};

export const findEndorsementForRequest = <T extends SentEndorsement>(
    sentEndorsements: T[] | null | undefined,
    requestId?: string
): T | undefined => {
    if (!requestId) return undefined;

    return sentEndorsements?.find(endorsement =>
        getSentEndorsementRequestIds(endorsement.metadata).includes(requestId)
    );
};
