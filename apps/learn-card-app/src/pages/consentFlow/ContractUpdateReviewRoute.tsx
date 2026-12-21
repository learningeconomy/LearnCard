import { useContractProfileFieldLabel } from '../../hooks/useContractProfileFieldLabel';
import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigationType, useNavigate } from 'react-router';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';
import { useQuery } from '@tanstack/react-query';
import { buildContractUpdatePreview, hasOpenNewOptionsWindow } from '@learncard/helpers';
import {
    isConsentConflict,
    useConsentedContracts,
    useCurrentUser,
    useGetCurrentLCNUser,
    useUpdateTerms,
    useWallet,
} from 'learn-card-base';
import { useGuardianGate } from '../../hooks/useGuardianGate';
import { useLocale } from '../../i18n';
import {
    applyContractUpdateScopeChoices,
    getDefaultEnabledOptionalUpdateScopeKeys,
    getEnabledOptionalUpdateScopeKeys,
    getUnchangedAccessScopes,
    isContractUpdateScopeEnabled,
} from './contractUpdateReview.helpers';
import { walletStore } from 'learn-card-base/stores/walletStore';
import { mDynamic } from '../../i18n/mDynamic';
import ContractUpdateReview from './ContractUpdateReview';
import { getConsentFlowDidAuthRedirect } from './issueConsentFlowDidAuth';

