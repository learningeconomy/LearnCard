import { createHash } from 'node:crypto';
import type { IntegrationWebhookExpectedConfig, IntegrationWebhookStatus } from '@learncard/types';
import { TRPCError } from '@trpc/server';

import { neogma } from '@instance';
import { deriveIntegrationWebhookState } from '@helpers/integrations.helpers';
import { WEBHOOK_SECRET_PREVIOUS_TTL_MS } from 'src/constants/integration-events';
import {
    decryptAndMaybeReencryptWebhookSecret,
    encryptWebhookSecret,
    generateWebhookSecret,
} from '@helpers/integration-webhook-secret.helpers';

export type IntegrationWebhookConfigInput = {
    integrationId: string;
    /** A string sets the URL, null removes it, undefined leaves it unchanged. */
    webhookUrl?: string | null;
    /** true enables contract events (if not already enabled), false disables them. */
    contractEventsEnabled?: boolean;
    expected?: IntegrationWebhookExpectedConfig;
};

export type IntegrationWebhookSecretRotationResult = {
    secret: string;
    previousSecretExpiresAt?: string;
};

export type IntegrationWebhookConfigResult = {
    /** The webhook URL after the write. null when the Integration has none. */
    webhookUrl: string | null;
    /** Plaintext signing secret. Only present when this call created the first secret. */
    secret?: string;
    /** When contract events were enabled. Absent while they are disabled. */
    contractEventsEnabledAt?: string;
};

// The dummy property takes a write lock until the statement finishes, without
// changing the persisted configuration or updatedAt if the guard rejects the write.
// Keep webhookConfigWriteLock private to this statement. It is never read or indexed.
const LOCK_WEBHOOK_CONFIG = `
    SET integration.webhookConfigWriteLock = true
    REMOVE integration.webhookConfigWriteLock`;

const CURRENT_SECRET_VERSION = `
    CASE
        WHEN integration.webhookSecretEnc IS NULL THEN 0
        WHEN coalesce(integration.webhookSecretVersion, 0) < 1 THEN 1
        ELSE integration.webhookSecretVersion
    END`;

const EXPECTED_CONFIG_MATCHES = `
    ($expected IS NULL OR (
        coalesce(integration.webhookUrl, '') = coalesce($expected.webhookUrl, '')
        AND ${CURRENT_SECRET_VERSION} = $expected.secretVersion
        AND (NOT $checkExpectedEventsEnabledAt
             OR coalesce(integration.contractEventsEnabledAt, '') = coalesce($expected.contractEventsEnabledAt, ''))
    ))`;

const assertExpectedConfigMatches = (matchesExpected: unknown): void => {
    if (matchesExpected !== true)
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'Webhook configuration changed. Review it again before retrying.',
        });
};

/**
 * Writes the webhook URL and the contract-events switch of an Integration and returns the
 * resulting configuration. The first time a URL is set a signing secret is created (secret
 * version 1) and returned in plaintext; that is the only time it is returned. A URL that
 * differs from the stored one starts with empty delivery health, because the recorded
 * successes and failures belong to the previous URL. Returns null when the Integration does
 * not exist.
 */
