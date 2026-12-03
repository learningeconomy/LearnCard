import { useRef, useState } from 'react';
import {
    buildReferralConsentContract,
    prepareReferralContract,
    type ConsentFlowContract,
    type LCNProfile,
    type ReferralContractPlan,
    type ReferralProgram,
    type SendContractRequestResult,
    type IntegrationTestEventResult,
} from '@learncard/types';
import { useWallet } from 'learn-card-base';
import { useTenantConfig } from 'learn-card-base/config/TenantConfigProvider';
import { LEARNCARD_NETWORK_STAGING_URL } from 'learn-card-base/constants/Networks';
import { currentUserStore } from 'learn-card-base/stores/currentUserStore';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { switchedProfileStore } from 'learn-card-base/stores/walletStore';

import { useContractRequestsEnabled } from '../../../../../hooks/useContractRequestsEnabled';

type InitializeWallet = ReturnType<typeof useWallet>['initWallet'];
type TenantConfig = ReturnType<typeof useTenantConfig>;

type SetupError =
    | 'invalid-program'
    | 'wrong-owner'
    | 'unmanaged-referrer'
    | 'preflight-failed'
    | 'apply-failed'
    | 'webhook-test-failed'
    | 'test-referral-failed';

type SetupStatus = 'idle' | 'checking' | 'ready' | 'applying' | 'applied' | 'sending-test';

export interface ReferralWebhookCheck {
    referrerId: string;
    integrationId?: string;
    configured: boolean;
    verified: boolean;
}

interface SetupReadiness {
    contract: boolean;
    signing: boolean;
    readableDelivery: boolean;
    webhook: boolean;
    webhooks: ReferralWebhookCheck[];
}

interface CheckedProgram {
    ownerDid: string;
    plan: ReferralContractPlan;
    readiness: SetupReadiness;
    referrers: Array<{ profileId: string; did: string }>;
}

interface SetupState {
    key: string;
    status: SetupStatus;
    checked?: CheckedProgram;
    error?: SetupError;
    testRequest?: SendContractRequestResult;
}

class ReferralSetupError extends Error {
    constructor(readonly code: SetupError) {
        super(code);
    }
}

const getErrorCode = (error: unknown, fallback: SetupError): SetupError =>
    error instanceof ReferralSetupError ? error.code : fallback;

const checkIntegrationWebhook = async (
    initWallet: InitializeWallet,
    programName: string,
    referrer: CheckedProgram['referrers'][number]
): Promise<ReferralWebhookCheck> => {
    const { profileId: referrerId, did } = referrer;
    const unavailable = { referrerId, configured: false, verified: false };

    try {
        const { invoke } = await initWallet(undefined, did);
        const name = `Referral: ${programName}`;
        const matches = await invoke.getIntegrations({ query: { name }, limit: 2 });
        const [integration] = matches.records;
        if (matches.hasMore || matches.records.length !== 1 || integration?.name !== name)
            return unavailable;

        const status = await invoke.getIntegrationWebhook(integration.id);
        const configured = Boolean(
            status.webhookUrl && status.contractEventsEnabledAt && status.hasSecret
        );

        return {
            referrerId,
            integrationId: integration.id,
            configured,
            verified: configured && status.state === 'active' && Boolean(status.lastSuccessAt),
        };
    } catch {
        return unavailable;
    }
};

