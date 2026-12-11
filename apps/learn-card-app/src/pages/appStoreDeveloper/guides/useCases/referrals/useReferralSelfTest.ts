import { useRef, useState } from 'react';
import {
    buildReferralConsentContract,
    type ConsentFlowContractDetails,
    type DirectReferralProgram,
} from '@learncard/types';
import { useWallet } from 'learn-card-base';
import { useTenantConfig } from 'learn-card-base/config/TenantConfigProvider';
import { LEARNCARD_NETWORK_STAGING_URL } from 'learn-card-base/constants/Networks';
import { currentUserStore } from 'learn-card-base/stores/currentUserStore';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { switchedProfileStore } from 'learn-card-base/stores/walletStore';

import { useContractRequestsEnabled } from '../../../../../hooks/useContractRequestsEnabled';
import {
    advanceReferralSelfTest,
    isStagingReferralContract,
    listReferralSelfTestTemplates,
    ReferralSelfTestError,
    referralSelfTestExpectsWebhooks,
    ReferralSelfTestStateValidator,
    startReferralSelfTest,
    type ReferralSelfTestContext,
    type ReferralSelfTestErrorCode,
    type ReferralSelfTestEvidence,
    type ReferralSelfTestInput,
    type ReferralSelfTestState,
} from './referralSelfTest';

type Activity = 'loading-templates' | 'starting' | 'advancing';
type Templates = Awaited<ReturnType<typeof listReferralSelfTestTemplates>>;

const isStaging = (network: string): boolean =>
    network.replace(/\/$/, '') === LEARNCARD_NETWORK_STAGING_URL;

const loadSession = (key: string | undefined): ReferralSelfTestState | undefined => {
    if (!key) return undefined;
    try {
        const raw = sessionStorage.getItem(key);
        return raw ? ReferralSelfTestStateValidator.safeParse(JSON.parse(raw)).data : undefined;
    } catch {
        return undefined;
    }
};