export const setIntegrationWebhookConfig = async ({
    integrationId,
    webhookUrl,
    contractEventsEnabled,
    expected,
}: IntegrationWebhookConfigInput): Promise<IntegrationWebhookConfigResult | null> => {
    const settingUrl = typeof webhookUrl === 'string';

    // Only stored by the query when the Integration has no secret yet.
    const newSecret = settingUrl ? generateWebhookSecret() : null;
    const newSecretEnc = newSecret ? await encryptWebhookSecret(newSecret) : null;

    // Only one unguarded concurrent call can create and receive the first secret.
    const result = await neogma.queryRunner.run(
        `MATCH (integration:Integration {id: $id})
         ${LOCK_WEBHOOK_CONFIG}
         WITH integration,
             ${EXPECTED_CONFIG_MATCHES} AS matchesExpected,
             ($webhookUrl IS NOT NULL AND integration.webhookSecretEnc IS NULL) AS createsSecret,
             ($setUrl AND coalesce(integration.webhookUrl, '') <> coalesce($webhookUrl, '')) AS urlChanges
         FOREACH (_ IN CASE WHEN matchesExpected THEN [1] ELSE [] END |
         SET integration.updatedAt = $now,
             integration.webhookUrl = CASE WHEN $setUrl THEN $webhookUrl ELSE integration.webhookUrl END,
             integration.webhookSecretVersion = CASE
                 WHEN createsSecret THEN 1 ELSE integration.webhookSecretVersion END,
             integration.webhookLastSuccessAt = CASE
                 WHEN urlChanges THEN null ELSE integration.webhookLastSuccessAt END,
             integration.webhookLastFailureAt = CASE
                 WHEN urlChanges THEN null ELSE integration.webhookLastFailureAt END,
             integration.webhookLastFailureReason = CASE
                 WHEN urlChanges THEN null ELSE integration.webhookLastFailureReason END,
             integration.webhookLastOutcome = CASE
                 WHEN urlChanges THEN null ELSE integration.webhookLastOutcome END,
             integration.webhookSecretEnc = CASE
                 WHEN createsSecret THEN $newSecretEnc
                 ELSE integration.webhookSecretEnc END,
             integration.contractEventsEnabledAt = CASE
                 WHEN $contractEventsEnabled = false THEN null
                 WHEN ($contractEventsEnabled = true OR $webhookUrl IS NOT NULL)
                     AND integration.contractEventsEnabledAt IS NULL THEN $now
                 ELSE integration.contractEventsEnabledAt END)
         RETURN matchesExpected, integration.webhookUrl AS webhookUrl,
             integration.contractEventsEnabledAt AS contractEventsEnabledAt,
             createsSecret`,
        {
            id: integrationId,
            setUrl: webhookUrl !== undefined,
            webhookUrl: webhookUrl ?? null,
            newSecretEnc,
            contractEventsEnabled: contractEventsEnabled ?? null,
            expected: expected ?? null,
            checkExpectedEventsEnabledAt: expected?.contractEventsEnabledAt !== undefined,
            now: new Date().toISOString(),
        }
    );
    const record = result.records[0];

    if (!record) return null;
    assertExpectedConfigMatches(record.get('matchesExpected'));

    const storedUrl: unknown = record.get('webhookUrl');
    const enabledAt: unknown = record.get('contractEventsEnabledAt');

    return {
        webhookUrl: typeof storedUrl === 'string' && storedUrl.length > 0 ? storedUrl : null,
        ...(newSecret && record.get('createsSecret') === true ? { secret: newSecret } : {}),
        ...(typeof enabledAt === 'string' && enabledAt.length > 0
            ? { contractEventsEnabledAt: enabledAt }
            : {}),
    };
};

/**
 * Stores a new signing secret and returns it in plaintext. The secret it replaces stays valid
 * for 24 hours. The secret version goes up by one; a secret stored before versions existed
 * counts as version 1. Returns null when the Integration does not exist. The first SET takes the
 * node's write lock before the current secret is read, so overlapping rotations run one after
 * the other and each one's previous secret is the one the rotation before it stored.
 */
