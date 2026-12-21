import { Capacitor } from '@capacitor/core';
import { initLearnCard } from '@learncard/init';
import type { CredentialRecord, UnsignedVP, VC, Boost } from '@learncard/types';
import { v4 as uuidv4 } from 'uuid';
import { getManagedRefreshServices } from '@learncard/helpers';
import didkit from '@learncard/didkit-plugin/dist/didkit/didkit_wasm_bg.wasm?url';

import { switchedProfileStore, walletStore } from 'learn-card-base/stores/walletStore';

import { getBespokeLearnCard } from 'learn-card-base/helpers/walletHelpers';
import {
    getCurrentUserPrivateKey,
    requireCurrentUserPrivateKey,
} from 'learn-card-base/helpers/privateKeyHelpers';
import { waitForSQLiteReady } from 'learn-card-base/SQL/sqliteReady';
import {
    getDefaultCategoryForCredential,
    isBoostCredential,
    unwrapBoostCredential,
} from 'learn-card-base/helpers/credentialHelpers';
import type { CredentialCategory, IndexMetadata } from 'learn-card-base/types/credentials';
import { CredentialCategoryEnum, contractCategoryNameToCategoryMetadata } from 'learn-card-base';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';

import { useIsLoggedIn } from 'learn-card-base/stores/currentUserStore';
import { useQueryClient } from '@tanstack/react-query';
import type { InfiniteData } from '@tanstack/react-query';
import type { CredentialMetadata, LCR } from 'learn-card-base/types/credential-records';
import { getOrCreateSharedUriForWallet } from './useSharedUrisInTerms';
import { loadContractAudience } from './consentAudience';
import { getProfileFieldGenerationForUri } from './profileFieldGeneration';
import { getOrFetchConsentedContracts } from './useConsentedContracts';
import { queueAiInsightCredentialRefresh } from 'learn-card-base/react-query/mutations/ai-passport';
import { isLearnCardAiPassportContractUri } from 'learn-card-base/constants/aiPassport';
import { getLogger } from '../logging/logger';
import {
    enqueuePendingContractSyncSafely,
    type CredentialSyncSource,
} from '../stores/pendingContractSyncStore';
import {
    addCredentialSummary,
    getCredentialFactsEpoch,
} from '../in-app-messages/credentialFactsStore';
import { emitInAppMessageEvent } from '../in-app-messages/inAppMessageEvents';
import { invalidateCredentialIndexQueries } from '../react-query/queries/credentialIndexCache';
const log = getLogger('use-wallet');

let generating = false; // Mutex flag to allow first init call to acquire a lock

/**
 * Get the category for a credential, with special handling for boost credentials.
 * For boost credentials, this resolves the boost and uses the boost's category
 * instead of the inner credential's category.
 */
export const getCategoryForCredential = async (
    credential: VC,
    wallet: BespokeLearnCard,
    mapAiCredentials = true
): Promise<CredentialCategory> => {
    const boostUri = credential.boostId ?? unwrapBoostCredential(credential)?.boostId;

    // Check if this is a boost credential
    if (isBoostCredential(credential) && boostUri) {
        try {
            // Resolve the boost to get its category
            const boost = await wallet.invoke.getBoost(boostUri);

            if (boost?.category) {
                if (!mapAiCredentials) return boost.category as CredentialCategory;

                return (contractCategoryNameToCategoryMetadata(boost.category)?.credentialType ??
                    boost.category) as CredentialCategory;
            }
        } catch (error) {
            log.warn('Failed to resolve boost for categorization:', error);
            // Fall back to default categorization if boost resolution fails
        }
    }

    // For non-boost credentials or if boost resolution fails, use default categorization
    return getDefaultCategoryForCredential(credential) || 'Achievement';
};

export type BoostAndVCType = {
    boost: Boost;
    boostVC: VC;
};

import { resolveCredentialForClaim } from '../helpers/ingestManagedCredential';
import { withInternalCategoryHidden } from '../helpers/credentialCollection';
import { invalidateVisibleCredentialCounts } from '../react-query/visibleCredentialCountKeys';

type AddVCInput = Omit<LCR, 'id'>;
/** Options for saving an existing credential, optionally deferring post-save work. */
export type AddVCToWalletInput = AddVCInput & {
    id?: string;
    skipSync?: boolean;
    deferClaim?: boolean;
    deferRefresh?: boolean;
    /** Pin a staged save to its original account if the active account changes while awaiting it. */
    expectedDid?: string;
};

type StoreCredentialMetadata = Partial<{
    id: string;
    title: string;
    imgUrl: string;
    allowDuplicate: boolean;
    inboxDeliveryId: string;
    boostUri: string;
    /** LearnNetwork URI `vc` was read from, so its revocation follows the copy. */
    networkUri: string;
    /** Batch callers synchronize once after all local saves are confirmed. */
    deferContractSync: boolean;
}>;
/*
Hook that servers as a simple wrapper exposing aspects of core wallet functionality
*/

