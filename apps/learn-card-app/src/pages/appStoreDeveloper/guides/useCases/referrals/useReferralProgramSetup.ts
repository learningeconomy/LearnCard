import { useEffect, useRef, useState } from 'react';
import {
    buildReferralConsentContract,
    getReferralReadableDeliveryRequestId,
    inspectReferralProgramLocks,
    OrgProfileIdValidator,
    prepareReferralContract,
    ReferralPromotionTargetValidator,
    type ConsentFlowContract,
    type DirectReferralProgram,
    type LCNProfile,
    type ReferralContractPlan,
    type ReferralProgramLocks,
    type IntegrationTestEventResult,
    type ReferralPromotionEvidence,
} from '@learncard/types';
import { useWallet } from 'learn-card-base';
import { useTenantConfig } from 'learn-card-base/config/TenantConfigProvider';
import { LEARNCARD_NETWORK_STAGING_URL } from 'learn-card-base/constants/Networks';
import { currentUserStore } from 'learn-card-base/stores/currentUserStore';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { switchedProfileStore } from 'learn-card-base/stores/walletStore';

import { useContractRequestsEnabled } from '../../../../../hooks/useContractRequestsEnabled';
import { matchesReferralEnvironment } from './referralEnvironment';
import { REFERRAL_SIGNING_AUTHORITY, type ReferralProfileDraft } from './referralProgramDraft';

type InitializeWallet = ReturnType<typeof useWallet>['initWallet'];
type Wallet = Awaited<ReturnType<InitializeWallet>>;
type TenantConfig = ReturnType<typeof useTenantConfig>;

type SetupError =
    | 'invalid-program'
    | 'wrong-owner'
    | 'environment-mismatch'
    | 'readable-delivery-mismatch'
    | 'promotion-unverified'
    | 'unmanaged-referrer'
    | 'preflight-failed'
    | 'apply-failed'
    | 'readable-delivery-failed'
    | 'signing-setup-failed'
    | 'webhook-test-failed';

type SetupStatus =
    | 'idle'
    | 'checking'
    | 'ready'
    | 'applying'
    | 'applied'
    | 'enabling-readable'
    | 'enabling-signing'
    | 'sending-test'
    | 'preparing-promotion';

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
    readableDeliveryMismatch?: boolean;
    readableDeliveryBlock?: 'first-consent' | 'replacement-required';
    webhook: boolean;
    webhooks: ReferralWebhookCheck[];
}

interface CheckedProgram {
    ownerDid: string;
    plan: ReferralContractPlan;
    readiness: SetupReadiness;
    signingSetupAvailable: boolean;
    productionVerified?: boolean;
    referrers: Array<{ profileId: string; displayName: string; did: string }>;
}

interface SetupState {
    key: string;
    status: SetupStatus;
    checked?: CheckedProgram;
    publishedUri?: string;
    error?: SetupError;
}

interface LockTarget {
    partner: string;
    programName: string;
}

type LockLookup = { key: string } & (
    { status: 'checking' | 'error' } | { status: 'ready'; locks: ReferralProgramLocks }
);

class ReferralSetupError extends Error {
    constructor(readonly code: SetupError) {
        super(code);
    }
}

const getErrorCode = (error: unknown, fallback: SetupError): SetupError =>
    error instanceof ReferralSetupError ? error.code : fallback;

const isOrganization = (profile: Awaited<ReturnType<Wallet['invoke']['getProfile']>>): boolean =>
    Boolean(
        profile &&
        'did' in profile &&
        (profile.type === 'organization' || (!profile.type && profile.isServiceProfile))
    );

const getIssuerWallet = async (
    initWallet: InitializeWallet,
    owner: Wallet,
    administrator: Wallet,
    program: DirectReferralProgram
): Promise<Wallet | undefined> => {
    const { issuer } = program.outcomes;
    if (issuer === program.partner) return owner;

    const available = await administrator.invoke.getAvailableProfiles({
        query: { profileId: issuer },
        limit: 2,
    });
    let found = available.records.find(
        (record: { profile: LCNProfile }) => record.profile.profileId === issuer
    )?.profile;
    if (!found) {
        const direct = await administrator.invoke.getManagedServiceProfiles({
            id: issuer,
            limit: 2,
        });
        if (
            !direct.hasMore &&
            direct.records.length === 1 &&
            direct.records[0]?.profileId === issuer
        )
            found = direct.records[0];
    }
    if (!found?.did) return;

    const wallet = await initWallet(undefined, found.did);
    if ((await wallet.invoke.getProfile())?.profileId === issuer) return wallet;
};