export const rotateWebhookSecretForIntegration = async (
    integrationId: string,
    expected?: IntegrationWebhookExpectedConfig
): Promise<IntegrationWebhookSecretRotationResult | null> => {
    const secret = generateWebhookSecret();
    const secretEnc = await encryptWebhookSecret(secret);
    const now = new Date();
    const previousExpiresAt = new Date(
        now.getTime() + WEBHOOK_SECRET_PREVIOUS_TTL_MS
    ).toISOString();

    const result = await neogma.queryRunner.run(
        `MATCH (integration:Integration {id: $id})
         ${LOCK_WEBHOOK_CONFIG}
         WITH integration, integration.webhookSecretEnc AS previous,
             ${CURRENT_SECRET_VERSION} AS currentVersion,
             ${EXPECTED_CONFIG_MATCHES} AS matchesExpected
         FOREACH (_ IN CASE WHEN matchesExpected THEN [1] ELSE [] END |
         SET integration.webhookSecretPrevEnc = previous,
             integration.webhookSecretPrevExpiresAt = CASE
                 WHEN previous IS NULL THEN null ELSE $previousExpiresAt END,
             integration.webhookSecretEnc = $secretEnc,
             integration.webhookSecretVersion = currentVersion + 1,
             integration.updatedAt = $now)
         RETURN matchesExpected, previous IS NOT NULL AS hadPrevious`,
        {
            id: integrationId,
            secretEnc,
            previousExpiresAt,
            expected: expected ?? null,
            checkExpectedEventsEnabledAt: expected?.contractEventsEnabledAt !== undefined,
            now: now.toISOString(),
        }
    );

    const record = result.records[0];

    if (!record) return null;
    assertExpectedConfigMatches(record.get('matchesExpected'));

    return record.get('hadPrevious') === true
        ? { secret, previousSecretExpiresAt: previousExpiresAt }
        : { secret };
};

export type IntegrationWebhookDeliveryConfig = {
    webhookUrl: string;
    /** Plaintext signing secrets: the current one first, then the previous one while it is valid. */
    secrets: string[];
    /**
     * When contract events were last enabled. Absent while they are disabled: the webhook can
     * still be tested then, but no feed record may be delivered to it.
     */
    contractEventsEnabledAt?: string;
};

type StoredDeliveryState = {
    webhookUrl: unknown;
    secretEnc: unknown;
    previousEnc: unknown;
    previousExpiresAt: unknown;
    contractEventsEnabledAt: unknown;
};

const readStoredDeliveryState = async (
    integrationId: string
): Promise<StoredDeliveryState | null> => {
    const result = await neogma.queryRunner.run(
        `MATCH (integration:Integration {id: $id})
         RETURN integration.webhookUrl AS webhookUrl,
             integration.webhookSecretEnc AS secretEnc,
             integration.webhookSecretPrevEnc AS previousEnc,
             integration.webhookSecretPrevExpiresAt AS previousExpiresAt,
             integration.contractEventsEnabledAt AS contractEventsEnabledAt`,
        { id: integrationId }
    );
    const record = result.records[0];

    if (!record) return null;

    return {
        webhookUrl: record.get('webhookUrl'),
        secretEnc: record.get('secretEnc'),
        previousEnc: record.get('previousEnc'),
        previousExpiresAt: record.get('previousExpiresAt'),
        contractEventsEnabledAt: record.get('contractEventsEnabledAt'),
    };
};

const isUsablePrevious = (state: StoredDeliveryState): boolean =>
    typeof state.previousEnc === 'string' &&
    typeof state.previousExpiresAt === 'string' &&
    Date.parse(state.previousExpiresAt) > Date.now();

/**
 * SHA-256 hex of everything the delivery configuration is built from (URL, enabled time and the
 * stored encrypted secrets). It identifies a configuration without exposing or decrypting any
 * secret, and changes whenever the URL, the switch or a secret changes.
 */
const fingerprintOf = (state: StoredDeliveryState): string =>
    createHash('sha256')
        .update(
            JSON.stringify([
                state.webhookUrl ?? null,
                state.contractEventsEnabledAt ?? null,
                state.secretEnc ?? null,
                isUsablePrevious(state) ? state.previousEnc : null,
            ])
        )
        .digest('hex');

const compareAndSwapWebhookSecret = async (
    integrationId: string,
    property: 'webhookSecretEnc' | 'webhookSecretPrevEnc',
    expectedOldEnc: string,
    nextEnc: string
): Promise<boolean> => {
    try {
        const result = await neogma.queryRunner.run(
            `MATCH (integration:Integration {id: $id})
             WHERE integration.${property} = $expectedOldEnc
             SET integration.${property} = $nextEnc
             RETURN count(integration) AS updated`,
            { id: integrationId, expectedOldEnc, nextEnc }
        );

        const updated = result.records[0]?.get('updated');
        const count =
            typeof updated === 'object' && updated !== null && 'toNumber' in updated
                ? (updated as { toNumber: () => number }).toNumber()
                : Number(updated ?? 0);

        return count > 0;
    } catch {
        return false;
    }
};

