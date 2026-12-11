import { useLayoutEffect, useRef, useState } from 'react';
import { IntegrationWebhookUrlValidator, type ReferralProgram } from '@learncard/types';
import { useWallet } from 'learn-card-base';
import {
    LEARNCARD_NETWORK_STAGING_URL,
    LEARNCARD_NETWORK_URL,
} from 'learn-card-base/constants/Networks';
import { currentUserStore } from 'learn-card-base/stores/currentUserStore';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { switchedProfileStore } from 'learn-card-base/stores/walletStore';

import { DEVELOPER_DOCS } from '../../../../../helpers/externalLinkHelpers';

type InitWallet = ReturnType<typeof useWallet>['initWallet'];
type Card = Awaited<ReturnType<InitWallet>>['invoke'];
type Environment = 'local' | 'staging' | 'production' | 'custom';

export interface ReferralHandoffOptions {
    program: ReferralProgram;
    contractUri: string;
    onWebhookChanged?: () => void | Promise<void>;
}

export interface ReferralHandoffCredentials {
    environment: Environment;
    network: string;
    contractUri: string;
    documentationUrl: string;
    referrerId: string;
    grantId: string;
    apiToken: string;
    integrationId?: string;
    webhookSecret?: string;
}

type ConfiguredWebhook = {
    kind: 'configured';
    id: string;
    url: string;
    hasSecret: boolean;
    version: number;
    enabledAt?: string;
};

type Webhook =
    { kind: 'missing'; id?: string; version?: number } | { kind: 'failed' } | ConfiguredWebhook;

type HandoffState = {
    key: string;
    credentials?: ReferralHandoffCredentials;
    webhook?: Webhook;
    error?: 'create' | 'rotation' | 'enable-webhook';
    unresolvedGrant?: string;
    requestedWebhookUrl?: string;
};

type Operation = 'create' | 'check-webhook' | 'enable-webhook' | 'rotate';
type HandoffResult = Omit<HandoffState, 'key'> & { webhookChanged?: boolean };

const sameWebhookConfig = (
    webhook: Webhook,
    expected: ConfiguredWebhook
): webhook is ConfiguredWebhook =>
    webhook.kind === 'configured' &&
    webhook.id === expected.id &&
    webhook.url === expected.url &&
    webhook.version === expected.version;

const DOCS_URL = `${DEVELOPER_DOCS}understand/consentflow-overview/brokered-referrals`;

const normalizeNetwork = (network: string): string => network.replace(/\/$/, '');

const getEnvironment = (network: string): Environment => {
    if (network === LEARNCARD_NETWORK_STAGING_URL) return 'staging';
    if (network === LEARNCARD_NETWORK_URL) return 'production';
    if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/.test(network)) return 'local';
    return 'custom';
};

const publicNetwork = (network: string): string => {
    try {
        const url = new URL(network);
        return ['https:', 'http:'].includes(url.protocol) ? url.origin + url.pathname : '';
    } catch {
        return '';
    }
};

export const isReferralWebhookUrl = (url: string): boolean =>
    url.startsWith('https://') &&
    !url.includes('#') &&
    IntegrationWebhookUrlValidator.safeParse(url).success;

const activeAccount = (): string =>
    JSON.stringify([
        networkStore.get.networkUrl(),
        currentUserStore.get.currentUser()?.uid,
        switchedProfileStore.get.switchedDid(),
    ]);