const ensureIssuerSigning = async (
    { invoke }: Wallet,
    assertCurrent: () => void
): Promise<void> => {
    if ((await invoke.getRegisteredSigningAuthorities()).length > 0) return;
    const hosted = await invoke.getSigningAuthorities();
    if (!hosted) throw new ReferralSetupError('signing-setup-failed');

    const eligible = hosted.filter(
        authority => authority.endpoint && authority.did && /^[a-z0-9-]{1,15}$/.test(authority.name)
    );
    let authority = eligible.find(item => item.name === REFERRAL_SIGNING_AUTHORITY) ?? eligible[0];
    if (!authority) {
        assertCurrent();
        const created = await invoke
            .createSigningAuthority(REFERRAL_SIGNING_AUTHORITY)
            .catch(async () => {
                const refreshed = await invoke.getSigningAuthorities();
                return (
                    refreshed && refreshed.find(item => item.name === REFERRAL_SIGNING_AUTHORITY)
                );
            });
        if (!created || !created.endpoint || !created.did)
            throw new ReferralSetupError('signing-setup-failed');
        authority = created;
    }

    // Registration assigns the first primary on the server; leave an existing one alone.
    if ((await invoke.getRegisteredSigningAuthorities()).length > 0) return;
    assertCurrent();
    await invoke.registerSigningAuthority(authority.endpoint, authority.name, authority.did);
};

const checkIntegrationWebhook = async (
    initWallet: InitializeWallet,
    programName: string,
    referrer: CheckedProgram['referrers'][number],
    expectedUrl?: string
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
            status.webhookUrl &&
            (!expectedUrl || expectedUrl === status.webhookUrl) &&
            status.contractEventsEnabledAt &&
            status.hasSecret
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
    program: DirectReferralProgram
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
    if (
        owner?.profileId !== program.partner ||
        !('did' in owner) ||
        !owner.did ||
        !isOrganization(owner)
    )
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

            return {
                profileId: referrer.profileId,
                displayName: referrer.displayName,
                did: referrer.did,
            };
        })
    );

    const plan = await prepareReferralContract(wallet.invoke, program, contract);
    const checkSigning = async (): Promise<{
        signing: boolean;
        signingSetupAvailable: boolean;
    }> => {
        try {
            const issuerWallet = await getIssuerWallet(initWallet, wallet, administrator, program);
            if (issuerWallet) {
                const signing =
                    (await issuerWallet.invoke.getRegisteredSigningAuthorities()).length > 0;
                return { signing, signingSetupAvailable: !signing };
            }
        } catch {
            // A failed status read never authorizes creating a replacement.
        }
        return { signing: false, signingSetupAvailable: false };
    };

    const [{ signing, signingSetupAvailable }, webhooks] = await Promise.all([
        checkSigning(),
        Promise.all(
            referrers.map(referrer =>
                checkIntegrationWebhook(
                    initWallet,
                    program.name,
                    referrer,
                    program.delivery?.webhook
                )
            )
        ),
    ]);
    const optedInRecipients = plan.current?.readableDeliveryRecipients ?? [];
    const readableDeliveryMismatch = optedInRecipients.some(
        recipient =>
            recipient.enabled &&
            program.referrers.includes(recipient.profileId) &&
            (!program.delivery?.readable || recipient.disclosureVersion !== '2')
    );
    const readableDelivery = referrers.every(referrer =>
        optedInRecipients.some(
            disclosure =>
                disclosure.profileId === referrer.profileId &&
                disclosure.enabled &&
                disclosure.disclosureVersion === '2'
        )
    );
    const needsReplacement = optedInRecipients.some(
        disclosure =>
            program.referrers.includes(disclosure.profileId) &&
            (!disclosure.enabled || disclosure.disclosureVersion !== '2')
    );
    const readableDeliveryBlock = needsReplacement
        ? ('replacement-required' as const)
        : plan.recipientsFrozen && !readableDelivery
          ? ('first-consent' as const)
          : undefined;

    return {
        ownerDid: owner.did,
        plan,
        referrers,
        signingSetupAvailable,
        readiness: {
            contract: plan.kind === 'unchanged' && Boolean(plan.uri),
            signing,
            readableDelivery,
            ...(readableDeliveryMismatch && { readableDeliveryMismatch }),
            ...(readableDeliveryBlock && { readableDeliveryBlock }),
            webhook: webhooks.every(webhook => webhook.verified),
            webhooks,
        },
    };
};

