import { LearnCard } from '@learncard/core';

/**
 * Collects every remote context URI (string `@context` entry) in a JSON-LD document,
 * including scoped contexts nested inside term definitions.
 *
 * Inline context objects are skipped: they are already part of the document, so there
 * is nothing to resolve. Forwarding them to the DIDKit WASM `contextLoader` (whose
 * `url` parameter is a string) makes wasm-bindgen reallocate a dangling pointer, which
 * traps inside the WASM allocator (LC-2380).
 */
export const getContextURIs = (jsonld: unknown): string[] => {
    const contexts: string[] = [];

    const traverse = (obj: unknown) => {
        if (typeof obj !== 'object' || obj === null) return;

        const context = '@context' in obj ? obj['@context'] : undefined;

        for (const entry of Array.isArray(context) ? context : [context]) {
            if (typeof entry === 'string') contexts.push(entry);
        }

        Object.values(obj).forEach(traverse);
    };

    traverse(jsonld);

    return contexts;
};

export const getCredentialIssuerDocumentURIs = (credential: Record<string, unknown>): string[] => {
    const issuer =
        typeof credential.issuer === 'string'
            ? credential.issuer
            : (credential.issuer as { id?: unknown } | null | undefined)?.id;

    return typeof issuer === 'string' &&
        (issuer.startsWith('https://') || issuer.startsWith('http://'))
        ? [issuer]
        : [];
};

const getVerificationMethodDocumentURI = (verificationMethod: unknown): string[] => {
    const id =
        typeof verificationMethod === 'string'
            ? verificationMethod
            : (verificationMethod as { id?: unknown } | undefined)?.id;

    if (typeof id !== 'string' || (!id.startsWith('https://') && !id.startsWith('http://'))) {
        return [];
    }

    try {
        const documentUri = new URL(id);
        documentUri.hash = '';

        return [documentUri.toString()];
    } catch {
        return [];
    }
};

export const getVerificationMethodDocumentURIs = (
    credential: Record<string, unknown>
): string[] => {
    const proofs: unknown[] = Array.isArray(credential.proof)
        ? credential.proof
        : [credential.proof];

    return proofs.flatMap(proof =>
        getVerificationMethodDocumentURI(
            (proof as { verificationMethod?: unknown } | null | undefined)?.verificationMethod
        )
    );
};

/** An unsigned credential has no proof yet, so the requested verification method is the key. */
export const getIssuanceDocumentURIs = (
    credential: Record<string, unknown>,
    options: { verificationMethod?: string } = {}
): string[] => [
    ...new Set([
        ...getCredentialIssuerDocumentURIs(credential),
        ...getVerificationMethodDocumentURIs(credential),
        ...getVerificationMethodDocumentURI(options.verificationMethod),
    ]),
];

export const getIssuerAuthorizationDocumentURIs = (
    credential: Record<string, unknown>,
    checks: readonly string[] = []
): string[] =>
    checks.includes('issuerAuthorization') ? getCredentialIssuerDocumentURIs(credential) : [];

export const getDocumentMap = async (
    learnCard: LearnCard<any, 'context'>,
    obj: Record<string, any>,
    allowRemoteContexts = false,
    additionalUris: string[] = []
) => {
    const uris = [...new Set([...getContextURIs(obj), ...additionalUris])].filter(
        (uri): uri is string => typeof uri === 'string'
    );
    const resolvedDocs = await Promise.all(
        uris.map(async uri => learnCard.context.resolveDocument(uri, allowRemoteContexts))
    );

    return uris.reduce<Record<string, string>>((acc, cur, index) => {
        const resolvedDoc = resolvedDocs[index];

        if (resolvedDoc) acc[cur] = JSON.stringify(resolvedDoc);

        return acc;
    }, {});
};