const buildDeliveryConfig = async (
    integrationId: string,
    state: StoredDeliveryState
): Promise<IntegrationWebhookDeliveryConfig | null> => {
    const { webhookUrl, secretEnc, previousEnc, contractEventsEnabledAt } = state;

    if (typeof webhookUrl !== 'string' || webhookUrl.length === 0) return null;
    if (typeof secretEnc !== 'string' || secretEnc.length === 0) return null;

    const primary = await decryptAndMaybeReencryptWebhookSecret(secretEnc);

    if (primary.reencrypted) {
        const swapped = await compareAndSwapWebhookSecret(
            integrationId,
            'webhookSecretEnc',
            secretEnc,
            primary.reencrypted
        );

        if (swapped) state.secretEnc = primary.reencrypted;
    }

    const secrets = [primary.secret];

    if (isUsablePrevious(state)) {
        try {
            const prevEncStr = String(previousEnc);
            const prev = await decryptAndMaybeReencryptWebhookSecret(prevEncStr);

            if (prev.reencrypted) {
                const swapped = await compareAndSwapWebhookSecret(
                    integrationId,
                    'webhookSecretPrevEnc',
                    prevEncStr,
                    prev.reencrypted
                );

                if (swapped) state.previousEnc = prev.reencrypted;
            }

            secrets.push(prev.secret);
        } catch {
            // The current secret alone still produces a valid signature.
            console.warn('integration_events: previous_secret_unreadable');
        }
    }

    return {
        webhookUrl,
        secrets,
        ...(typeof contractEventsEnabledAt === 'string' && contractEventsEnabledAt.length > 0
            ? { contractEventsEnabledAt }
            : {}),
    };
};

/**
 * Reads what signed delivery needs: the webhook URL, the decrypted signing secrets and whether
 * contract events are enabled. Returns null when the Integration does not exist, has no webhook
 * URL, or has no secret. The result must never be returned by a route or written to a log.
 */
export const getIntegrationWebhookDeliveryConfig = async (
    integrationId: string
): Promise<IntegrationWebhookDeliveryConfig | null> => {
    const state = await readStoredDeliveryState(integrationId);

    return state ? buildDeliveryConfig(integrationId, state) : null;
};

export type IntegrationWebhookDeliverySnapshot = {
    /** Fingerprint of the stored state the config was built from. null when there is no Integration. */
    fingerprint: string | null;
    config: IntegrationWebhookDeliveryConfig | null;
};

/** Like getIntegrationWebhookDeliveryConfig, plus the fingerprint of the state it was read from. */
export const getIntegrationWebhookDeliverySnapshot = async (
    integrationId: string
): Promise<IntegrationWebhookDeliverySnapshot> => {
    const state = await readStoredDeliveryState(integrationId);

    if (!state) return { fingerprint: null, config: null };

    const config = await buildDeliveryConfig(integrationId, state);

    return { fingerprint: fingerprintOf(state), config };
};

/**
 * One cheap read that tells whether the delivery configuration changed: returns the fingerprint
 * of the stored state without decrypting anything. null when the Integration does not exist.
 */
export const getIntegrationWebhookDeliveryFingerprint = async (
    integrationId: string
): Promise<string | null> => {
    const state = await readStoredDeliveryState(integrationId);

    return state ? fingerprintOf(state) : null;
};

const optionalString = (value: unknown): string | undefined =>
    typeof value === 'string' && value.length > 0 ? value : undefined;