/** Preflight and apply for contracts owned by the active profile, using existing managed recipients. */
export const useReferralProgramSetup = (
    program: DirectReferralProgram | undefined,
    lockTarget?: LockTarget,
    promotionReceipt?: string
) => {
    const { initWallet } = useWallet();
    const tenant = useTenantConfig();
    const network = networkStore.use.networkUrl();
    const environmentMatches = matchesReferralEnvironment(tenant.stage, network);
    const userId = currentUserStore.use.currentUser()?.uid;
    const activeDid = switchedProfileStore.use.switchedDid();
    // The client knows only its evaluated rollout flag, not the cohort's targeting rules.
    const testers = useContractRequestsEnabled();
    const key = JSON.stringify([
        network,
        userId,
        activeDid,
        tenant.tenantId,
        program,
        promotionReceipt,
    ]);
    const latest = useRef(key);
    latest.current = key;
    const locked = useRef(false);
    const [saved, setSaved] = useState<SetupState>();
    const initialize = useRef(initWallet);
    initialize.current = initWallet;
    const identityKey = JSON.stringify([tenant.stage, network, userId, activeDid]);
    const identity = useRef(identityKey);
    identity.current = identityKey;
    const isCurrentEnvironment = () =>
        identity.current === identityKey &&
        networkStore.get.networkUrl() === network &&
        matchesReferralEnvironment(tenant.stage, network);
    const [ownerStatus, setOwnerStatus] = useState<{ key: string; organization: boolean }>();
    const [creatingReferrer, setCreatingReferrer] = useState(false);
    const provisioning = useRef(false);
    useEffect(() => {
        if (!userId || !environmentMatches) return;
        let active = true;
        void initialize
            .current()
            .then(wallet => wallet.invoke.getProfile())
            .then(
                profile => {
                    if (active)
                        setOwnerStatus({ key: identityKey, organization: isOrganization(profile) });
                },
                () => {
                    if (active) setOwnerStatus({ key: identityKey, organization: false });
                }
            );
        return () => {
            active = false;
        };
    }, [userId, environmentMatches, identityKey]);
    const isOrganizationOwner =
        ownerStatus?.key === identityKey ? ownerStatus.organization : undefined;
    const createReferrer = async (
        profileId: string,
        displayName: string
    ): Promise<ReferralProfileDraft | undefined> => {
        profileId = profileId.trim();
        displayName = displayName.trim();
        if (
            provisioning.current ||
            !userId ||
            !isOrganizationOwner ||
            tenant.stage === 'production' ||
            !isCurrentEnvironment() ||
            !OrgProfileIdValidator.safeParse(profileId).success ||
            !displayName ||
            displayName.length > 100
        )
            return;
        provisioning.current = true;
        setCreatingReferrer(true);
        try {
            const administrator = await initWallet(undefined, true);
            const owner = await administrator.invoke.getProfile();
            if (!owner || !('did' in owner) || owner.isServiceProfile || !isCurrentEnvironment())
                return;
            const findExisting = () =>
                administrator.invoke.getManagedServiceProfiles({ id: profileId, limit: 2 });
            const managedOrganization = ({
                records,
                hasMore,
            }: Awaited<ReturnType<typeof findExisting>>) =>
                !hasMore &&
                records.length === 1 &&
                records[0]?.profileId === profileId &&
                records[0].type === 'organization'
                    ? records[0]
                    : undefined;
            let referrer = managedOrganization(await findExisting());
            if (!referrer) {
                if (!isCurrentEnvironment()) return;
                // Check again after an uncertain create response rather than creating a second profile.
                await administrator.invoke
                    .createManagedServiceProfile({
                        profileId,
                        displayName,
                        type: 'organization',
                        bio: '',
                        shortBio: '',
                    })
                    .catch(() => undefined);
                referrer = managedOrganization(await findExisting());
            }
            return isCurrentEnvironment() && referrer
                ? { profileId, displayName: referrer.displayName }
                : undefined;
        } catch {
            return undefined;
        } finally {
            provisioning.current = false;
            setCreatingReferrer(false);
        }
    };
    const lockPartner = lockTarget?.partner.trim();
    const lockProgramName = lockTarget?.programName.trim();
    const lockKey = JSON.stringify([network, userId, activeDid, lockPartner, lockProgramName]);
    const [lockLookup, setLockLookup] = useState<LockLookup>();

    useEffect(() => {
        if (
            !environmentMatches ||
            !userId ||
            !lockPartner ||
            !lockProgramName ||
            lockProgramName.length > 100
        )
            return;
        let active = true;
        setLockLookup({ key: lockKey, status: 'checking' });

        const inspect = async (): Promise<void> => {
            try {
                const { invoke } = await initialize.current();
                const owner = await invoke.getProfile();
                if (owner?.profileId !== lockPartner) throw new ReferralSetupError('wrong-owner');
                const locks = await inspectReferralProgramLocks(
                    invoke,
                    lockPartner,
                    lockProgramName
                );
                if (active) setLockLookup({ key: lockKey, status: 'ready', locks });
            } catch {
                if (active) setLockLookup({ key: lockKey, status: 'error' });
            }
        };

        void inspect();
        return () => {
            active = false;
        };
    }, [environmentMatches, lockKey, lockPartner, lockProgramName, userId]);

    const state = saved?.key === key ? saved : undefined;
    const checked = state?.checked;
    const status = state?.status ?? 'idle';
    const busy =
        status === 'checking' ||
        status === 'applying' ||
        status === 'enabling-readable' ||
        status === 'enabling-signing' ||
        status === 'sending-test' ||
        status === 'preparing-promotion';
    const isStaging = network.replace(/\/$/, '') === LEARNCARD_NETWORK_STAGING_URL;
    const deliverReadably = program?.delivery?.readable;
    const deliverWebhook = program?.delivery?.webhook || program?.delivery?.webhookEnv;
    const canEnableReadableDelivery = Boolean(
        deliverReadably &&
        checked?.plan.kind === 'unchanged' &&
        !checked.readiness.readableDelivery &&
        !checked.readiness.readableDeliveryBlock
    );
    const canEnableSigning = Boolean(
        checked?.signingSetupAvailable && checked.plan.kind !== 'frozen'
    );
    const canSendTestReferral = Boolean(
        environmentMatches &&
        isStaging &&
        testers &&
        checked?.plan.kind === 'unchanged' &&
        checked.plan.uri &&
        checked.readiness.signing &&
        !checked.readiness.readableDeliveryMismatch &&
        (!deliverReadably || checked.readiness.readableDelivery) &&
        deliverWebhook &&
        checked.readiness.webhook
    );

    const run = async <T>(
        nextStatus: SetupStatus,
        errorCode: SetupError,
        action: (
            activeProgram: DirectReferralProgram
        ) => Promise<{ value: T; next: Partial<SetupState> }>
    ): Promise<T | undefined> => {
        if (!program || locked.current || latest.current !== key || !isCurrentEnvironment()) return;
        locked.current = true;
        setSaved({ ...state, key, status: nextStatus, error: undefined });

        try {
            const { value, next } = await action(program);
            if (latest.current !== key) return;
            setSaved({ ...state, key, status: 'ready', error: undefined, ...next });
            return value;
        } catch (error) {
            if (latest.current === key)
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

    const promotionTarget = (activeProgram: DirectReferralProgram) =>
        ReferralPromotionTargetValidator.parse({
            tenantId: tenant.tenantId,
            program: activeProgram,
            contract: buildReferralConsentContract(activeProgram, {
                [tenant.tenantId]: tenant.verifiableDataSchemas ?? {},
            }),
        });

    const verifyPromotion = async (wallet: Wallet, activeProgram: DirectReferralProgram) => {
        if (!promotionReceipt) return false;
        try {
            return await wallet.invoke.verifyReferralPromotionReceipt({
                target: promotionTarget(activeProgram),
                receipt: promotionReceipt,
            });
        } catch {
            return false;
        }
    };

    const preflight = () =>
        run('checking', 'preflight-failed', async activeProgram => {
            const next = await checkReferralProgram(initWallet, tenant, activeProgram);
            if (tenant.stage === 'production' && promotionReceipt && isCurrentEnvironment())
                next.productionVerified = await verifyPromotion(await initWallet(), activeProgram);
            return {
                value: next.plan,
                next: {
                    checked: next,
                    ...(next.productionVerified === false && {
                        error: 'promotion-unverified' as const,
                    }),
                    ...(next.readiness.readableDeliveryMismatch && {
                        error: 'readable-delivery-mismatch' as const,
                    }),
                },
            };
        });

    const issuePromotionReceipt = (evidence: ReferralPromotionEvidence) =>
        run('preparing-promotion', 'promotion-unverified', async activeProgram => {
            if (tenant.stage !== 'staging' || !isCurrentEnvironment())
                throw new ReferralSetupError('environment-mismatch');
            const wallet = await initWallet();
            if (latest.current !== key || !isCurrentEnvironment())
                throw new ReferralSetupError('environment-mismatch');
            const value = await wallet.invoke.issueReferralPromotionReceipt({
                target: promotionTarget(activeProgram),
                evidence,
            });
            return { value, next: {} };
        });

    const refreshWebhooks = async () => {
        if (!program || !checked || latest.current !== key || !isCurrentEnvironment()) return;
        const webhooks = await Promise.all(
            checked.referrers.map(referrer =>
                checkIntegrationWebhook(
                    initWallet,
                    program.name,
                    referrer,
                    program.delivery?.webhook
                )
            )
        );
        if (latest.current !== key || !isCurrentEnvironment()) return;
        setSaved(previous => {
            if (previous?.key !== key || previous.checked !== checked) return previous;
            return {
                ...previous,
                checked: {
                    ...checked,
                    readiness: {
                        ...checked.readiness,
                        webhooks,
                        webhook: webhooks.every(item => item.verified),
                    },
                },
            };
        });
    };

    const apply = (allowReconsent = false) =>
        run('applying', 'apply-failed', async activeProgram => {
            if (
                !checked ||
                checked.plan.kind === 'frozen' ||
                checked.readiness.readableDeliveryMismatch ||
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
            if (latest.current !== key || !isCurrentEnvironment())
                throw new ReferralSetupError('apply-failed');
            if (
                tenant.stage === 'production' &&
                (!checked.productionVerified || !(await verifyPromotion(wallet, activeProgram)))
            )
                throw new ReferralSetupError('promotion-unverified');
            if (latest.current !== key || !isCurrentEnvironment())
                throw new ReferralSetupError('apply-failed');

            const uri = await checked.plan.publish(wallet.invoke, allowReconsent);
            const next = await checkReferralProgram(initWallet, tenant, activeProgram).catch(
                () => undefined
            );
            // Keep the acknowledged URI, but only show readiness from a successful reread.
            return {
                value: uri,
                next: {
                    checked: next,
                    publishedUri: uri,
                    status: 'applied',
                    ...(next === undefined && { error: 'preflight-failed' as const }),
                },
            };
        });

    const enableReadableDelivery = (acceptedDelegation: boolean) =>
        run('enabling-readable', 'readable-delivery-failed', async activeProgram => {
            if (!acceptedDelegation || !canEnableReadableDelivery || !checked?.plan.uri)
                throw new ReferralSetupError('readable-delivery-failed');

            const current = await checkReferralProgram(initWallet, tenant, activeProgram);
            if (
                current.plan.kind !== 'unchanged' ||
                current.plan.uri !== checked.plan.uri ||
                current.ownerDid !== checked.ownerDid ||
                current.readiness.readableDeliveryBlock
            ) {
                return {
                    value: false,
                    next: { checked: current, error: 'readable-delivery-failed' as const },
                };
            }
            if (current.readiness.readableDelivery)
                return { value: true, next: { checked: current } };

            const administrator = await initWallet(undefined, true);
            const alreadyProvisioned = new Set(
                current.plan.current?.readableDeliveryRecipients?.map(
                    recipient => recipient.profileId
                )
            );
            try {
                for (const referrer of current.referrers) {
                    if (alreadyProvisioned.has(referrer.profileId)) continue;
                    const requestId = await getReferralReadableDeliveryRequestId(
                        network,
                        referrer.profileId
                    );
                    if (latest.current !== key || !isCurrentEnvironment())
                        throw new ReferralSetupError('readable-delivery-failed');
                    const result = await administrator.invoke.createReadableDeliveryRecipient({
                        profileId: referrer.profileId,
                        displayName: referrer.displayName,
                        requestId,
                        disclosureVersion: '2',
                        acceptDelegatedAuthority: true,
                    });
                    if (
                        result.profileId !== referrer.profileId ||
                        !result.enabled ||
                        result.disclosureVersion !== '2'
                    )
                        throw new ReferralSetupError('readable-delivery-failed');
                }
            } catch {
                // Some recipients may have been provisioned. The fresh check below determines
                // readiness, and a subsequent attempt will reuse the same request IDs.
            }

            const refreshed = await checkReferralProgram(initWallet, tenant, activeProgram);
            return {
                value: refreshed.readiness.readableDelivery,
                next: {
                    checked: refreshed,
                    ...(refreshed.readiness.readableDelivery
                        ? {}
                        : { error: 'readable-delivery-failed' as const }),
                },
            };
        });

    const enableSigning = () =>
        run('enabling-signing', 'signing-setup-failed', async activeProgram => {
            if (!canEnableSigning || !checked) throw new ReferralSetupError('signing-setup-failed');

            const current = await checkReferralProgram(initWallet, tenant, activeProgram);
            if (current.ownerDid !== checked.ownerDid || current.plan.kind === 'frozen')
                throw new ReferralSetupError('signing-setup-failed');
            if (current.readiness.signing) return { value: true, next: { checked: current } };
            if (!current.signingSetupAvailable)
                throw new ReferralSetupError('signing-setup-failed');

            const owner = await initWallet();
            const ownerProfile = await owner.invoke.getProfile();
            if (!ownerProfile || !('did' in ownerProfile) || ownerProfile.did !== current.ownerDid)
                throw new ReferralSetupError('wrong-owner');

            const administrator = await initWallet(undefined, true);
            const issuer = await getIssuerWallet(initWallet, owner, administrator, activeProgram);
            if (!issuer) throw new ReferralSetupError('signing-setup-failed');
            await ensureIssuerSigning(issuer, () => {
                if (latest.current !== key || !isCurrentEnvironment())
                    throw new ReferralSetupError('signing-setup-failed');
            });

            const refreshed = await checkReferralProgram(initWallet, tenant, activeProgram);
            return {
                value: refreshed.readiness.signing,
                next: {
                    checked: refreshed,
                    ...(refreshed.readiness.signing
                        ? {}
                        : { error: 'signing-setup-failed' as const }),
                },
            };
        });

    const sendWebhookTest = (referrerId: string) =>
        run<IntegrationTestEventResult>(
            'sending-test',
            'webhook-test-failed',
            async activeProgram => {
                const referrer = checked?.referrers.find(
                    profile => profile.profileId === referrerId
                );
                const webhook = checked?.readiness.webhooks.find(
                    item => item.referrerId === referrerId
                );
                if (!checked || !referrer || !webhook?.integrationId || !webhook.configured)
                    throw new ReferralSetupError('webhook-test-failed');

                const recipient = await initWallet(undefined, referrer.did);
                if (latest.current !== key || !isCurrentEnvironment())
                    throw new ReferralSetupError('webhook-test-failed');
                const result = await recipient.invoke.sendIntegrationTestEvent(
                    webhook.integrationId
                );
                const observed = await checkIntegrationWebhook(
                    initWallet,
                    activeProgram.name,
                    referrer,
                    activeProgram.delivery?.webhook
                );
                const webhooks = checked.readiness.webhooks.map(item =>
                    item.referrerId === referrerId ? observed : item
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
                        error:
                            result.delivered && observed.verified
                                ? undefined
                                : 'webhook-test-failed',
                    },
                };
            }
        );

    const lookup = lockLookup?.key === lockKey ? lockLookup : undefined;
    const current = checked?.plan.current;
    const locks = current
        ? {
              uri: current.uri,
              recipients: current.recipients?.map(recipient => recipient.profileId) ?? [],
              recipientsFrozen: checked.plan.recipientsFrozen,
              outcomeIssuerFrozen: checked.plan.outcomeIssuerFrozen,
              ...(checked.plan.currentOutcomeIssuer !== undefined && {
                  currentOutcomeIssuer: checked.plan.currentOutcomeIssuer,
              }),
          }
        : lookup?.status === 'ready'
          ? lookup.locks
          : undefined;

    return {
        status,
        busy,
        error: environmentMatches ? state?.error : 'environment-mismatch',
        environmentMatches,
        isOrganizationOwner,
        creatingReferrer,
        createReferrer:
            environmentMatches && isOrganizationOwner && tenant.stage !== 'production'
                ? createReferrer
                : undefined,
        preview: checked?.plan,
        publishedUri: state?.publishedUri,
        locks,
        lockStatus: locks ? ('ready' as const) : (lookup?.status ?? 'idle'),
        readiness: checked ? { ...checked.readiness, testers } : undefined,
        canSendTestReferral,
        canEnableReadableDelivery,
        canEnableSigning,
        productionVerified: checked?.productionVerified,
        issuePromotionReceipt,
        refreshWebhooks,
        preflight,
        apply,
        enableReadableDelivery,
        enableSigning,
        sendWebhookTest,
    };
};
