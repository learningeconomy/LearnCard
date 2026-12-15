import React, { useEffect, useState } from 'react';
import { cloneDeep, isEqual, omit } from 'lodash-es';
import { Updater, useImmer } from 'use-immer';
import { useQueryClient } from '@tanstack/react-query';

import {
    useModal,
    useToast,
    ToastTypeEnum,
    LaunchPadAppListItem,
    useWallet,
    useUpdateTerms,
    useCurrentUser,
} from 'learn-card-base';
import { useBrandingConfig } from 'learn-card-base/config/TenantConfigProvider';
import useConsentFlow from './useConsentFlow';
import useGuardianGate from '../../hooks/useGuardianGate';

import { AppToggle } from 'learn-card-base/ui/controls/AppToggle';
import ConsentFlowFooter from './ConsentFlowFooter';
import ConsentFlowReadSharing from './ConsentFlowReadSharing';
import ConsentFlowWriteSharing from './ConsentFlowWriteSharing';
import ContractPermissionsAndDetailsText from './ContractPermissionsAndDetailsText';
import PrivacyAndDataHeader from './PrivacyAndDataHeader';
import { ContractAudience } from '../../components/contract-requests/ContractAudience';
import { AddReferralOutcomeButton } from '../../components/contract-requests/AddReferralOutcomeButton';
import ConsentFlowVerifiableDataSharingItem from './ConsentFlowVerifiableDataSharingItem';
import ConsentFlowHcpAccess, { type GrantedHcpAccess } from './ConsentFlowHcpAccess';
import { useHcpGrants } from 'learn-card-base/hcp/useHcp';
import { earliestEnd } from 'learn-card-base/hcp/grantDuration';
import { categoryName } from '../hcp/hcpModel';
import { allowHcpFromTerms, categoriesTheAppCannotUse } from 'learn-card-base/hcp/allowFromTerms';
import {
    chosenHcpCategories,
    hasHcpSection,
    isOAuthClientContract,
    needsHcpChoice,
} from './hcpTerms';

import { curriedStateSlice } from '@learncard/helpers';
import * as m from '../../paraglide/messages.js';
import TransP from '../../i18n/TransP';
import {
    getAllCredentialUrisForCategory,
    getPrivacyAndDataInfo,
    isVerifiableDataContractCategory,
    VERIFIABLE_DATA_CONTRACT_CATEGORIES,
} from '../../helpers/contract.helpers';
import { getPersonalEntry, isSupportedPersonalField } from '../../helpers/consentPersonalFields';
import { ConsentFlowContractDetails, ConsentFlowTerms } from '@learncard/types';

type ConsentFlowPrivacyAndDataProps = {
    contractDetails: ConsentFlowContractDetails;
    app?: LaunchPadAppListItem;
    terms: ConsentFlowTerms;
    setTerms: Updater<ConsentFlowTerms>;

    isPostConsent?: boolean;
    headerClass?: string;

    embedded?: boolean;
    onSaved?: () => void;
    /**
     * LC-2462: saves the edit instead of this component writing the whole terms itself, so
     * a page with its own save queue can apply only what changed here (edited against
     * initial) on top of its latest saved terms. Resolves whether it saved.
     */
    onSubmitTerms?: (edited: ConsentFlowTerms, initial: ConsentFlowTerms) => Promise<boolean>;
    onCancel?: () => void;

    // Optional: pass these directly to avoid lookup issues
    termsUri?: string;
    ownerDid?: string;
};

// Based on ConsentFlowEditAccess
/**
 * LC-2462: the HCP box, with how long each app's access lasts rather than the contract's most.
 * Each grant's effective end is the earliest of its own end, the person's consent expiry and
 * the contract's expiry, so a persistent grant under an expiring consent shows that end.
 */
const HcpAccessAsGranted: React.FC<React.ComponentProps<typeof ConsentFlowHcpAccess>> = props => {
    const grants = useHcpGrants('active');
    const { consentedContract } = useConsentFlow(props.contractDetails);
    const grantedAccess = ((): GrantedHcpAccess => {
        if (grants.isError) return { status: 'error' };
        if (grants.isPending || !grants.data) return { status: 'loading' };
        return {
            status: 'grants',
            grants: grants.data
                .filter(
                    grant =>
                        grant.source.type === 'consentflow' &&
                        grant.source.contractUri === props.contractDetails.uri
                )
                .map(grant => ({
                    clientId: grant.client.id,
                    name: grant.client.name,
                    expiresAt: earliestEnd(
                        grant.expiresAt,
                        consentedContract?.expiresAt,
                        props.contractDetails.expiresAt
                    ),
                })),
        };
    })();
    return <ConsentFlowHcpAccess {...props} grantedAccess={grantedAccess} />;
};