const getRecipientAccess = async (
    initWallet: InitWallet,
    { program, contractUri }: ReferralHandoffOptions,
    referrerId: string,
    assertCurrent: () => void
) => {
    if (!contractUri || !program.referrers.includes(referrerId))
        throw new Error('Referral unavailable');

    const { invoke: owner } = await initWallet();
    assertCurrent();
    const [ownerProfile, contract] = await Promise.all([
        owner.getProfile(),
        owner.getContract(contractUri),
    ]);
    const recipients = contract.recipients ?? [];
    const allowed = recipients.find(recipient => recipient.profileId === referrerId);
    if (
        !ownerProfile ||
        !('did' in ownerProfile) ||
        ownerProfile.profileId !== program.partner ||
        ownerProfile.did !== contract.owner.did ||
        contract.owner.profileId !== program.partner ||
        contract.referralProgram !== program.name ||
        contract.uri !== contractUri ||
        contract.status !== 'active' ||
        (contract.expiresAt && !(Date.parse(contract.expiresAt) > Date.now())) ||
        !allowed?.did
    )
        throw new Error('Referral unavailable');

    assertCurrent();
    const { invoke: administrator } = await initWallet(undefined, true);
    const matches = await administrator.getManagedServiceProfiles({ id: referrerId, limit: 2 });
    const [referrer] = matches.records;
    if (
        matches.hasMore ||
        matches.records.length !== 1 ||
        referrer?.profileId !== referrerId ||
        referrer.type !== 'organization' ||
        referrer.did !== allowed.did
    )
        throw new Error('Referrer unavailable');

    assertCurrent();
    const { invoke } = await initWallet(undefined, referrer.did);
    const recipientProfile = await invoke.getProfile();
    if (
        !recipientProfile ||
        !('did' in recipientProfile) ||
        recipientProfile.profileId !== referrerId ||
        recipientProfile.did !== referrer.did
    )
        throw new Error('Referrer unavailable');

    assertCurrent();
    const readable =
        !!program.delivery?.readable &&
        (contract.readableDeliveryRecipients ?? []).some(
            recipient =>
                recipient.profileId === referrerId &&
                recipient.enabled &&
                recipient.disclosureVersion === '2'
        );

    return { invoke, readable };
};

const inspectWebhook = async (invoke: Card, programName: string): Promise<Webhook> => {
    try {
        const name = `Referral: ${programName}`;
        const integrations = await invoke.getIntegrations({ query: { name }, limit: 2 });
        const [integration] = integrations.records;
        if (integrations.hasMore || integrations.records.length > 1) return { kind: 'failed' };
        if (!integration) return { kind: 'missing' };
        if (integration.name !== name || !integration.id) return { kind: 'failed' };

        const status = await invoke.getIntegrationWebhook(integration.id);
        if (!status.webhookUrl)
            return { kind: 'missing', id: integration.id, version: status.secretVersion };
        return {
            kind: 'configured',
            id: integration.id,
            url: status.webhookUrl,
            hasSecret: status.hasSecret,
            version: status.secretVersion,
            enabledAt: status.contractEventsEnabledAt,
        };
    } catch {
        return { kind: 'failed' };
    }
};

const completeWebhook = async (
    invoke: Card,
    programName: string,
    webhook: Webhook,
    requestedUrl: string | undefined,
    assertCurrent: () => void
): Promise<{
    webhook: Webhook;
    integrationId?: string;
    webhookSecret?: string;
    webhookChanged?: boolean;
}> => {
    if (webhook.kind === 'failed') return { webhook };
    if (webhook.kind === 'configured' && (webhook.hasSecret || !webhook.enabledAt))
        return { webhook, integrationId: webhook.id };

    const webhookUrl = webhook.kind === 'configured' ? webhook.url : requestedUrl;
    let integrationId = webhook.id;
    if (!webhookUrl) return { webhook, integrationId };

    try {
        assertCurrent();
        if (!integrationId) {
            integrationId = await invoke.addIntegration({
                name: `Referral: ${programName}`,
                whitelistedDomains: [],
            });
        }
        // Refresh after possible creation to avoid overwriting a configured endpoint.
        const latest = await inspectWebhook(invoke, programName);
        if (latest.kind === 'failed' || latest.id !== integrationId)
            return { webhook: { kind: 'failed' }, integrationId };
        if (latest.kind === 'configured' && (latest.hasSecret || !latest.enabledAt))
            return { webhook: latest, integrationId };
        if (latest.version === undefined) return { webhook: { kind: 'failed' }, integrationId };

        const existingUrl = latest.kind === 'configured' ? latest.url : null;
        assertCurrent();
        const registration = await invoke.setIntegrationWebhook(
            integrationId,
            existingUrl ?? webhookUrl,
            {
                webhookUrl: existingUrl,
                secretVersion: latest.version,
                ...(latest.kind === 'configured' && {
                    contractEventsEnabledAt: latest.enabledAt ?? null,
                }),
            }
        );
        if (!registration.webhookUrl)
            return {
                webhook: { kind: 'failed' },
                integrationId,
                webhookSecret: registration.secret,
            };

        return {
            webhook: {
                kind: 'configured',
                id: integrationId,
                url: registration.webhookUrl,
                version: registration.secret ? 1 : latest.version,
                hasSecret: Boolean(registration.secret || latest.version),
                enabledAt: registration.contractEventsEnabledAt,
            },
            integrationId,
            webhookSecret: registration.secret,
            webhookChanged: true,
        };
    } catch {
        return { webhook: { kind: 'failed' }, integrationId };
    }
};