/**
 * The statement behind getIntegrationWebhook. Both counts are answered by the
 * IntegrationEvent(integrationId, deliveryState, attempts) index, which is created with the
 * rest of the schema at service start (models/index.ts includes
 * contractEventMaintenanceSchema) and again by every worker pass. There is no USING INDEX
 * hint on purpose: a read route does not run schema setup, and without the index the
 * statement is still correct, only slower.
 */
export const INTEGRATION_WEBHOOK_STATUS_CYPHER = `MATCH (integration:Integration {id: $id})
     CALL {
         MATCH (record:IntegrationEvent)
         WHERE record.integrationId = $id AND record.deliveryState = 'pending'
             AND record.attempts = 0
         RETURN count(record) AS pendingDeliveries
     }
     CALL {
         MATCH (record:IntegrationEvent)
         WHERE record.integrationId = $id AND record.deliveryState = 'pending'
             AND record.attempts > 0
         RETURN count(record) AS retryingDeliveries
     }
     RETURN integration.webhookUrl AS webhookUrl,
         integration.contractEventsEnabledAt AS contractEventsEnabledAt,
         integration.webhookSecretEnc IS NOT NULL AS hasSecret,
         integration.webhookSecretVersion AS secretVersion,
         integration.webhookSecretPrevEnc IS NOT NULL AS hasPreviousSecret,
         integration.webhookSecretPrevExpiresAt AS previousSecretExpiresAt,
         integration.webhookLastSuccessAt AS lastSuccessAt,
         integration.webhookLastFailureAt AS lastFailureAt,
         integration.webhookLastFailureReason AS lastFailureReason,
         integration.webhookLastOutcome AS lastOutcome,
         pendingDeliveries, retryingDeliveries`;

/**
 * Reads the webhook configuration and delivery health of an Integration. Secrets, encrypted
 * or not, are not read. Returns null when the Integration does not exist.
 */
export const readIntegrationWebhookStatus = async (
    integrationId: string
): Promise<IntegrationWebhookStatus | null> => {
    const result = await neogma.queryRunner.run(INTEGRATION_WEBHOOK_STATUS_CYPHER, {
        id: integrationId,
    });
    const record = result.records[0];

    if (!record) return null;

    const webhookUrl = optionalString(record.get('webhookUrl')) ?? null;
    const contractEventsEnabledAt = optionalString(record.get('contractEventsEnabledAt'));
    const hasSecret = record.get('hasSecret') === true;
    const storedVersion = Number(record.get('secretVersion') ?? 0);
    const previousSecretExpiresAt = optionalString(record.get('previousSecretExpiresAt'));
    const lastSuccessAt = optionalString(record.get('lastSuccessAt'));
    const lastFailureAt = optionalString(record.get('lastFailureAt'));
    const lastFailureReason = optionalString(record.get('lastFailureReason'));
    const storedOutcome: unknown = record.get('lastOutcome');
    const lastOutcome =
        storedOutcome === 'success' || storedOutcome === 'failure' ? storedOutcome : undefined;

    return {
        webhookUrl,
        state: deriveIntegrationWebhookState({
            webhookUrl,
            contractEventsEnabledAt,
            lastSuccessAt,
            lastFailureAt,
            lastOutcome,
        }),
        ...(contractEventsEnabledAt ? { contractEventsEnabledAt } : {}),
        hasSecret,
        // A secret stored before versions existed is version 1.
        secretVersion: hasSecret ? Math.max(1, storedVersion) : 0,
        ...(record.get('hasPreviousSecret') === true &&
        previousSecretExpiresAt &&
        Date.parse(previousSecretExpiresAt) > Date.now()
            ? { previousSecretExpiresAt }
            : {}),
        ...(lastSuccessAt ? { lastSuccessAt } : {}),
        ...(lastFailureAt ? { lastFailureAt } : {}),
        ...(lastFailureAt && lastFailureReason ? { lastFailureReason } : {}),
        pendingDeliveries: Number(record.get('pendingDeliveries')),
        retryingDeliveries: Number(record.get('retryingDeliveries')),
    };
};