const checkReferralProgram = async (
    initWallet: InitializeWallet,
    tenant: Pick<TenantConfig, 'tenantId' | 'verifiableDataSchemas'>,
    program: ReferralProgram
): Promise<CheckedProgram> => {
    let contract: ConsentFlowContract;

    try {
        contract = buildReferralConsentContract(program, {
            [tenant.tenantId]: tenant.verifiableDataSchemas ?? {},
        });
    } catch {
        throw new ReferralSetupError('invalid-program');
    }

    const wallet = await initWallet();
    const owner = await wallet.invoke.getProfile();
    if (owner?.profileId !== program.partner || !('did' in owner) || !owner.did)
        throw new ReferralSetupError('wrong-owner');

    const administrator = await initWallet(undefined, true);
    const referrers = await Promise.all(
        program.referrers.map(async referrerId => {
            const matches = await administrator.invoke.getManagedServiceProfiles({
                id: referrerId,
                limit: 2,
            });
            const [referrer] = matches.records;
            if (
                matches.hasMore ||
                matches.records.length !== 1 ||
                referrer?.profileId !== referrerId ||
                referrer.type !== 'organization' ||
                !referrer.did
            )
                throw new ReferralSetupError('unmanaged-referrer');

            return { profileId: referrer.profileId, did: referrer.did };
        })
    );

    const plan = await prepareReferralContract(wallet.invoke, program, contract);
    const signing = async (): Promise<boolean> => {
        try {
            if (program.outcomes.issuer === owner.profileId)
                return (await wallet.invoke.getRegisteredSigningAuthorities()).length > 0;

            const available = await administrator.invoke.getAvailableProfiles({
                query: { profileId: program.outcomes.issuer },
                limit: 2,
            });
            const issuer = available.records.find(
                (record: { profile: LCNProfile }) =>
                    record.profile.profileId === program.outcomes.issuer
            )?.profile;
            if (!issuer?.did) return false;

            const issuerWallet = await initWallet(undefined, issuer.did);
            return (await issuerWallet.invoke.getRegisteredSigningAuthorities()).length > 0;
        } catch {
            return false;
        }
    };

    const [hasSigner, webhooks] = await Promise.all([
        signing(),
        Promise.all(
            referrers.map(referrer => checkIntegrationWebhook(initWallet, program.name, referrer))
        ),
    ]);
    const optedInRecipients = plan.current?.readableDeliveryRecipients ?? [];

    return {
        ownerDid: owner.did,
        plan,
        referrers,
        readiness: {
            contract: Boolean(plan.uri),
            signing: hasSigner,
            readableDelivery: referrers.every(referrer =>
                optedInRecipients.some(
                    disclosure =>
                        disclosure.profileId === referrer.profileId &&
                        disclosure.enabled &&
                        disclosure.disclosureVersion === '2'
                )
            ),
            webhook: webhooks.every(webhook => webhook.verified),
            webhooks,
        },
    };
};