// These modify the storage prototype to allow for storing an object in local storage
// It is temporary solution that will be removed in the near future
if (typeof Storage !== 'undefined') {
    Storage.prototype.setObject = function (key: string, value: unknown) {
        this.setItem(key, JSON.stringify(value));
    };

    Storage.prototype.getObject = function (key: string) {
        return JSON.parse(this.getItem(key) ?? '');
    };
}

export const useWallet = () => {
    const isLoggedIn = useIsLoggedIn();
    const queryClient = useQueryClient();

    const logWalletSync = (message: string, data?: Record<string, unknown>) => {
        try {
            if (data) {
                log.debug(`[WalletSync] ${message}`, data);
            } else {
                log.debug(`[WalletSync] ${message}`);
            }
        } catch {
            // logging should never break wallet sync
        }
    };

    const logWalletSyncError = (message: string, err: unknown, data?: Record<string, unknown>) => {
        try {
            log.error(`[WalletSync] ${message}`, data ?? {}, err);
        } catch {
            // logging should never break wallet sync
        }
    };

    const queueAiInsightRefreshAfterWalletRemoval = async (
        reason: string,
        data?: Record<string, unknown>
    ) => {
        try {
            logWalletSync(`Queueing AI Passport refresh after ${reason}`, data);

            const wallet = await getWallet();

            await queueAiInsightCredentialRefresh({
                wallet,
                queryClient,
            });

            logWalletSync(`Queued AI Passport refresh after ${reason}`, data);
        } catch (error) {
            logWalletSyncError(`Failed to queue AI Passport refresh after ${reason}`, error, data);
        }
    };
    type WalletMutationContext = {
        wallet: BespokeLearnCard;
        profileDid: string | undefined;
        readerDid: string;
        batchRecords?: Map<CredentialCategory, CredentialRecord<CredentialMetadata>[]>;
    };

    const createWalletMutationContext = async (
        profileDid: string | undefined,
        initialWallet = walletStore.get.wallet()
    ): Promise<WalletMutationContext> => {
        const wallet = initialWallet ?? (await getWallet(undefined, profileDid));
        if (switchedProfileStore.get.switchedDid() !== profileDid) {
            throw new Error('Wallet profile changed while preparing credential mutation');
        }
        return { wallet, profileDid, readerDid: wallet.id.did() };
    };

    const refreshCredentialCaches = async (
        recordsByCategory: Map<CredentialCategory, CredentialRecord<CredentialMetadata>[]>,
        didWeb: string | undefined,
        readerDid: string
    ) => {
        const profileDid = didWeb ?? '';
        const listPrefix = ['useGetCredentialList', profileDid] as const;
        const uniqueCategories = [...recordsByCategory.keys()];

        for (const category of uniqueCategories) {
            await queryClient.cancelQueries({
                queryKey: [...listPrefix, category, readerDid],
            });
            queryClient.setQueryData<
                InfiniteData<{
                    cursor?: string;
                    hasMore: boolean;
                    records: CredentialRecord<CredentialMetadata>[];
                }>
            >([...listPrefix, category, readerDid], data => {
                const records = recordsByCategory.get(category)!;
                // Malformed persisted entries (no pages array) are rebuilt instead of crashing (LC-2352).
                const firstPage = Array.isArray(data?.pages) ? data.pages[0] : undefined;
                if (data && firstPage) {
                    return {
                        ...data,
                        pages: [
                            { ...firstPage, records: [...records, ...firstPage.records] },
                            ...data.pages.slice(1),
                        ],
                    };
                }
                return {
                    pages: [{ hasMore: false, records }],
                    pageParams: [undefined],
                };
            });

            const countKey = ['useGetCredentialCount', profileDid, category, readerDid];
            await queryClient.cancelQueries({ queryKey: countKey, exact: true });
            // Only bump a count the server already returned. With nothing cached, `0 + added`
            // would be a made-up total that CREDENTIAL_INDEX_STALE_TIME then treats as fresh.
            const currentCount = queryClient.getQueryData(countKey);
            if (typeof currentCount === 'number') {
                queryClient.setQueryData<number>(
                    countKey,
                    currentCount + recordsByCategory.get(category)!.length
                );
            }
        }

        // Optimistic writes must settle before claim completion, but a background
        // infinite-query rescan must not hold up the claim or its contract sync.
        for (const category of uniqueCategories) {
            void queryClient.refetchQueries({
                queryKey: [...listPrefix, category, readerDid],
                exact: true,
            });
            // Invalidate rather than refetch: mounted counts refetch now, and an unmounted
            // (possibly bumped) count stays stale so its next observer reads the real total.
            void queryClient.invalidateQueries({
                queryKey: ['useGetCredentialCount', profileDid, category, readerDid],
                exact: true,
            });
        }
        void queryClient.refetchQueries({
            queryKey: [...listPrefix, '', readerDid],
            exact: true,
        });
        // The unfiltered total (useProfileSnapshot) is not one of the category keys above.
        void queryClient.invalidateQueries({
            queryKey: ['useGetCredentialCount', profileDid, undefined, readerDid],
            exact: true,
        });
        void invalidateVisibleCredentialCounts(queryClient, profileDid);
        // Do not await: index-query refetches should not hold up claim completion.
        void invalidateCredentialIndexQueries(queryClient, didWeb, { includeCount: false });
    };

    const getWallet = async (
        _privateKey?: string,
        didOverride?: string | true // true for parent user's did
    ): Promise<BespokeLearnCard> => {
        try {
            // Ensure SQLite is initialized on native before proceeding
            if (Capacitor.isNativePlatform()) {
                try {
                    await waitForSQLiteReady();
                } catch (readyErr) {
                    log.warn('Waiting for SQLite readiness failed; continuing anyway', readyErr);
                }
            }

            while (generating) await new Promise(res => setTimeout(res, 250));

            if (didOverride) {
                const privateKey = await requireCurrentUserPrivateKey(_privateKey);

                generating = true;
                const wallet = await getBespokeLearnCard(
                    privateKey,
                    didOverride === true ? undefined : didOverride
                );

                generating = false;
                return wallet;
            }

            const wallet = walletStore.get.wallet();

            if (!_privateKey && wallet) {
                return wallet;
            }

            generating = true;

            const privateKey = await requireCurrentUserPrivateKey(_privateKey);

            const newWallet = await getBespokeLearnCard(
                privateKey,
                _privateKey ? undefined : switchedProfileStore.get.switchedDid()
            );

            if (!_privateKey) walletStore.set.wallet(newWallet);
            generating = false;

            return newWallet;
        } catch (e: unknown) {
            generating = false;

            if (e instanceof Error && e.message.includes('Error, no valid private key found')) {
                log.debug('No private key — expected before login.');
            } else {
                log.warn('Could not initialize wallet', e);
            }

            throw e instanceof Error ? e : new Error(String(e));
        }
    };

    /**
     * Materializes sharing from LearnCloud-indexed sources; SQLite-only records are
     * not supported by the audience-copy cache or the persisted retry worker.
     */
    const syncCredentialToContracts = async (
        { record, category }: CredentialSyncSource,
        wallet?: BespokeLearnCard,
        // Owned by one claim attempt (one actor, credential and network), not a global cache.
        // Supplying this also makes partial failures visible to the recovery UI.
        completedTerms?: Set<string>,
        callbacks?: {
            onTermsSynced?: (termsUri: string) => void | Promise<void>;
            /** Replaces the failed destinations after a completed discovery pass. */
            onContractsFailed?: (contractUris: string[]) => void | Promise<void>;
            /** Synchronous lease/identity guard around audience preparation and mutation. */
            beforeSync?: () => void;
        }
    ) => {
        const learnCard = wallet ?? (await getWallet());
        const syncedTerms = completedTerms ?? new Set<string>();
        let failedContractUris: string[] | undefined;
        try {
            // Fetch and cache all consented contracts for the user
            const allContracts = await getOrFetchConsentedContracts(queryClient, learnCard);
            logWalletSync('Starting credential sync to contracts', {
                recordUri: record.uri,
                category,
                contractCount: allContracts.length,
            });
            // Batch sync credentials to contracts, respecting share settings
            const outcomes = await Promise.allSettled(
                allContracts.map(async consent => {
                    const { contract, terms, uri: termsUri, status, oneTime, expiresAt } = consent;
                    if (
                        status !== 'live' ||
                        oneTime ||
                        (expiresAt && Date.parse(expiresAt) <= Date.now()) ||
                        (contract.expiresAt && Date.parse(contract.expiresAt) <= Date.now()) ||
                        terms.read.credentials.sharing === false ||
                        syncedTerms.has(termsUri)
                    )
                        return;

                    const categoryInfo = terms.read.credentials.categories[category];

                    logWalletSync('Evaluating contract', {
                        ownerDid: contract.owner.did,
                        contractUri: contract.uri,
                        termsUri,
                        category,
                        shareAll: categoryInfo?.shareAll,
                        sharing: categoryInfo?.sharing,
                        shareUntil: categoryInfo?.shareUntil,
                        status,
                    });

                    if (
                        categoryInfo?.shareAll &&
                        categoryInfo.sharing &&
                        (!categoryInfo.shareUntil?.trim() ||
                            categoryInfo.shareUntil > new Date().toISOString())
                    ) {
                        if (!record.uri) return;

                        callbacks?.beforeSync?.();
                        const audience = await loadContractAudience(learnCard, contract.uri);
                        const sharedUri = await getOrCreateSharedUriForWallet(
                            learnCard,
                            audience.recipients,
                            queryClient,
                            record.uri,
                            category
                        );

                        if (sharedUri) {
                            logWalletSync('Syncing credential to contract', {
                                ownerDid: contract.owner.did,
                                contractUri: contract.uri,
                                termsUri,
                                category,
                                sharedUri,
                            });
                            callbacks?.beforeSync?.();
                            await learnCard.invoke.syncCredentialsToContract(
                                termsUri,
                                {
                                    [category]: [sharedUri],
                                },
                                audience.audienceVersion,
                                true,
                                ...(category.startsWith('VerifiableData:')
                                    ? ([
                                          {
                                              [category]: await getProfileFieldGenerationForUri(
                                                  learnCard,
                                                  record.uri,
                                                  category
                                              ),
                                          },
                                      ] as const)
                                    : ([] as const))
                            );
                            // Remember the acknowledged mutation before any cache/refresh work.
                            syncedTerms.add(termsUri);
                            await callbacks?.onTermsSynced?.(termsUri);
                            logWalletSync('syncCredentialsToContract completed', {
                                ownerDid: contract.owner.did,
                                contractUri: contract.uri,
                                termsUri,
                                category,
                            });

                            if (isLearnCardAiPassportContractUri(contract.uri)) {
                                logWalletSync('Queueing AI Passport refresh', {
                                    ownerDid: contract.owner.did,
                                    contractUri: contract.uri,
                                    termsUri,
                                    category,
                                });
                                void queueAiInsightCredentialRefresh({
                                    wallet: learnCard,
                                    queryClient,
                                }).catch(error =>
                                    logWalletSyncError(
                                        'Failed to queue AI Passport refresh',
                                        error,
                                        {
                                            ownerDid: contract.owner.did,
                                            contractUri: contract.uri,
                                            termsUri,
                                            category,
                                        }
                                    )
                                );
                            }

                            queryClient.invalidateQueries({
                                queryKey: ['useTermsTransactions', termsUri],
                            });
                        } else {
                            throw new Error('Unable to prepare credential sharing');
                        }
                    } else {
                        logWalletSync('Contract not eligible for sync', {
                            ownerDid: contract.owner.did,
                            contractUri: contract.uri,
                            termsUri,
                            category,
                            recordUri: record.uri,
                        });
                    }
                })
            );
            const failures: unknown[] = [];
            const failedContracts: string[] = [];
            outcomes.forEach((outcome, index) => {
                if (outcome.status !== 'rejected') return;
                failures.push(outcome.reason);
                failedContracts.push(allContracts[index].contract.uri);
            });
            failedContractUris = failedContracts;
            await callbacks?.onContractsFailed?.(failedContracts);
            if (failures.length > 0) {
                throw new AggregateError(failures, 'Some consented contracts could not be synced');
            }
            logWalletSync('Finished credential sync to contracts', {
                recordUri: record.uri,
                category,
            });
            return true;
        } catch (error) {
            // Staged claim flows own their retries; ordinary saves must remain successful.
            if (completedTerms) throw error;
            await enqueuePendingContractSyncSafely({
                kind: 'credential',
                profileDid: learnCard.id.did(),
                record: { id: record.id, uri: record.uri, category },
                category,
                syncedTermsUris: [...syncedTerms],
                failedContractUris,
            });
            logWalletSyncError('Credential sharing queued for retry', error, {
                recordUri: record.uri,
                category,
            });
            return false;
        }
    };

    // Run in the background so local facts persistence cannot delay a successful claim.
    const recordCredentialClaim = async (
        wallet: BespokeLearnCard,
        uri: string,
        vc: VC,
        category: CredentialCategory
    ): Promise<void> => {
        try {
            const accountDid = wallet.id.did();
            const activeDid =
                switchedProfileStore.get.switchedDid() ?? walletStore.get.wallet()?.id.did();
            if (activeDid !== accountDid) return;
            const epoch = getCredentialFactsEpoch();
            const summary = await addCredentialSummary(accountDid, uri, vc, category);
            if (epoch !== getCredentialFactsEpoch()) return;
            if (
                (switchedProfileStore.get.switchedDid() ?? walletStore.get.wallet()?.id.did()) !==
                accountDid
            )
                return;

            // Emit only after the wallet index and local facts are updated, so
            // trigger.where can evaluate the claimed credential immediately.
            emitInAppMessageEvent('credential.claimed', {
                credential: summary,
                accountDid,
            });
        } catch {
            // Facts and trigger bookkeeping must never break a successful claim or log credential data.
        }
    };

    /** Publish facts/events only after a staged consent-flow credential has been accepted. */
    const recordAcceptedCredentialClaim = async (
        wallet: BespokeLearnCard,
        uri: string
    ): Promise<void> => {
        try {
            const vc = await wallet.read.get(uri);
            if (!vc) return;
            const category = await getCategoryForCredential(vc as VC, wallet);
            await recordCredentialClaim(wallet, uri, vc as VC, category);
        } catch {
            // Claim bookkeeping must not fail a completed acceptance.
        }
    };

    const resolveCredential = async (uri: string) => {
        if (!uri) throw new Error('URI is required');

        if (isLoggedIn) {
            const wallet = await getWallet();

            return wallet.read.get(uri);
        }

        // fallback wallet when loading VCs
        const wallet = await initLearnCard({ seed: 'a', didkit });

        return wallet.read.get(uri);
    };

    const issueDIDAuthPresentation = async (challenge: string, domain?: string) => {
        if (!challenge) throw new Error('challenge is required');

        const wallet = await getWallet();

        const uvp: UnsignedVP = {
            '@context': ['https://www.w3.org/2018/credentials/v1'],
            type: ['VerifiablePresentation'],
            holder: wallet.id.did(),
        };

        return wallet.invoke.issuePresentation(uvp, {
            challenge,
            domain,
            proofPurpose: 'authentication',
        });
    };

    const issueTestPresentationVc = async (challenge: string, domain?: string) => {
        if (!challenge) throw new Error('challenge is required');

        const wallet = await getWallet();

        return wallet.invoke.issuePresentation(await wallet.invoke.getTestVp(), {
            challenge,
            domain,
            proofPurpose: 'authentication',
        });
    };

    const publishContentToCeramic = async (
        credential: VC,
        location: 'SQLite' | 'LearnCloud' = 'LearnCloud'
    ) => {
        if (!credential) throw new Error('VC is required');

        const wallet = await getWallet();

        return wallet.store[location].upload(credential);
    };

    const publishEncryptedContentToCeramic = async (
        credential: VC,
        location: 'SQLite' | 'LearnCloud' = 'LearnCloud'
    ) => {
        if (!credential) throw new Error('VC is required');

        const wallet = await getWallet();

        return wallet?.store?.[location]?.uploadEncrypted?.(credential);
    };

    const saveCredentialToWallet = async (
        vc: VC,
        context: WalletMutationContext,
        metadata: StoreCredentialMetadata = {},
        location: 'SQLite' | 'LearnCloud' = 'LearnCloud',
        skipLCNUser?: boolean
    ): Promise<{ result: boolean; credentialUri: string; category: string }> => {
        const {
            id: recordId,
            title,
            imgUrl,
            allowDuplicate,
            inboxDeliveryId,
            boostUri: sourceBoostUri,
            networkUri,
            deferContractSync,
        } = metadata;
        const _id =
            recordId ??
            (inboxDeliveryId
                ? vc.id || `inbox:${inboxDeliveryId}`
                : allowDuplicate
                  ? uuidv4()
                  : vc.id || uuidv4());
        let returnUri: string | undefined;
        let stage = 'initialize';

        // Both save paths (including Partner Connect's skipLCNUser) must refresh the
        // profile-scoped list, count, skills, and ID caches, or 5-min staleTime hides the save.
        const cacheSavedRecord = async (
            record: CredentialRecord<CredentialMetadata>,
            category: CredentialCategory
        ) => {
            const batchRecords = context.batchRecords;
            if (batchRecords) {
                const records = batchRecords.get(category) ?? [];
                records.push(record);
                batchRecords.set(category, records);
                return;
            }
            await refreshCredentialCaches(
                new Map([[category, [record]]]),
                context.profileDid,
                context.readerDid
            );
        };

        try {
            const wallet = context.wallet;

            stage = 'category';
            const category = await getCategoryForCredential(vc, wallet);
            // Explicit IDs identify the caller's save operation, not necessarily
            // the credential's issuer ID. CHAPI uses full-payload fingerprints
            // so exact retries dedupe without dropping same-ID revisions.
            if (inboxDeliveryId || recordId) {
                stage = 'lookup';
                const existing = await wallet.index[location].get(
                    inboxDeliveryId ? { inboxDeliveryId } : { id: _id }
                );
                const saved =
                    existing[0] ??
                    (inboxDeliveryId
                        ? (await wallet.index[location].get({ id: _id }))[0]
                        : undefined);
                if (saved) return { result: true, credentialUri: saved.uri, category };
            }
            const boostUri = sourceBoostUri ?? vc.boostId ?? unwrapBoostCredential(vc)?.boostId;
            let result: boolean | undefined;

            if (skipLCNUser) {
                stage = 'upload';
                const uri2 = (await wallet.store.LearnCloud.uploadEncrypted?.(vc)) ?? '';
                if (!uri2) throw new Error('credential.upload.failed');
                const record = withInternalCategoryHidden({
                    id: _id,
                    uri: uri2,
                    category,
                    ...(boostUri ? { boostUri } : {}),
                    ...(networkUri ? { networkUri } : {}),
                    ...(inboxDeliveryId ? { inboxDeliveryId } : {}),
                    ...(title ? { title } : {}),
                    ...(imgUrl ? { imgUrl } : {}),
                });

                stage = 'index';
                result = await wallet.index[location].add(record);
                returnUri = uri2;
                if (result) void recordCredentialClaim(wallet, uri2, vc, category);

                if (result && !deferContractSync) {
                    // Persist before returning; the singleton worker owns network delivery.
                    await enqueuePendingContractSyncSafely({
                        kind: 'credential',
                        profileDid: wallet.id.did(),
                        record: { id: record.id, uri: record.uri, category },
                        category,
                    });
                }

                stage = 'cache';
                if (result) await cacheSavedRecord(record, category);
            }

            if (!skipLCNUser) {
                stage = 'upload';
                const uri = (await wallet.store.LearnCloud.uploadEncrypted?.(vc)) ?? '';
                if (!uri) throw new Error('credential.upload.failed');

                const record = withInternalCategoryHidden({
                    id: _id,
                    uri,
                    category,
                    ...(boostUri ? { boostUri } : {}),
                    ...(networkUri ? { networkUri } : {}),
                    ...(inboxDeliveryId ? { inboxDeliveryId } : {}),
                    ...(title ? { title } : {}),
                    ...(imgUrl ? { imgUrl } : {}),
                });

                stage = 'index';
                result = await wallet.index[location].add(record);
                returnUri = uri;
                if (result) void recordCredentialClaim(wallet, uri, vc, category);

                stage = 'cache';
                if (result) await cacheSavedRecord(record, category);

                if (result && !deferContractSync) {
                    stage = 'sync';
                    await syncCredentialToContracts({ record, category }, wallet);
                }
            }

            return {
                result: result ?? false,
                credentialUri: returnUri ?? '',
                category,
            };
        } catch (e) {
            // Incoming credentials and counterparty errors can contain private
            // claims or capability URLs. Keep diagnostics to an operational code.
            const errorType =
                e instanceof Error &&
                ['Error', 'TypeError', 'AbortError', 'TimeoutError'].includes(e.name)
                    ? e.name
                    : 'UnknownError';
            log.error('credential.save.failed', { stage, errorType });
            throw e instanceof Error ? e : new Error(String(e));
        }
    };

    const storeAndAddVCToWallet = async (
        vc: VC,
        metadata: StoreCredentialMetadata = {},
        location: 'SQLite' | 'LearnCloud' = 'LearnCloud',
        skipLCNUser?: boolean
    ): Promise<{ result: boolean; credentialUri: string; category: string }> => {
        const profileDid = switchedProfileStore.get.switchedDid();
        const context = await createWalletMutationContext(profileDid);
        return saveCredentialToWallet(vc, context, metadata, location, skipLCNUser);
    };

    const storeAndAddManyVCsToWallet = async (
        vcs: VC[],
        location: 'SQLite' | 'LearnCloud' = 'LearnCloud'
    ) => {
        if (vcs.length === 0) return [];
        const profileDid = switchedProfileStore.get.switchedDid();
        const context = await createWalletMutationContext(profileDid);
        const recordsByCategory = new Map<
            CredentialCategory,
            CredentialRecord<CredentialMetadata>[]
        >();
        context.batchRecords = recordsByCategory;
        const outcomes = await Promise.allSettled(
            vcs.map(vc => saveCredentialToWallet(vc, context, {}, location))
        );
        if (recordsByCategory.size > 0) {
            await refreshCredentialCaches(recordsByCategory, profileDid, context.readerDid);
        }
        const rejection = outcomes.find(
            (outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected'
        );
        if (rejection) throw rejection.reason;
        return outcomes.map(outcome =>
            outcome.status === 'fulfilled' ? outcome.value.result : false
        );
    };

    // Adds a VC to wallet given a URI
    const addVCtoWallet = async (
        input: AddVCToWalletInput,
        location: 'SQLite' | 'LearnCloud' = 'LearnCloud'
    ) => {
        const {
            uri,
            id,
            title,
            imgUrl,
            contractUri,
            boostUri: sourceBoostUri,
            networkUri,
            skipSync,
            deferClaim,
            deferRefresh,
            expectedDid,
        } = input;
        const _id = id || uuidv4();
        const originProfileDid = switchedProfileStore.get.switchedDid();
        if (!uri) throw new Error('No uri was provided, uri required');

        try {
            const context = await createWalletMutationContext(originProfileDid);
            const wallet = context.wallet;
            if (expectedDid && wallet.id.did() !== expectedDid) {
                throw new Error('The account changed before saving the credential');
            }

            const { credential: vc, baseline } = await resolveCredentialForClaim(wallet, uri);
            // The receipt may carry the signed service list; the managed entry identifies it.
            const managedService = baseline ? getManagedRefreshServices(baseline)[0] : undefined;

            if (!vc) throw new Error('No credential was found at the provided URI');

            const category = await getCategoryForCredential(vc as VC, wallet);
            const boostUri =
                sourceBoostUri ?? vc?.boostId ?? unwrapBoostCredential(vc as VC)?.boostId;

            logWalletSync('Adding credential to wallet', {
                uri,
                contractUri,
                category,
                skipSync: Boolean(skipSync),
            });

            const record = withInternalCategoryHidden({
                id: _id,
                uri,
                category,
                ...(title ? { title } : {}),
                ...(imgUrl ? { imgUrl } : {}),
                ...(contractUri ? { contractUri } : {}),
                ...(boostUri ? { boostUri } : {}),
                ...(networkUri ? { networkUri } : {}),
                __v: 1,
                ...(baseline && managedService
                    ? {
                          refresh: {
                              baseline,
                              serviceId: managedService.id,
                              serviceType: managedService.type,
                              credentialId: baseline.credentialId,
                              history: [],
                          },
                      }
                    : {}),
            });

            // get VC From stream given streamId
            // this does not return the added vc, it just adds the streamId to the wallet
            const result = await wallet.index[location].add(record);
            if (result) {
                if (!deferClaim) void recordCredentialClaim(wallet, uri, vc as VC, category);
                // Staged flows confirm storage before attempting display refresh or sharing sync.
                if (deferRefresh) return result;
                await refreshCredentialCaches(
                    new Map([[category, [record]]]),
                    context.profileDid,
                    context.readerDid
                );
                if (!skipSync) {
                    logWalletSync('Triggering automatic credential sync after add', {
                        uri,
                        contractUri,
                        category,
                    });
                    await syncCredentialToContracts({ record, category }, wallet);
                } else {
                    logWalletSync('Skipping automatic credential sync after add', {
                        uri,
                        contractUri,
                        category,
                    });
                }
            }
            return result;
        } catch (e) {
            logWalletSyncError('ERROR', e, {
                uri,
                contractUri,
                skipSync: Boolean(skipSync),
            });
            const msg = 'There was an error adding to the wallet';
            throw e instanceof Error
                ? new Error(`${msg}: ${e.message}`)
                : new Error(`${msg}: ${String(e)}`);
        }
    };

    const addManyVCsToWallet = async (
        input: (IndexMetadata & { uri: string; id?: string })[],
        location: 'SQLite' | 'LearnCloud' = 'LearnCloud'
    ) => {
        const mappedInput = input?.map(cred => {
            if (!cred.uri) throw new Error('URI is required');

            return {
                ...cred,
                id: cred.id || uuidv4(),
            };
        });

        try {
            const wallet = await getWallet();
            const res = await wallet.index[location].addMany?.(mappedInput);
            return res;
        } catch (e) {
            log.debug('//Adding to wallet error', e);
            throw e;
        }
    };

    //Return a VC from wallet given a title
    const getVCFromWallet = async (
        title: string,
        location: 'SQLite' | 'LearnCloud' | 'all' = 'LearnCloud'
    ) => {
        if (!title) throw new Error('Title of VC is required');

        const wallet = await getWallet();

        const record = (await wallet.index[location].get<LCR>()).find(
            record => record.id === title
        );
        const vc = await wallet.read.get(record?.uri);

        return vc;
    };

    // Return a list of credentials in summary form (not the full credential object)
    const getCredentialsList = async (
        category?: CredentialCategory,
        location: 'SQLite' | 'LearnCloud' | 'all' = 'LearnCloud'
    ) => {
        const wallet = await getWallet();
        if (category && category !== 'Achievement' && location === 'LearnCloud') {
            return wallet.index[location].get<LCR>({ category });
        }

        const credentials = await wallet.index[location].get<LCR>();

        if (!category) return credentials;

        return credentials?.filter(
            credential => (credential.category || 'Achievement') === category
        );
    };

    // Get credentials from wallet
    // Should use the wrapped react query query instead if possible
    const getVCsFromWallet = async (
        category?: CredentialCategory,
        location: 'SQLite' | 'LearnCloud' | 'all' = 'LearnCloud'
    ): Promise<VC[]> => {
        /* const { data } = useGetCredentials();
        return data; */
        const wallet = await getWallet();

        // get list of credential uris
        if (!category) {
            const uris = (await wallet.index[location].get()).map(record => record.uri);

            const vcs = await Promise.all(uris.map(async uri => wallet.read.get(uri)));

            return vcs.filter((v): v is VC => Boolean(v));
        }

        const idxCredentials = await getCredentialsList(category);

        const resolvedCreds = (
            await Promise.all(
                idxCredentials.map(async credential => wallet.read.get(credential.uri))
            )
        ).filter((v): v is VC => Boolean(v));

        return resolvedCreds;
    };

    // Remove a specific credential
    const removeVCfromWallet = async (
        id: string,
        location: 'SQLite' | 'LearnCloud' = 'LearnCloud'
    ) => {
        const wallet = await getWallet();

        await wallet.index[location].remove(id);

        await queueAiInsightRefreshAfterWalletRemoval('credential removal', {
            credentialId: id,
            location,
        });
    };

    // Remove all credentials
    const removeAllVCsFromWallet = async (primaryWallet?: BespokeLearnCard) => {
        const wallet = primaryWallet ?? (await getWallet());

        try {
            const [, remoteRemoved] = await Promise.all([
                wallet.index.SQLite?.removeAll?.(),
                wallet.index.LearnCloud.removeAll?.(),
            ]);
            // Account deletion requires a positive acknowledgement from the remote index.
            if (primaryWallet && remoteRemoved !== true) return false;

            // Account deletion must not reopen a wallet or queue new AI Passport work.
            if (!primaryWallet) {
                await queueAiInsightRefreshAfterWalletRemoval('bulk credential removal', {
                    location: 'all',
                });
            }

            return true;
        } catch (e) {
            log.debug('removeAllVCsFromWallet::error', e);
            return false;
        }
    };

    // Stores a stream Id in localStorage to show on notification page for now
    const storeStreamIdInLocalStorage = (streamId: string) => {
        const streamIds = localStorage.getObject('streamIds') ?? [];
        const includesStreamId = streamIds?.includes(streamId);

        if (includesStreamId) {
            return false;
        }

        const newStreamIds = [streamId, streamIds];

        localStorage.setObject('streamIds', newStreamIds);

        return true;
    };

    // Get vc streamIds stored in localStorage
    const getStreamIdsInLocalStorage = () => localStorage.getObject('streamIds');

    // Remove streamId from localstorage
    const removeStreamIdFromLocalStorage = (streamId: string) => {
        const extantStreamids = (localStorage.getObject('streamIds') ?? []) as string[];
        const streamIdExists = extantStreamids.includes(streamId);

        if (streamIdExists) {
            const updatedStreamIds = extantStreamids.filter((id: string) => id !== streamId);

            localStorage.setObject('streamIds', updatedStreamIds);

            return true;
        }

        return false;
    };

    const installChapi = async () => {
        if (!Capacitor.isNativePlatform()) {
            const wallet = await getWallet();
            await wallet.invoke.installChapiHandler();
        }
    };

    const getDID = async () => {
        const wallet = await getWallet();
        try {
            return wallet.id.did();
        } catch (e) {
            log.debug('getDID::error', e);
            return false;
        }
    };

    const getWalletOrFallback = async () => {
        // Don't trust `isLoggedIn` alone: during early boot it can still be
        // false while the private key is already available from secure storage.
        // Keep this read outside the fallback catch so storage failures are not
        // mistaken for an absent key.
        const hasPrivateKey = isLoggedIn || Boolean(await getCurrentUserPrivateKey());

        if (hasPrivateKey) {
            try {
                return await getWallet();
            } catch (e) {
                log.debug('getWalletOrFallback::error', e);
            }
        }

        return getBespokeLearnCard('a');
    };

    return {
        initWallet: getWallet,
        recordAcceptedCredentialClaim,
        installChapi,
        getVCFromWallet,
        getVCsFromWallet,
        storeAndAddVCToWallet,
        storeAndAddManyVCsToWallet,
        addVCtoWallet,
        addManyVCsToWallet,
        resolveCredential,
        issueDIDAuthPresentation,
        publishContentToCeramic,
        publishEncryptedContentToCeramic,
        getCredentialsList,
        removeVCfromWallet,
        removeAllVCsFromWallet,
        storeStreamIdInLocalStorage,
        getStreamIdsInLocalStorage,
        removeStreamIdFromLocalStorage,
        issueTestPresentationVc,
        getDID,
        syncCredentialToContracts,
        getWalletOrFallback,
    };
};

export default useWallet;
