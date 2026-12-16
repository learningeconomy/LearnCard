import { JWE, JWEValidator, UnsignedVC, VC } from '@learncard/types';
import type { DataTransformer } from '@trpc/server';

/**
 * Determines whether or not a string is a valid hexadecimal string
 *
 * E.g. 'abc123' is valid hex, 'zzz' is not
 */
export const isHex = (str: string) => /^[0-9a-f]+$/i.test(str);

/** Determines whether or not an object is an encrypted JWE */
export const isEncrypted = (item: unknown): item is JWE => {
    return JWEValidator.safeParse(item).success;
};

/**
 * tRPC data transformer that handles RegExp serialization/deserialization
 *
 * The managed-boost exclusion fields deliberately preserve exact strings and
 * list entries. Existing routes keep decoding the legacy slash-delimited wire format.
 */
export const RegExpTransformer: DataTransformer = {
    serialize(object) {
        return JSON.stringify(object, (_key, value) => {
            if (value instanceof RegExp) return value.toString(); // Converts to format /pattern/flags

            return value;
        });
    },

    deserialize(object) {
        // Old clients will for some reason already be deserialized, so this checks for that to retain
        // backwards compat
        if (typeof object !== 'string') return object;

        const deserializeValue = (value: unknown, path: string[]): unknown => {
            if (typeof value === 'string') {
                const isLiteralExclusion =
                    path[0] === 'exclude' &&
                    (path[1] === 'name' || path[1] === 'category') &&
                    (path.length === 2 || (path.length === 4 && path[2] === '$in'));
                if (isLiteralExclusion) return value;

                const match = value.match(/^\/(.*)\/([gimsuy]*)$/);

                if (match) {
                    try {
                        return new RegExp(match[1], match[2]);
                    } catch (error) {
                        console.warn(`Failed to parse RegExp: ${error}`);
                        return value;
                    }
                }
            }

            if (Array.isArray(value)) {
                return value.map((item, index) => deserializeValue(item, [...path, String(index)]));
            }

            if (value !== null && typeof value === 'object') {
                for (const [key, item] of Object.entries(value)) {
                    (value as Record<string, unknown>)[key] = deserializeValue(item, [
                        ...path,
                        key,
                    ]);
                }
            }

            return value;
        };

        return deserializeValue(JSON.parse(object), []);
    },
};

/**
 * Determines if a credential uses VC 2.0 format by checking the context array
 */
export const isVC2Format = (credential: unknown): boolean => {
    if (!credential || typeof credential !== 'object' || !('@context' in credential)) return false;

    const context = credential['@context'];

    return Array.isArray(context)
        ? context.some(value => value === 'https://www.w3.org/ns/credentials/v2')
        : context === 'https://www.w3.org/ns/credentials/v2';
};

/**
 * The marker field on the placeholder credential JSON of a "display-only anchor"
 * Boost (one created by a managed/signed-only send that had no explicit credential).
 * `'display' in boost` is NOT a safe way to detect this: ordinary Boosts commonly have
 * their own top-level `display` object too (e.g. the LearnCard app's appearance fields —
 * backgroundImage, backgroundColor, displayType), so that check produces false
 * positives on real credentials.
 */
export const DISPLAY_ONLY_ANCHOR_MARKER = 'displayOnlyAnchor' as const;

/** Detects a display-only anchor via its dedicated marker (see `DISPLAY_ONLY_ANCHOR_MARKER`). */
export const isDisplayOnlyAnchorTemplate = (credential: unknown): boolean =>
    !!credential &&
    typeof credential === 'object' &&
    (credential as Record<string, unknown>)[DISPLAY_ONLY_ANCHOR_MARKER] === true;

/** Unwraps a boost credential from a CertifiedBoostCredential, if it is one */
export const unwrapBoostCredential = (vc?: VC | UnsignedVC) => {
    if (vc?.type?.includes('CertifiedBoostCredential') && vc?.boostCredential) {
        return vc.boostCredential;
    } else {
        return vc;
    }
};

// Export helpers from shared-helpers migration
export * from './images';
export * from './arrays';
export * from './types';
export * from './strings';
export * from './numbers';
export * from './state';
export * from './bitstring-status-list';

// Export utilities from shared-types migration
export * from './Utilities';

// Export app install helpers
export * from './app-install';
export * from './credential-format';
export * from './credential-refresh';
export * from './did';
export * from './endorsement-request';
export * from './environment';

// ADR-0001 Phase 1: format-tagged credential storage projector
export * from './credential-format';

/**
 * Checks if a DID is an app-specific did:web
 *
 * App did:webs follow the pattern: `did:web:learncard.app:app:&lt;slug&gt;`
 *
 * @param did - The DID to check
 * @returns true if the DID is an app did:web, false otherwise
 */
export const isAppDidWeb = (did?: string): boolean => {
    if (!did) return false;
    // Matches did:web:<slug>:app:<slug> pattern
    const LCN_APP_DID_WEB_REGEX = /^did:web:.*:app:([^:]+)$/;
    return LCN_APP_DID_WEB_REGEX.test(did);
};

export * from './share-content-canonical';
export * from './consent-flow-contract-updates';

export * from './credential-materialization';
export * from './achievement-template-validation';
export * from './recognition-template-preview';
export * from './age-policy';
export * from './hcp-credential-mapping';