/** Preflight and apply for contracts owned by the active profile, using existing managed recipients. */
export const useReferralProgramSetup = (program: ReferralProgram | undefined) => {
    const { initWallet } = useWallet();
    const tenant = useTenantConfig();
    const network = networkStore.use.networkUrl();
    const userId = currentUserStore.use.currentUser()?.uid;
    const activeDid = switchedProfileStore.use.switchedDid();
    const testers = useContractRequestsEnabled();
    const key = JSON.stringify([network, userId, activeDid, tenant.tenantId, program]);
    const latest = useRef({ key, testers });
    latest.current = { key, testers };
    const locked = useRef(false);
    const [saved, setSaved] = useState<SetupState>();

    const state = saved?.key === key ? saved : undefined;
    const checked = state?.checked;
    const status = state?.status ?? 'idle';
    const busy = status === 'checking' || status === 'applying' || status === 'sending-test';
    const isStaging = network.replace(/\/$/, '') === LEARNCARD_NETWORK_STAGING_URL;
    const deliverReadably = program?.delivery?.readable;
    const deliverWebhook = program?.delivery?.webhook || program?.delivery?.webhookEnv;
    const canSendTestReferral = Boolean(
        isStaging &&
        testers &&
        checked?.plan.kind === 'unchanged' &&
        checked.plan.uri &&
        checked.readiness.signing &&
        (!deliverReadably || checked.readiness.readableDelivery) &&
        (!deliverWebhook || checked.readiness.webhook)
    );

    const run = async <T>(
        nextStatus: SetupStatus,
        errorCode: SetupError,
        action: (activeProgram: ReferralProgram) => Promise<{ value: T; next: Partial<SetupState> }>
    ): Promise<T | undefined> => {
        if (!program || locked.current || latest.current.key !== key) return;
        locked.current = true;
        setSaved({ ...state, key, status: nextStatus, error: undefined });

        try {
            const { value, next } = await action(program);
            if (latest.current.key !== key) return;
            setSaved({ ...state, key, status: 'ready', error: undefined, ...next });
            return value;
        } catch (error) {
            if (latest.current.key === key)
                setSaved({
                    ...state,
                    ...(nextStatus !== 'sending-test' && { checked: undefined }),
                    status: 'ready',
                    key,
                    error: getErrorCode(error, errorCode),
                });
        } finally {
            locked.current = false;
        }
    };

    const preflight = () =>
        run('checking', 'preflight-failed', async activeProgram => {
            const next = await checkReferralProgram(initWallet, tenant, activeProgram);
            return { value: next.plan, next: { checked: next } };
        });

    const apply = (allowReconsent = false) =>
        run('applying', 'apply-failed', async activeProgram => {
            if (
                !checked ||
                checked.plan.kind === 'frozen' ||
                (checked.plan.requiresConsent && !allowReconsent)
            )
                throw new ReferralSetupError('apply-failed');
            if (checked.plan.kind === 'unchanged')
                return { value: checked.plan.uri, next: { status: 'applied' } };

            const wallet = await initWallet();
            const owner = await wallet.invoke.getProfile();
            if (
                owner?.profileId !== activeProgram.partner ||
                !('did' in owner) ||
                owner.did !== checked.ownerDid
            )
                throw new ReferralSetupError('wrong-owner');
            if (latest.current.key !== key) throw new ReferralSetupError('apply-failed');

            const uri = await checked.plan.publish(wallet.invoke, allowReconsent);
            // Preserve the confirmed URI even when the later readiness refresh fails.
            const next = await checkReferralProgram(initWallet, tenant, activeProgram).catch(
                (): CheckedProgram => ({
                    ...checked,
                    plan: {
                        ...checked.plan,
                        uri,
                        kind: 'unchanged',
                        changesAudience: false,
                        changesTerms: false,
                        requiresConsent: false,
                        publish: async () => uri,
                    },
                    readiness: { ...checked.readiness, contract: true },
                })
            );

            return { value: uri, next: { checked: next, status: 'applied' } };
        });

    const sendTestReferral = () =>
        run('sending-test', 'test-referral-failed', async () => {
            const contractUri = checked?.plan.uri;
            const referrer = checked?.referrers[0];
            if (!canSendTestReferral || !contractUri || !referrer)
                throw new ReferralSetupError('test-referral-failed');

            const learnerWallet = await initWallet(undefined, true);
            const learner = await learnerWallet.invoke.getProfile();
            if (!learner || learner.profileId === referrer.profileId)
                throw new ReferralSetupError('test-referral-failed');

            const sender = await initWallet(undefined, referrer.did);
            if (latest.current.key !== key || !latest.current.testers)
                throw new ReferralSetupError('test-referral-failed');
            const testRequest = await sender.invoke.sendContractRequest({
                contractUri,
                targetProfileId: learner.profileId,
            });

            return { value: testRequest, next: { testRequest } };
        });

    const sendWebhookTest = (referrerId: string) =>
        run<IntegrationTestEventResult>('sending-test', 'webhook-test-failed', async () => {
            const referrer = checked?.referrers.find(profile => profile.profileId === referrerId);
            const webhook = checked?.readiness.webhooks.find(
                item => item.referrerId === referrerId
            );
            if (!checked || !referrer || !webhook?.integrationId || !webhook.configured)
                throw new ReferralSetupError('webhook-test-failed');

            const recipient = await initWallet(undefined, referrer.did);
            if (latest.current.key !== key) throw new ReferralSetupError('webhook-test-failed');
            const result = await recipient.invoke.sendIntegrationTestEvent(webhook.integrationId);
            const webhooks = checked.readiness.webhooks.map(item =>
                item.referrerId === referrerId ? { ...item, verified: result.delivered } : item
            );
            const readiness = {
                ...checked.readiness,
                webhooks,
                webhook: webhooks.every(item => item.verified),
            };

            return {
                value: result,
                next: {
                    checked: { ...checked, readiness },
                    error: result.delivered ? undefined : 'webhook-test-failed',
                },
            };
        });

    return {
        status,
        busy,
        error: state?.error,
        preview: checked?.plan,
        readiness: checked ? { ...checked.readiness, testers } : undefined,
        testRequest: state?.testRequest,
        canSendTestReferral,
        preflight,
        apply,
        sendTestReferral,
        sendWebhookTest,
    };
};