const ConsentFlowPrivacyAndData: React.FC<ConsentFlowPrivacyAndDataProps> = ({
    contractDetails,
    app,
    terms: initialTerms,
    setTerms: saveTerms,

    isPostConsent,
    headerClass,

    embedded = false,
    onSaved,
    onSubmitTerms,
    onCancel,

    termsUri: propTermsUri,
    ownerDid: propOwnerDid,
}) => {
    const { closeModal } = useModal();
    const { presentToast } = useToast();
    const brandingConfig = useBrandingConfig();
    const { guardedAction } = useGuardianGate();
    const currentUser = useCurrentUser();
    const queryClient = useQueryClient();

    // Use passed termsUri/ownerDid if provided (e.g., from ManageDataSharingModal)
    // Otherwise fall back to useConsentFlow lookup
    const { updateTerms: hookUpdateTerms, updatingTerms: hookUpdatingTerms } = useConsentFlow(
        contractDetails,
        app
    );

    // Direct update mutation when we have the termsUri
    const { mutateAsync: directUpdateTerms, isPending: directUpdatingTerms } = useUpdateTerms(
        propTermsUri ?? '',
        propOwnerDid ?? contractDetails?.owner?.did ?? '',
        contractDetails?.uri
    );

    const hasDirectUri = !!propTermsUri;
    const updatingTerms = hasDirectUri ? directUpdatingTerms : hookUpdatingTerms;

    // LC-2462: saving here changes what is shared, not for how long. Leave expiresAt out so
    // the consent keeps its expiry; a blank one would clear it.
    const updateTerms = hasDirectUri
        ? async (
              terms: ConsentFlowTerms,
              shareDuration: { oneTimeShare: boolean; customDuration: string },
              beforeSubmit?: () => Promise<void>
          ) => {
              await directUpdateTerms({
                  terms,
                  oneTime: shareDuration.oneTimeShare,
                  beforeSubmit,
              });
          }
        : hookUpdateTerms;
    const shareDuration = { oneTimeShare: false, customDuration: '' };

    const [terms, setTerms] = useImmer(initialTerms);

    const [loadingShareAllCredentials, setLoadingShareAllCredentials] = useState(false);
    // A save handed to onSubmitTerms waits in the page's queue; until it settles the form
    // shows it is saving, can't be sent again, and can't be edited (it closes on success).
    const [submitting, setSubmitting] = useState(false);
    const updateSlice = curriedStateSlice(setTerms);

    const updateRead = curriedStateSlice(updateSlice('read'));

    const { initWallet } = useWallet();
    const readTerms = {
        anonymize: false,
        personal: {},
        ...(terms.read ?? {}),
        credentials: {
            shareAll: false,
            sharing: false,
            ...(terms.read?.credentials ?? {}),
            categories: terms.read?.credentials?.categories ?? {},
        },
    } as ConsentFlowTerms['read'];
    const readCredentials = readTerms.credentials;

    useEffect(() => {
        const populateCredsForLiveSync = async () => {
            // we need to populate the terms.read.credentials.categories.[Category].shared array if live syncing (shareAll) is turned on
            //   this is because live sync only properly syncs *new* credentials, we need to populate the shared array for initial sharing
            //   Note: this has the side effect of always triggering the save condition if a user has more than 15 credentials in a category with shareAll
            //         since the contract terms endpoint only returns 15 uris
            const categoriesWithLiveSync = Object.keys(readCredentials.categories ?? {}).filter(
                category => readCredentials.categories?.[category]?.shareAll
            );

            if (categoriesWithLiveSync.length > 0) {
                setLoadingShareAllCredentials(true);
                try {
                    const wallet = await initWallet();

                    const updatedTerms = cloneDeep(terms);
                    updatedTerms.read ??= readTerms;
                    updatedTerms.read.credentials ??= {
                        shareAll: false,
                        sharing: false,
                        categories: {},
                    };
                    updatedTerms.read.credentials.categories ??= {};
                    for (const category of categoriesWithLiveSync) {
                        updatedTerms.read.credentials.categories[category] = {
                            ...(updatedTerms.read.credentials.categories[category] ?? {
                                shareAll: true,
                                sharing: true,
                                shared: [],
                            }),
                            shared: await getAllCredentialUrisForCategory(wallet, category),
                        };
                    }

                    const isUpdated = !isEqual(terms, updatedTerms);

                    if (isUpdated) {
                        setTerms(updatedTerms);
                    }
                } finally {
                    setLoadingShareAllCredentials(false);
                }
            }
        };

        populateCredsForLiveSync();
    }, [terms]);

    const handleUpdateVerifiableDataCategory = async (
        category: string,
        mode: 'liveSync' | 'shareOnce' | 'deny'
    ) => {
        try {
            if (mode === 'deny') {
                setTerms(draft => {
                    draft.read ??= {
                        anonymize: false,
                        credentials: { shareAll: false, sharing: false, categories: {} },
                        personal: {},
                    };

                    draft.read.credentials ??= {
                        shareAll: false,
                        sharing: false,
                        categories: {},
                    };
                    draft.read.credentials.categories ??= {};

                    draft.read.credentials.categories[category] = {
                        shareAll: false,
                        shared: [],
                        sharing: false,
                    };
                });
                return;
            }

            const wallet = await initWallet();
            const shared = (await wallet.index.LearnCloud.get({ category })).map(item => item.uri);

            setTerms(draft => {
                draft.read ??= {
                    anonymize: false,
                    credentials: { shareAll: false, sharing: false, categories: {} },
                    personal: {},
                };

                draft.read.credentials ??= { shareAll: false, sharing: false, categories: {} };
                draft.read.credentials.categories ??= {};

                draft.read.credentials.categories[category] = {
                    shareAll: mode === 'liveSync',
                    shared,
                    sharing: true,
                };
            });
        } catch (error) {
            presentToast('Connection issue. Please check your internet and try again.', {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        }
    };

    // Outcomes are saved separately; refreshing them doesn't change the permission draft.
    const isUpdated = !isEqual(omit(initialTerms, 'outcomes'), omit(terms, 'outcomes'));

    const handleToggleAnonymize = () => {
        const nextAnonymize = !readTerms.anonymize;

        updateSlice('read', oldRead => {
            oldRead.anonymize = nextAnonymize;
            oldRead.personal ??= {};

            Object.keys(contractDetails.contract.read.personal ?? {}).forEach(key => {
                if (oldRead.personal[key] && isSupportedPersonalField(key)) {
                    oldRead.personal[key] = getPersonalEntry(key, currentUser, nextAnonymize);
                }
            });
        });
    };

    const allReadToggle = Object.keys(readCredentials.categories ?? {})
        .filter(category => !isVerifiableDataContractCategory(category))
        .every(category => {
            const categoryState = readCredentials.categories?.[category];

            return Boolean(categoryState?.sharing && categoryState.shareAll);
        });
    const allWriteToggle = Object.values(terms.write.credentials.categories).every(Boolean);

    const handleToggleAllCategoryReadToggles = () => {
        updateSlice('read', oldRead => {
            Object.keys(oldRead.credentials.categories).forEach(key => {
                if (isVerifiableDataContractCategory(key)) {
                    return;
                }

                const category = oldRead.credentials.categories[key];
                const required =
                    contractDetails?.contract.read.credentials.categories[key]?.required;
                category.sharing = !allReadToggle || category.sharing || required;
                category.shareAll = !allReadToggle || required;
            });
        });
    };

    const handleToggleAllWriteToggles = () => {
        updateSlice('write', oldWrite => {
            const { categories } = oldWrite.credentials;
            Object.keys(categories).forEach(key => {
                const enabled = Boolean(
                    !allWriteToggle ||
                    contractDetails?.contract.write.credentials.categories[key]?.required
                );
                // LC-2423: a category turned on here starts as Suggest only.
                if (
                    enabled &&
                    !categories[key] &&
                    oldWrite.credentials.canWrite?.[key] === undefined
                ) {
                    oldWrite.credentials.canWrite = {
                        ...(oldWrite.credentials.canWrite ?? {}),
                        [key]: false,
                    };
                }
                categories[key] = enabled;
            });
        });
    };

    if (!contractDetails) {
        closeModal();

        return <></>;
    }

    const contractCategoryReadCategories = Object.keys(
        contractDetails.contract.read.credentials.categories ?? {}
    );
    const contractCategoryReadDataExists = contractCategoryReadCategories.some(
        category => !isVerifiableDataContractCategory(category)
    );
    const contractPersonalReadCategories = Object.keys(
        contractDetails.contract.read.personal ?? {}
    );
    const verifiableDataCategories = VERIFIABLE_DATA_CONTRACT_CATEGORIES.filter(category =>
        contractCategoryReadCategories.includes(category)
    );
    const verifiableDataPersonalItems = verifiableDataCategories.map(category => (
        <ConsentFlowVerifiableDataSharingItem
            key={category}
            term={
                readTerms.credentials?.categories?.[category] ?? {
                    shareAll: false,
                    shared: [],
                    sharing: false,
                }
            }
            category={category}
            titleOverride={category === 'Role Experience' ? 'Experience in Role' : undefined}
            required={contractDetails.contract.read.credentials.categories[category]?.required}
            onModeChange={mode => handleUpdateVerifiableDataCategory(category, mode)}
        />
    ));
    const contractPersonalReadDataExists =
        contractPersonalReadCategories.length > 0 || verifiableDataCategories.length > 0;
    const contractCategoryWriteDataExists =
        Object.keys(contractDetails.contract.write.credentials.categories ?? {}).length > 0;
    // const contractPersonalWriteDataExists =
    //     Object.keys(contractDetails.contract.write.personal ?? {}).length > 0;

    const { name, image } = getPrivacyAndDataInfo(contractDetails, app);

    const saving = updatingTerms || submitting;
    const saveWord = saving ? m['consentFlow.saving']() : m['common.save']();

    return (
        <div
            data-testid="consent-privacy-and-data"
            className="relative flex h-full min-h-0 flex-col overflow-hidden bg-white font-poppins"
        >
            {!embedded && (
                <PrivacyAndDataHeader name={name} image={image} className={headerClass} />
            )}

            <div
                inert={submitting}
                aria-busy={submitting}
                className="min-h-0 flex-1 w-full flex flex-col gap-4 overflow-y-auto bg-grayscale-10 px-6 py-5"
            >
                <ContractAudience contract={contractDetails} testId="consent-shared-with" />
                {isPostConsent && (
                    <AddReferralOutcomeButton
                        contractUri={contractDetails.uri}
                        disabled={updatingTerms || isUpdated}
                    />
                )}
                <div className="text-sm leading-relaxed text-grayscale-600 rounded-2xl border border-grayscale-200 bg-white w-full p-4 flex flex-col gap-3">
                    <ContractPermissionsAndDetailsText
                        contractDetails={contractDetails}
                        app={app}
                        isPostConsent={isPostConsent}
                    />
                </div>

                <div className="text-sm leading-relaxed text-grayscale-600 rounded-2xl border border-grayscale-200 bg-white w-full p-4 flex flex-col gap-4">
                    <h4 className="text-grayscale-900 text-sm font-medium leading-relaxed">
                        {contractCategoryReadDataExists
                            ? m['consentFlow.privacyData.shareData']({
                                  brand: brandingConfig?.name ?? '',
                              })
                            : m['consentFlow.privacyData.cannotRead']({
                                  brand: brandingConfig?.name ?? '',
                              })}
                    </h4>

                    {contractCategoryReadDataExists && (
                        <>
                            <div className="flex flex-col">
                                <div className="w-full flex justify-between items-center">
                                    <label className="flex flex-col gap-[2px]">
                                        <output
                                            className={`font-[600] text-sm font-poppins ${
                                                allReadToggle
                                                    ? 'text-emerald-700'
                                                    : 'text-grayscale-500'
                                            }`}
                                        >
                                            {allReadToggle
                                                ? m['consentFlow.status.active']()
                                                : m['consentFlow.status.off']()}
                                        </output>
                                        <p className="text-grayscale-900 text-sm font-medium">
                                            {m['consentFlow.liveSyncAll']()}
                                        </p>
                                    </label>

                                    <AppToggle
                                        mode="ios"
                                        className="[--background:white]"
                                        color="emerald-700"
                                        onClick={handleToggleAllCategoryReadToggles}
                                        checked={allReadToggle}
                                    />
                                </div>

                                <p className="text-grayscale-600 text-sm font-poppins">
                                    <TransP
                                        m={m['consentFlow.privacyData.liveSyncDescription']}
                                        components={[
                                            <span
                                                key="emphasis"
                                                className="font-[600] font-poppins"
                                            />,
                                        ]}
                                    />
                                </p>
                            </div>

                            <ConsentFlowReadSharing
                                contract={contractDetails.contract.read}
                                terms={terms.read}
                                setState={updateSlice('read')}
                                contractOwnerDid={contractDetails.owner?.did}
                                showPersonal={false}
                                categoryFilter={category =>
                                    !isVerifiableDataContractCategory(category)
                                }
                                contractDetails={contractDetails}
                                app={app}
                            />
                        </>
                    )}
                </div>

                {contractPersonalReadDataExists && (
                    <div className="text-sm leading-relaxed text-grayscale-600 rounded-2xl border border-grayscale-200 bg-white w-full p-4 flex flex-col gap-4">
                        <h4 className="text-grayscale-900 text-sm font-medium leading-relaxed">
                            {m['consentFlow.privacyData.sharePersonalData']()}
                        </h4>

                        <div className="flex flex-col">
                            <div className="w-full flex justify-between items-center">
                                <label className="flex flex-col gap-[2px]">
                                    <output
                                        className={`font-[600] text-sm font-poppins ${
                                            readTerms.anonymize
                                                ? 'text-emerald-700'
                                                : 'text-grayscale-500'
                                        }`}
                                    >
                                        {readTerms.anonymize
                                            ? m['consentFlow.status.on']()
                                            : m['consentFlow.status.off']()}
                                    </output>
                                    <p className="text-grayscale-900 text-sm font-medium">
                                        {m['consentFlow.anonymize']()}
                                    </p>
                                </label>

                                <AppToggle
                                    mode="ios"
                                    className="[--background:white]"
                                    color="emerald-700"
                                    onClick={handleToggleAnonymize}
                                    checked={readTerms.anonymize}
                                />
                            </div>

                            <p className="text-grayscale-600 text-sm font-poppins">
                                <TransP
                                    m={m['consentFlow.privacyData.anonymizeDescription']}
                                    components={[
                                        <span key="emphasis" className="font-[600] font-poppins" />,
                                    ]}
                                />
                            </p>
                        </div>

                        <ConsentFlowReadSharing
                            contract={contractDetails.contract.read}
                            terms={readTerms}
                            setState={updateSlice('read')}
                            contractOwnerDid={contractDetails.owner?.did}
                            showCategories={false}
                            showPersonal
                            extraPersonalItems={verifiableDataPersonalItems}
                        />
                    </div>
                )}

                {hasHcpSection(contractDetails.contract) && (
                    <HcpAccessAsGranted
                        contractDetails={contractDetails}
                        terms={terms}
                        setTerms={setTerms}
                    />
                )}

                <div className="text-sm leading-relaxed text-grayscale-600 rounded-2xl border border-grayscale-200 bg-white w-full p-4 flex flex-col gap-4">
                    <h4 className="text-grayscale-900 text-sm font-medium leading-relaxed">
                        {contractCategoryWriteDataExists
                            ? m['consentFlow.privacyData.allowAddData']({
                                  name,
                                  brand: brandingConfig?.name ?? '',
                              })
                            : m['consentFlow.privacyData.cannotWrite']({
                                  brand: brandingConfig?.name ?? '',
                              })}
                    </h4>

                    {contractCategoryWriteDataExists && (
                        <>
                            <div className="flex flex-col">
                                <div className="w-full flex justify-between items-center">
                                    <label className="flex flex-col gap-[2px]">
                                        <output
                                            className={`font-[600] text-sm font-poppins ${
                                                allWriteToggle
                                                    ? 'text-emerald-700'
                                                    : 'text-grayscale-500'
                                            }`}
                                        >
                                            {allWriteToggle
                                                ? m['consentFlow.status.active']()
                                                : m['consentFlow.status.off']()}
                                        </output>
                                        <p className="text-grayscale-900 text-sm font-medium">
                                            {m['consentFlow.allowAll']()}
                                        </p>
                                    </label>

                                    <AppToggle
                                        mode="ios"
                                        className="[--background:white]"
                                        color="emerald-700"
                                        onClick={handleToggleAllWriteToggles}
                                        checked={allWriteToggle}
                                    />
                                </div>

                                <p className="text-grayscale-600 text-sm font-poppins">
                                    <TransP
                                        m={m['consentFlow.privacyData.writeDescription']}
                                        values={{ brand: brandingConfig?.name ?? '' }}
                                        components={[
                                            <span
                                                key="emphasis"
                                                className="font-[600] font-poppins"
                                            />,
                                        ]}
                                    />
                                </p>
                            </div>

                            <ConsentFlowWriteSharing
                                contract={contractDetails.contract.write}
                                terms={terms.write}
                                setState={updateSlice('write')}
                                contractDetails={contractDetails}
                                app={app}
                            />
                        </>
                    )}
                </div>
            </div>
            <ConsentFlowFooter
                compact
                actionButtonLoading={saving}
                actionButtonText={isPostConsent ? saveWord : undefined}
                actionButtonDisabled={
                    saving ||
                    loadingShareAllCredentials ||
                    !isUpdated ||
                    needsHcpChoice(terms, contractDetails.contract)
                }
                actionButtonColorClass={embedded ? 'bg-emerald-600' : undefined}
                onActionButtonClick={async () => {
                    if (isPostConsent && isUpdated && onSubmitTerms) {
                        if (submitting) return;
                        setSubmitting(true);
                        let saved: boolean;
                        try {
                            saved = await onSubmitTerms(terms, initialTerms);
                        } finally {
                            setSubmitting(false);
                        }
                        if (!saved) return;
                        if (embedded) onSaved?.();
                        else closeModal();
                        return;
                    }
                    if (isPostConsent && isUpdated) {
                        try {
                            let needsReconnect = false;
                            await guardedAction(async () => {
                                await updateTerms(terms, shareDuration, () =>
                                    guardedAction(() => {})
                                );
                                // LC-2421: a category switched on needs a grant; switching
                                // one off already narrows the app's access.
                                const before = chosenHcpCategories(
                                    initialTerms,
                                    contractDetails.contract
                                );
                                const chosen = chosenHcpCategories(terms, contractDetails.contract);
                                const added = chosen.filter(category => !before.includes(category));
                                if (added.length > 0 && isOAuthClientContract(contractDetails)) {
                                    // LC-2461: an OAuth app stays connected on the grant from its
                                    // sign-in, which already follows the terms for what it asked
                                    // for. A category it did not ask for stays off for it, and the
                                    // person is told to reconnect it.
                                    const wallet = await initWallet();
                                    const unusable = await categoriesTheAppCannotUse(wallet, {
                                        contractUri: contractDetails.uri,
                                        categories: added,
                                    });
                                    if (unusable.length > 0) {
                                        const kept = chosen.filter(
                                            category => !unusable.includes(category)
                                        );
                                        await updateTerms(
                                            { ...terms, hcp: { categories: kept } },
                                            shareDuration,
                                            () => guardedAction(() => {})
                                        );
                                        setTerms(draft => {
                                            draft.hcp = { categories: kept };
                                        });
                                        needsReconnect = true;
                                        presentToast(
                                            m['consentFlow.privacyData.hcpReconnect']({
                                                app: contractDetails.name,
                                                categories: unusable.map(categoryName).join(', '),
                                            }),
                                            { type: ToastTypeEnum.Error, hasDismissButton: true }
                                        );
                                        return;
                                    }
                                } else if (added.length > 0) {
                                    // Only agents the person already connected: editing terms
                                    // here must not reach the contract's other agents.
                                    await allowHcpFromTerms(await initWallet(), {
                                        contractUri: contractDetails.uri,
                                        existingOnly: true,
                                    });
                                    void queryClient.invalidateQueries({ queryKey: ['hcp'] });
                                }
                            });
                            if (needsReconnect) return;
                            presentToast('Successfully updated!', {
                                type: ToastTypeEnum.Success,
                            });
                            if (embedded) onSaved?.();
                            else closeModal();
                        } catch {
                            presentToast(m['error.generic'](), {
                                type: ToastTypeEnum.Error,
                                hasDismissButton: true,
                            });
                        }
                    }
                }}
                secondaryButtonText={isPostConsent ? m['common.cancel']() : m['common.back']()}
                onSecondaryButtonClick={async () => {
                    saveTerms?.(terms);
                    if (embedded) onCancel?.();
                    else closeModal();
                }}
            />
        </div>
    );
};

export default ConsentFlowPrivacyAndData;
