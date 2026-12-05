import { hasLegacyX25519Recipient, type JWE } from '@learncard/types';

import { isPqcLazyReencryptXWingEnabled, isPqcWriteXWingEnabled } from '@environment';
import { getLearnCard } from '@helpers/learnCard.helpers';

export const INBOX_JWE_PREFIX = 'lc-inbox-jwe:v1:';

const shouldWriteXWing = (): boolean => isPqcWriteXWingEnabled();

const shouldLazyReencryptXWing = (): boolean => isPqcLazyReencryptXWingEnabled();

const encryptInboxCredentialToXWing = async (credential: string): Promise<string> => {
    const learnCard = await getLearnCard();
    const { d: _private, ...publicXWingJwk } = learnCard.invoke.deriveXWingKeyFromJwk(
        learnCard.id.keypair()
    );
    const jwe = await learnCard.invoke.createDagJweForKeys(
        { credential },
        [{ jwk: publicXWingJwk }],
        [],
        true
    );

    return `${INBOX_JWE_PREFIX}${JSON.stringify(jwe)}`;
};

export const isEncryptedInboxCredential = (credential: string): boolean =>
    credential.startsWith(INBOX_JWE_PREFIX);

/** True when an encrypted inbox payload still carries a legacy X25519 recipient. */
export const isLegacyX25519InboxCredential = (credential: string): boolean => {
    if (!isEncryptedInboxCredential(credential)) return false;

    try {
        const jwe = JSON.parse(credential.slice(INBOX_JWE_PREFIX.length)) as JWE;

        return hasLegacyX25519Recipient(jwe);
    } catch {
        return false;
    }
};

/** Encrypts an inbox payload to the brain-service key before it crosses the persistence boundary. */
export const encryptInboxCredential = async (credential: string): Promise<string> => {
    if (isEncryptedInboxCredential(credential)) return credential;

    if (shouldWriteXWing()) return encryptInboxCredentialToXWing(credential);

    const learnCard = await getLearnCard();
    const jwe = await learnCard.invoke.createDagJwe({ credential }, [learnCard.id.did()]);

    return `${INBOX_JWE_PREFIX}${JSON.stringify(jwe)}`;
};

/** Decrypts only for finalization. Plaintext support is temporary for rolling migration. */
export const decryptInboxCredential = async (credential?: string): Promise<string> => {
    if (!credential) throw new Error('Inbox credential payload has already been removed');
    if (!isEncryptedInboxCredential(credential)) return credential;

    const learnCard = await getLearnCard();
    const jwe = JSON.parse(credential.slice(INBOX_JWE_PREFIX.length)) as JWE;
    const decrypted = await learnCard.invoke.decryptDagJwe<unknown>(jwe);

    // Some crypto backends return an empty value instead of rejecting failed decryption.
    if (
        !decrypted ||
        typeof decrypted !== 'object' ||
        !('credential' in decrypted) ||
        typeof decrypted.credential !== 'string'
    ) {
        throw new Error('Unable to decrypt inbox credential payload');
    }

    return decrypted.credential;
};

/**
 * Decrypts a stored inbox credential and, when Phase C lazy re-encryption is enabled and the
 * stored JWE still uses legacy X25519, returns a verified freshly encrypted X-Wing replacement.
 */
export const decryptAndMaybeReencryptInboxCredential = async (
    stored?: string
): Promise<{ credential: string; reencrypted?: string }> => {
    const credential = await decryptInboxCredential(stored);

    if (!stored || !shouldLazyReencryptXWing() || !isLegacyX25519InboxCredential(stored)) {
        return { credential };
    }

    const candidate = await encryptInboxCredentialToXWing(credential);

    if (isLegacyX25519InboxCredential(candidate)) return { credential };

    const verified = await decryptInboxCredential(candidate);

    if (verified !== credential) {
        throw new Error('Inbox credential X-Wing re-encryption verification failed');
    }

    return { credential, reencrypted: candidate };
};