/** Resume one staged self-test across the profile switch used for normal learner consent. */
export const useReferralSelfTest = ({
    program,
    contractUri,
    reviewedContract,
    enabled,
}: {
    program: DirectReferralProgram | undefined;
    contractUri: string | undefined;
    reviewedContract?: ConsentFlowContractDetails | undefined;
    enabled: boolean;
}) => {
    const testers = useContractRequestsEnabled();
    const { initWallet } = useWallet();
    const userId = currentUserStore.use.currentUser()?.uid;
    const activeDid = switchedProfileStore.use.switchedDid();
    const network = networkStore.use.networkUrl();
    const tenant = useTenantConfig();
    const key =
        userId &&
        tenant.stage === 'staging' &&
        program &&
        contractUri &&
        isStaging(network) &&
        isStagingReferralContract(contractUri)
            ? `learnCard.referralSelfTest:${JSON.stringify([tenant.tenantId, userId, contractUri, program])}`
            : undefined;
    const latest = useRef({ key, testers, enabled });
    latest.current = { key, testers, enabled };
    const locked = useRef(false);
    const attempt = useRef<{ key: string; reference: string } | undefined>(undefined);
    const [saved, setSaved] = useState<{ key: string; state?: ReferralSelfTestState }>();
    const [available, setAvailable] = useState<{ key: string; templates: Templates }>();
    const [operation, setOperation] = useState<{ key: string; activity: Activity }>();
    const [failed, setFailed] = useState<{ key: string; error: ReferralSelfTestErrorCode }>();

    const state = saved?.key === key ? saved?.state : loadSession(key);
    const templates = available?.key === key ? available?.templates : undefined;
    const activity = operation?.key === key ? operation?.activity : undefined;
    const error = failed?.key === key ? failed?.error : undefined;
    const webhooksConfigured = Boolean(program && referralSelfTestExpectsWebhooks(program));
    const partnerSelected = !state || state.ownerDid === activeDid;

    const save = (sessionKey: string, next?: ReferralSelfTestState) => {
        setSaved({ key: sessionKey, ...(next && { state: next }) });
        try {
            if (next) sessionStorage.setItem(sessionKey, JSON.stringify(next));
            else sessionStorage.removeItem(sessionKey);
        } catch {
            // The current page can still continue when browser storage is disabled.
        }
    };

    const run = async <Result>(
        action: Activity,
        execute: (
            ctx: ReferralSelfTestContext,
            input: ReferralSelfTestInput,
            sessionKey: string
        ) => Promise<Result>
    ): Promise<Result | undefined> => {
        if (
            !key ||
            !program ||
            !contractUri ||
            !testers ||
            !enabled ||
            !webhooksConfigured ||
            !partnerSelected ||
            locked.current
        )
            return undefined;
        const assertCurrent = () => {
            if (
                latest.current.key !== key ||
                !latest.current.testers ||
                !latest.current.enabled ||
                currentUserStore.get.currentUser()?.uid !== userId ||
                switchedProfileStore.get.switchedDid() !== activeDid ||
                !isStaging(networkStore.get.networkUrl())
            )
                throw new ReferralSelfTestError('not-available');
        };

        locked.current = true;
        setFailed(undefined);
        setOperation({ key, activity: action });

        try {
            assertCurrent();
            const compiledContract = buildReferralConsentContract(program, {
                [tenant.tenantId]: tenant.verifiableDataSchemas ?? {},
            });
            return await execute(
                {
                    initWallet,
                    assertCurrent,
                    getWebhookDelivery: (recipient, id, eventId) =>
                        recipient.invoke.getIntegrationEventDelivery(id, eventId),
                },
                { program, contractUri, reviewedContract, compiledContract },
                key
            );
        } catch (error) {
            if (latest.current.key === key)
                setFailed({
                    key,
                    error: error instanceof ReferralSelfTestError ? error.code : 'test-failed',
                });
        } finally {
            locked.current = false;
            setOperation(undefined);
        }
    };

    const loadTemplates = () =>
        run('loading-templates', async (ctx, input, sessionKey) => {
            const templates = await listReferralSelfTestTemplates(ctx, input);
            ctx.assertCurrent();
            setAvailable({ key: sessionKey, templates });
            return templates;
        });

    const start = (templateUri: string) =>
        run('starting', async (ctx, input, sessionKey) => {
            if (state) return state;
            const attemptKey = `${sessionKey}:attempt`;
            let reference =
                attempt.current?.key === attemptKey ? attempt.current.reference : undefined;
            try {
                reference ??= sessionStorage.getItem(attemptKey) ?? undefined;
            } catch {
                // Keep using the in-memory attempt when storage is unavailable.
            }
            reference ??= `referral-self-test-${crypto.randomUUID()}`;
            attempt.current = { key: attemptKey, reference };
            try {
                sessionStorage.setItem(attemptKey, reference);
            } catch {
                // Reusing the reference on this page still makes a retry safe.
            }
            const next = await startReferralSelfTest(ctx, input, templateUri, reference);
            save(sessionKey, next);
            return next;
        });

    const advance = () =>
        run('advancing', async (ctx, input, sessionKey) => {
            if (!state) return undefined;
            const next = await advanceReferralSelfTest(ctx, input, state, pending =>
                save(sessionKey, pending)
            );
            save(sessionKey, next);
            return next;
        });

    const reset = () => {
        if (!key || locked.current) return;
        save(key);
        attempt.current = undefined;
        try {
            sessionStorage.removeItem(`${key}:attempt`);
        } catch {
            // Current-page state was cleared above.
        }
        setFailed(undefined);
    };

    const matchesReviewedVersion =
        !reviewedContract ||
        !state ||
        (reviewedContract.uri === contractUri &&
            reviewedContract.version === state.versions.contractVersion &&
            (reviewedContract.audienceVersion ?? 0) === state.versions.audienceVersion);
    const evidence: ReferralSelfTestEvidence | undefined =
        webhooksConfigured &&
        partnerSelected &&
        testers &&
        enabled &&
        matchesReviewedVersion &&
        state?.phase === 'complete' &&
        contractUri &&
        state.termsUri &&
        state.outcomeUri &&
        state.deliveries &&
        state.deliveries.length === program?.referrers.length
            ? {
                  contractUri,
                  ...state.versions,
                  requestId: state.requestId,
                  termsUri: state.termsUri,
                  outcomeUri: state.outcomeUri,
                  deliveries: state.deliveries,
              }
            : undefined;
    return {
        state,
        templates,
        activity,
        busy: Boolean(activity),
        error,
        canStart: Boolean(
            key && testers && enabled && !state && webhooksConfigured && reviewedContract
        ),
        canAdvance: Boolean(key && testers && enabled && state && partnerSelected),
        webhooksConfigured,
        partnerSelected,
        testers,
        evidence,
        webhooksVerified: Boolean(evidence),
        loadTemplates,
        start,
        advance,
        reset,
    };
};