class GrantCleanupError extends Error {
    constructor(readonly grant: string) {
        super('Auth grant cleanup could not be confirmed');
    }
}

const issueToken = async (
    invoke: Card,
    programName: string,
    readable: boolean,
    webhook: boolean,
    assertCurrent: () => void
): Promise<Pick<ReferralHandoffCredentials, 'apiToken' | 'grantId'>> => {
    const name = `Referral handoff: ${programName} (${crypto.randomUUID()})`;
    const scope = [
        'contracts:read',
        'contracts:write',
        'contracts-data:read',
        ...(readable ? ['contracts-data:decrypt'] : []),
        ...(webhook ? ['integrations:read'] : []),
    ].join(' ');

    assertCurrent();
    let grantId: string;
    try {
        grantId = await invoke.addAuthGrant({ name, scope });
    } catch {
        // A timed-out create can leave an active grant. Reconcile by this attempt's unique name.
        const grants = await invoke.getAuthGrants({ query: { name }, limit: 2 }).catch(() => null);
        if (!grants) throw new GrantCleanupError(name);
        const matching = grants.filter(grant => grant.name === name && grant.status === 'active');
        if (matching.length === 1 && matching[0]?.id && matching[0].scope === scope) {
            grantId = matching[0].id;
        } else if (matching.length) {
            throw new GrantCleanupError(name);
        } else {
            throw new Error('Auth grant not created');
        }
    }

    try {
        assertCurrent();
        const apiToken = await invoke.getAPITokenForAuthGrant(grantId);
        assertCurrent();
        if (!apiToken) throw new Error('Empty API token');
        return { apiToken, grantId };
    } catch {
        const revoked = await invoke.revokeAuthGrant(grantId).catch(() => false);
        if (!revoked) throw new GrantCleanupError(grantId);
        throw new Error('API token unavailable');
    }
};

/**
 * Retain credentials only for this mounted handoff and identity, with no query or storage writes.
 * Select a single referrer so an exported package can be handed to that organization alone.
 */