const ContractUpdateReviewRoute: React.FC = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const navigationType = useNavigationType();
    const params = new URLSearchParams(location.search);
    const uri = params.get('uri') ?? '';
    // Set when a partner app sent the person here (see ExternalConsentFlowDoor).
    const returnTo = params.get('returnTo');
    const challenge = params.get('challenge');
    const domain = params.get('domain');
    const getProfileFieldLabel = useContractProfileFieldLabel();
    const locale = useLocale();
    const readerDid = walletStore.use.wallet()?.id.did();
    const walletReady = Boolean(readerDid);
    const waitingForWallet = Boolean(uri) && !walletReady;
    const { data: records, isLoading, refetch } = useConsentedContracts();
    const freshnessKey = `${uri}:${readerDid ?? ''}`;
    const [freshRecordKey, setFreshRecordKey] = useState('');
    const [freshRecordError, setFreshRecordError] = useState(false);
    useEffect(() => {
        setFreshRecordKey('');
        setFreshRecordError(false);
        if (!uri || !readerDid) return;
        let cancelled = false;
        void refetch().then(
            result => {
                if (cancelled) return;
                if (result.status === 'success') setFreshRecordKey(freshnessKey);
                else setFreshRecordError(true);
            },
            () => {
                if (!cancelled) setFreshRecordError(true);
            }
        );
        return () => {
            cancelled = true;
        };
    }, [uri, readerDid, refetch, freshnessKey]);
    const currentUser = useCurrentUser();
    const { currentLCNUser, currentLCNUserLoading } = useGetCurrentLCNUser();
    const { initWallet } = useWallet();
    const record = records?.find(item => item.contract?.uri === uri);
    const contract = record?.contract;
    const latestUpdate = record?.cumulativeUpdate ?? contract?.latestUpdate;
    const { mutateAsync: updateTerms } = useUpdateTerms(
        record?.uri ?? '',
        contract?.owner.did ?? '',
        uri
    );
    const statusQuery = useQuery({
        queryKey: ['consent-flow-update-status', uri, currentLCNUser?.profileId],
        queryFn: async () => {
            const wallet = await initWallet();
            return wallet.invoke.getConsentStatus(uri, currentLCNUser!.profileId);
        },
        enabled: Boolean(walletReady && uri && currentLCNUser?.profileId),
    });
    const { guardedAction, isChildProfile } = useGuardianGate();

    const preview = useMemo(() => {
        if (!latestUpdate?.preview) return undefined;
        return buildContractUpdatePreview({
            name: contract?.name ?? '',
            kind: latestUpdate.kind,
            diff: latestUpdate.diff,
            ...(statusQuery.data?.status === 'suspended' ? { status: 'suspended' as const } : {}),
            translate: mDynamic,
            getCredentialLabel: getProfileFieldLabel,
        });
    }, [contract?.name, latestUpdate, statusQuery.data?.status, locale, getProfileFieldLabel]);
    const unchangedRows = useMemo(() => {
        if (!contract || !latestUpdate) return [];
        const unchangedScopes = getUnchangedAccessScopes(
            contract,
            latestUpdate.diff,
            record?.terms
        );
        const localizedRows = buildContractUpdatePreview({
            name: contract.name,
            kind: 'requires_consent',
            diff: { added: unchangedScopes, removed: [], changed: [] },
            translate: mDynamic,
            getCredentialLabel: getProfileFieldLabel,
        }).rows;
        return localizedRows.map(row => ({ area: row.scope.area, label: row.label }));
    }, [contract, latestUpdate, record?.terms, locale, getProfileFieldLabel]);
    const hasExistingAccess = useMemo(() => {
        const terms = record?.terms;
        if (!contract || !terms) return false;
        return (
            getUnchangedAccessScopes(contract, { added: [], removed: [], changed: [] }, terms)
                .length > 0 ||
            Boolean(
                latestUpdate?.diff.removed.some(scope => isContractUpdateScopeEnabled(terms, scope))
            )
        );
    }, [contract, record?.terms, latestUpdate]);

    if (freshRecordError && freshRecordKey !== freshnessKey) {
        return (
            <main
                className="flex min-h-screen flex-col items-center justify-center gap-3 bg-white"
                role="alert"
            >
                <p className="text-grayscale-700">{mDynamic('consentUpdate.ui.loadError')}</p>
                <button
                    type="button"
                    onClick={() => {
                        setFreshRecordError(false);
                        void refetch().then(
                            result => {
                                if (result.status === 'success') setFreshRecordKey(freshnessKey);
                                else setFreshRecordError(true);
                            },
                            () => setFreshRecordError(true)
                        );
                    }}
                    className="rounded-full bg-grayscale-900 px-4 py-2 text-white"
                >
                    {mDynamic('consentUpdate.ui.tryAgain')}
                </button>
            </main>
        );
    }
    if (statusQuery.isError && !waitingForWallet) {
        return (
            <main
                className="flex min-h-screen flex-col items-center justify-center gap-3 bg-white"
                role="alert"
            >
                <p className="text-grayscale-700">{mDynamic('consentUpdate.ui.loadError')}</p>
                <button
                    type="button"
                    onClick={() => void statusQuery.refetch()}
                    className="rounded-full bg-grayscale-900 px-4 py-2 text-white"
                >
                    {mDynamic('consentUpdate.ui.tryAgain')}
                </button>
            </main>
        );
    }
    if (
        waitingForWallet ||
        freshRecordKey !== freshnessKey ||
        isLoading ||
        currentLCNUserLoading ||
        statusQuery.isLoading ||
        !record ||
        !contract ||
        !latestUpdate ||
        !preview
    ) {
        return (
            <main
                className="flex min-h-screen items-center justify-center bg-white"
                aria-live="polite"
            >
                {waitingForWallet ||
                freshRecordKey !== freshnessKey ||
                isLoading ||
                currentLCNUserLoading ||
                statusQuery.isLoading ? (
                    <AppSpinner name="crescent" />
                ) : (
                    <p className="text-grayscale-700">
                        {mDynamic('consentUpdate.ui.noLongerAvailable')}
                    </p>
                )}
            </main>
        );
    }

    const alreadyHandled = record.consentedVersion >= latestUpdate.toVersion;
    const hasPendingOptionalChoice =
        !alreadyHandled || hasOpenNewOptionsWindow(record.newOptionsUntil);
    const initialEnabledOptionalKeys = hasPendingOptionalChoice
        ? getDefaultEnabledOptionalUpdateScopeKeys(contract.contract, latestUpdate.preview.rows)
        : getEnabledOptionalUpdateScopeKeys(record.terms, latestUpdate.preview.rows);
    const accept = async (enabledOptionalKeys: string[]) => {
        if (latestUpdate.kind === 'relaxed') return;

        const terms = structuredClone(record.terms);

        const shareAllCategories = applyContractUpdateScopeChoices(
            terms,
            latestUpdate.preview.rows,
            enabledOptionalKeys,
            Object.keys(contract.contract.read.credentials.categories),
            currentUser
        );
        if (latestUpdate.kind === 'expanded_optional' || alreadyHandled) {
            const saveOptionalChoices = async () => {
                try {
                    await updateTerms({ terms, shareAllCategories });
                    await refetch();
                } catch (error) {
                    if (isConsentConflict(error)) await refetch();
                    throw error;
                }
            };
            if (isChildProfile) {
                await guardedAction(saveOptionalChoices);
            } else {
                await saveOptionalChoices();
            }
            return;
        }

        const saveApproval = async () => {
            try {
                const result = await updateTerms({
                    terms,
                    acceptVersion: latestUpdate.toVersion,
                    shareAllCategories,
                });
                if (!result) throw new Error('Could not save your choice. Please try again.');
                await refetch();
            } catch (error) {
                if (isConsentConflict(error)) await refetch();
                throw error;
            }
        };
        if (isChildProfile) await guardedAction(saveApproval);
        else await saveApproval();
    };

    const closeInApp = () =>
        navigationType === 'POP' ? navigate('/wallet', { replace: true }) : navigate(-1);

    /**
     * A partner app that sent the person here gets them back once their consent is live again,
     * the same way ExternalConsentFlowDoor sends back someone who has already consented.
     * Declined, closed without approving, or still suspended: stay in LearnCard as before.
     */
    const close = async () => {
        if (returnTo && /^https?:\/\//.test(returnTo)) {
            try {
                const { data } = await refetch();
                const fresh = data?.find(item => item.contract?.uri === uri);
                const ownerDid = fresh?.contract?.owner?.did;
                if (fresh?.status === 'live' && ownerDid) {
                    window.location.href = await getConsentFlowDidAuthRedirect({
                        challenge,
                        contractUri: uri,
                        domain,
                        ownerDid,
                        registeredRedirectUrl: fresh.contract.redirectUrl,
                        returnTo,
                        wallet: await initWallet(),
                    });
                    return;
                }
            } catch {
                // An invalid callback or a failed check never blocks leaving the review.
            }
        }
        closeInApp();
    };

    const decline = async () => {
        const wallet = await initWallet();
        await wallet.invoke.withdrawConsent(record.uri);
        await refetch();
    };

    return (
        <ContractUpdateReview
            key={`${contract.uri}:${latestUpdate.toVersion}`}
            open
            name={contract.name}
            image={contract.image}
            reason={latestUpdate.reason}
            deadline={record.reconsentDeadline ?? latestUpdate.reconsentDeadline}
            preview={preview}
            details={latestUpdate.diff.details}
            guardianContract={contract}
            needsGuardianConsent={isChildProfile}
            alreadyHandled={alreadyHandled}
            unchangedRows={unchangedRows}
            hasExistingAccess={hasExistingAccess}
            initialEnabledOptionalKeys={initialEnabledOptionalKeys}
            onAccept={accept}
            onDecline={decline}
            onClose={() => void close()}
        />
    );
};

export default ContractUpdateReviewRoute;
