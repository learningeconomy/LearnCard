import { randomBytes } from 'node:crypto';

import { hasLegacyX25519Recipient, type JWE } from '@learncard/types';

import { isPqcLazyReencryptXWingEnabled, isPqcWriteXWingEnabled } from '@environment';
import { getLearnCard } from '@helpers/learnCard.helpers';

export const WEBHOOK_SECRET_PREFIX = 'whsec_';
export const WEBHOOK_SECRET_JWE_PREFIX = 'lc-whsec-jwe:v1:';

const shouldWriteXWing = (): boolean => isPqcWriteXWingEnabled();

const shouldLazyReencryptXWing = (): boolean => isPqcLazyReencryptXWingEnabled();

const encryptWebhookSecretToXWing = async (secret: string): Promise<string> => {
    const learnCard = await getLearnCard();
    const { d: _private, ...publicXWingJwk } = learnCard.invoke.deriveXWingKeyFromJwk(
        learnCard.id.keypair()
    );
    const jwe = await learnCard.invoke.createDagJweForKeys(
        { secret },
        [{ jwk: publicXWingJwk }],
        [],
        true
    );

    return `${WEBHOOK_SECRET_JWE_PREFIX}${JSON.stringify(jwe)}`;
};

/** A new plaintext signing secret: `whsec_` plus 32 random bytes in base64url. */
export const generateWebhookSecret = (): string =>
    `${WEBHOOK_SECRET_PREFIX}${randomBytes(32).toString('base64url')}`;

/** True when a stored encrypted webhook secret still carries a legacy X25519 recipient. */
export const isLegacyX25519WebhookSecret = (stored: string): boolean => {
    if (!stored.startsWith(WEBHOOK_SECRET_JWE_PREFIX)) return false;

    try {
        const jwe = JSON.parse(stored.slice(WEBHOOK_SECRET_JWE_PREFIX.length)) as JWE;

        return hasLegacyX25519Recipient(jwe);
    } catch {
        return false;
    }
};

/** Encrypts a signing secret to the brain-service key before it is stored on an Integration. */
export const encryptWebhookSecret = async (secret: string): Promise<string> => {
    if (shouldWriteXWing()) return encryptWebhookSecretToXWing(secret);

    const learnCard = await getLearnCard();
    const jwe = await learnCard.invoke.createDagJwe({ secret }, [learnCard.id.did()]);

    return `${WEBHOOK_SECRET_JWE_PREFIX}${JSON.stringify(jwe)}`;
};

/** Decrypts a stored signing secret. Only delivery and rotation may call this. */
export const decryptWebhookSecret = async (stored: string): Promise<string> => {
    if (!stored.startsWith(WEBHOOK_SECRET_JWE_PREFIX)) {
        throw new Error('Webhook secret is not encrypted');
    }

    const learnCard = await getLearnCard();
    const jwe = JSON.parse(stored.slice(WEBHOOK_SECRET_JWE_PREFIX.length)) as JWE;
    const decrypted = await learnCard.invoke.decryptDagJwe<unknown>(jwe);

    // Some crypto backends return an empty value instead of rejecting failed decryption.
    if (
        !decrypted ||
        typeof decrypted !== 'object' ||
        !('secret' in decrypted) ||
        typeof decrypted.secret !== 'string' ||
        decrypted.secret.length === 0
    ) {
        throw new Error('Unable to decrypt webhook secret');
    }

    return decrypted.secret;
};

/**
 * Decrypts a stored webhook secret and, when Phase C lazy re-encryption is enabled and the
 * stored JWE still uses legacy X25519, produces a freshly encrypted X-Wing replacement after
 * verifying the replacement decrypts identically to the original plaintext.
 */
export const decryptAndMaybeReencryptWebhookSecret = async (
    stored: string
): Promise<{ secret: string; reencrypted?: string }> => {
    const secret = await decryptWebhookSecret(stored);

    if (!shouldLazyReencryptXWing() || !isLegacyX25519WebhookSecret(stored)) return { secret };

    try {
        const candidate = await encryptWebhookSecretToXWing(secret);

        if (isLegacyX25519WebhookSecret(candidate)) return { secret };

        const verified = await decryptWebhookSecret(candidate);

        if (verified !== secret) {
            console.warn(
                '[pqc] Webhook secret X-Wing re-encryption verification failed; keeping existing secret'
            );

            return { secret };
        }

        return { secret, reencrypted: candidate };
    } catch (error) {
        // Best-effort lazy re-encryption must never interrupt webhook delivery.
        console.warn('[pqc] Webhook secret X-Wing lazy re-encryption failed', error);

        return { secret };
    }
};