export const useReferralHandoff = ({
    program,
    contractUri,
    onWebhookChanged,
}: ReferralHandoffOptions) => {
    const { initWallet } = useWallet();
    const network = networkStore.use.networkUrl();
    const userId = currentUserStore.use.currentUser()?.uid;
    const activeDid = switchedProfileStore.use.switchedDid();
    const account = JSON.stringify([network, userId, activeDid]);
    const networkUrl = publicNetwork(normalizeNetwork(network));
    const environment = getEnvironment(networkUrl);
    const key = JSON.stringify([account, contractUri, program]);
    const current = useRef<string | null>(null);
    const locked = useRef(false);
    const [saved, setSaved] = useState<HandoffState>();
    const [operation, setOperation] = useState<Operation>();

    useLayoutEffect(() => {
        current.current = key;
        setSaved(undefined);
        return () => {
            current.current = null;
        };
    }, [key]);

    const state = saved?.key === key ? saved : undefined;

    const run = async (
        kind: Operation,
        action: (assertCurrent: () => void) => Promise<HandoffResult>
    ): Promise<void> => {
        const isCurrent = () =>
            !!userId && !!networkUrl && current.current === key && activeAccount() === account;
        if (locked.current || !isCurrent()) return;
        const assertCurrent = () => {
            if (!isCurrent()) throw new Error('Handoff context changed');
        };
        locked.current = true;
        setOperation(kind);
        try {
            const { webhookChanged, ...next } = await action(assertCurrent);
            if (isCurrent()) {
                setSaved({ ...next, key });
                if (webhookChanged) {
                    void Promise.resolve()
                        .then(() => {
                            if (isCurrent()) return onWebhookChanged?.();
                        })
                        .catch(() => undefined);
                }
            }
        } catch (error) {
            if (isCurrent())
                setSaved({
                    ...state,
                    key,
                    ...(kind === 'check-webhook'
                        ? { webhook: { kind: 'failed' }, error: undefined }
                        : { error: kind === 'rotate' ? 'rotation' : kind }),
                    ...(error instanceof GrantCleanupError && { unresolvedGrant: error.grant }),
                });
        } finally {
            locked.current = false;
            if (current.current !== null) setOperation(undefined);
        }
    };

    const generate = async (referrerId: string, webhookUrl = ''): Promise<void> => {
        if (state?.credentials || state?.unresolvedGrant) return;
        await run('create', async assertCurrent => {
            const requestedWebhookUrl = webhookUrl.trim() || undefined;
            if (requestedWebhookUrl && !isReferralWebhookUrl(requestedWebhookUrl))
                throw new Error('Invalid HTTPS webhook URL');
            const { invoke, readable } = await getRecipientAccess(
                initWallet,
                { program, contractUri },
                referrerId,
                assertCurrent
            );
            const webhook = await inspectWebhook(invoke, program.name);
            const token = await issueToken(
                invoke,
                program.name,
                readable,
                webhook.kind === 'configured' ||
                    !!(
                        requestedWebhookUrl ||
                        program.delivery?.webhook ||
                        program.delivery?.webhookEnv
                    ),
                assertCurrent
            );
            try {
                const result = await completeWebhook(
                    invoke,
                    program.name,
                    webhook,
                    requestedWebhookUrl,
                    assertCurrent
                );
                assertCurrent();
                return {
                    webhook: result.webhook,
                    webhookChanged: result.webhookChanged,
                    requestedWebhookUrl,
                    credentials: {
                        environment,
                        network: networkUrl,
                        contractUri,
                        documentationUrl: DOCS_URL,
                        referrerId,
                        ...token,
                        ...(result.integrationId && { integrationId: result.integrationId }),
                        ...(result.webhookSecret && { webhookSecret: result.webhookSecret }),
                    },
                };
            } catch {
                // Never leave the newly created token grant usable if the recipient/context changed.
                const revoked = await invoke.revokeAuthGrant(token.grantId).catch(() => false);
                if (!revoked) throw new GrantCleanupError(token.grantId);
                throw new Error('Handoff context changed');
            }
        });
    };

    const checkWebhook = async (): Promise<void> => {
        const credentials = state?.credentials;
        if (!credentials || credentials.webhookSecret) return;
        await run('check-webhook', async assertCurrent => {
            const { invoke } = await getRecipientAccess(
                initWallet,
                { program, contractUri },
                credentials.referrerId,
                assertCurrent
            );
            const currentWebhook = await inspectWebhook(invoke, program.name);
            const result = await completeWebhook(
                invoke,
                program.name,
                currentWebhook,
                state?.requestedWebhookUrl,
                assertCurrent
            );
            return {
                webhook: result.webhook,
                webhookChanged:
                    result.webhookChanged ||
                    (result.webhook.kind === 'configured' && !!result.webhook.enabledAt),
                requestedWebhookUrl: state?.requestedWebhookUrl,
                credentials: {
                    ...credentials,
                    integrationId: result.integrationId,
                    webhookSecret: result.webhookSecret,
                },
            };
        });
    };

    const enableWebhook = async (): Promise<void> => {
        const credentials = state?.credentials;
        const expected = state?.webhook;
        if (!credentials || expected?.kind !== 'configured' || expected.enabledAt) return;

        await run('enable-webhook', async assertCurrent => {
            const { invoke } = await getRecipientAccess(
                initWallet,
                { program, contractUri },
                credentials.referrerId,
                assertCurrent
            );
            let webhook = await inspectWebhook(invoke, program.name);
            if (sameWebhookConfig(webhook, expected) && !webhook.enabledAt) {
                assertCurrent();
                const registration = await invoke
                    .setIntegrationWebhook(webhook.id, webhook.url, {
                        webhookUrl: webhook.url,
                        secretVersion: webhook.version,
                        contractEventsEnabledAt: null,
                    })
                    .catch(() => undefined);
                if (
                    registration?.webhookUrl === expected.url &&
                    registration.contractEventsEnabledAt
                )
                    return {
                        credentials: {
                            ...credentials,
                            ...(registration.secret && { webhookSecret: registration.secret }),
                        },
                        webhook: {
                            ...webhook,
                            version: registration.secret ? 1 : webhook.version,
                            hasSecret: Boolean(registration.secret || webhook.hasSecret),
                            enabledAt: registration.contractEventsEnabledAt,
                        },
                        webhookChanged: true,
                    };
                webhook = await inspectWebhook(invoke, program.name);
            }

            const enabled = webhook.kind === 'configured' && !!webhook.enabledAt;
            return {
                credentials: {
                    ...credentials,
                    integrationId: webhook.kind === 'configured' ? webhook.id : undefined,
                },
                webhook,
                webhookChanged: enabled,
                ...(sameWebhookConfig(webhook, expected) && enabled
                    ? {}
                    : { error: 'enable-webhook' }),
            };
        });
    };

    const rotateWebhook = async (confirmed: boolean): Promise<void> => {
        const credentials = state?.credentials;
        const expected = state?.webhook;
        if (
            !confirmed ||
            !credentials ||
            credentials.webhookSecret ||
            expected?.kind !== 'configured' ||
            !expected.hasSecret
        )
            return;

        await run('rotate', async assertCurrent => {
            const { invoke } = await getRecipientAccess(
                initWallet,
                { program, contractUri },
                credentials.referrerId,
                assertCurrent
            );
            const webhook = await inspectWebhook(invoke, program.name);
            if (
                webhook.kind !== 'configured' ||
                !webhook.hasSecret ||
                webhook.id !== expected.id ||
                webhook.version !== expected.version ||
                webhook.url !== expected.url
            )
                return {
                    credentials: {
                        ...credentials,
                        integrationId: webhook.kind === 'configured' ? webhook.id : undefined,
                    },
                    webhook,
                    error: 'rotation',
                };

            assertCurrent();
            const rotated = await invoke.rotateIntegrationWebhookSecret(webhook.id, {
                webhookUrl: webhook.url,
                secretVersion: webhook.version,
            });
            if (!rotated.secret) throw new Error('Webhook secret unavailable');
            return { credentials: { ...credentials, webhookSecret: rotated.secret }, webhook };
        });
    };

    return {
        environment,
        network: networkUrl,
        documentationUrl: DOCS_URL,
        operation,
        credentials: state?.credentials,
        webhook: state?.webhook,
        error: state?.error,
        unresolvedGrant: state?.unresolvedGrant,
        generate,
        checkWebhook,
        enableWebhook,
        rotateWebhook,
        clear: () => {
            if (!locked.current) setSaved(undefined);
        },
    };
};
