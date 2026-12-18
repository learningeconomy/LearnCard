import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ConsentFlowTerms } from '@learncard/types';

import { useWallet } from './useWallet';
import { getOrCreateSharedUriForWallet } from './useSharedUrisInTerms';
import { indexAcceptedField } from './reviewedProfileFields';
import { getVerifiableDataIndexId } from './createVerifiableDataCredential';
import { getProfileFieldGenerationForUri } from './profileFieldGeneration';
import { loadContractAudience } from './consentAudience';
import { getOrFetchConsentedContracts } from './useConsentedContracts';
import { contractCategoryNameToCategoryMetadata } from '../types/boostAndCredentialMetadata';
import {
    PendingContractSyncJob,
    pendingContractSyncStore,
    usePendingContractSyncJobs,
    getNextRetryAt,
    isJobReadyToProcess,
    MAX_JOB_RETRIES,
    hydratePendingContractSyncJobs,
} from '../stores/pendingContractSyncStore';
import { getLogger } from '../logging/logger';
import { switchedProfileStore, walletStore } from '../stores/walletStore';

const log = getLogger('pending-contract-sync');

const MAX_CONCURRENT_CREDENTIAL_SYNCS = 8;
const LOCK_RETRY_DELAY_MS = 1_000;

type SyncCredentialTask = {
    categoryName: string;
    credentialCategory: string;
    sourceUri: string;
};

const isCategoryEligibleForSync = (
    categoryConfig: ConsentFlowTerms['read']['credentials']['categories'][string]
): boolean => {
    if (!categoryConfig || typeof categoryConfig === 'boolean') return Boolean(categoryConfig);

    return (
        categoryConfig.shareAll === true &&
        categoryConfig.sharing === true &&
        (!categoryConfig.shareUntil?.trim() || categoryConfig.shareUntil > new Date().toISOString())
    );
};

const runWithConcurrency = async <T>(
    items: T[],
    limit: number,
    worker: (item: T) => Promise<void>
): Promise<void> => {
    let nextIndex = 0;

    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (nextIndex < items.length) {
            const item = items[nextIndex];
            nextIndex += 1;
            await worker(item);
        }
    });

    await Promise.all(runners);
};

/**
 * Drives background delivery with one active attempt per job. Web Locks cover the
 * whole attempt; renewable IndexedDB leases also support platforms without them.
 */
export const usePendingContractSync = (enabled = true): void => {
    const { initWallet, syncCredentialToContracts } = useWallet();
    const queryClient = useQueryClient();

    const jobs = usePendingContractSyncJobs(); // get all jobs
    const activeWallet = walletStore.use.wallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    const activeDid = switchedDid ?? activeWallet?.id.did();
    const activeKeyDid = !switchedDid ? activeWallet?.id.did('key') : undefined;

    const processingJobIdRef = useRef<string | null>(null); // track currently processing job
    const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const unavailableLocksRef = useRef(new Map<string, number>());
    const [workerTick, setWorkerTick] = useState(0);

    // Cancel any pending retry-wake timer on unmount.
    useEffect(
        () => () => {
            if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        },
        []
    );

    // Prune long-finished jobs once on mount so the persisted store stays bounded
    // even for users who never enqueue new jobs.
    useEffect(() => {
        if (!enabled) return;
        void pendingContractSyncStore.set.pruneDoneJobs().catch(error => {
            log.error('Failed to prune pending contract sync jobs', error);
        });
    }, [enabled]);

    useEffect(() => {
        if (!enabled || !activeDid || processingJobIdRef.current) return;

        const pendingJobs = Object.values(jobs)
            .filter(
                job =>
                    (job.profileDid === activeDid ||
                        (job.kind === 'credential' && job.profileDid === activeKeyDid)) &&
                    job.status !== 'done' &&
                    job.retryCount < MAX_JOB_RETRIES
            )
            .sort((a, b) => a.createdAt - b.createdAt);

        const currentTime = Date.now();
        for (const [id, retryAt] of unavailableLocksRef.current) {
            if (!jobs[id] || retryAt <= currentTime) unavailableLocksRef.current.delete(id);
        }
        const nextJob = pendingJobs.find(
            job => isJobReadyToProcess(job, currentTime) && !unavailableLocksRef.current.has(job.id)
        );

        // No job is ready right now. If some job is waiting out its retry
        // backoff, schedule a single wake-up for when the soonest one becomes
        // eligible instead of busy-looping the effect.
        if (!nextJob) {
            const soonestRetryAt = pendingJobs.reduce<number | null>((soonest, job) => {
                const retryAt = Math.max(
                    getNextRetryAt(job),
                    unavailableLocksRef.current.get(job.id) ?? 0
                );
                if (retryAt <= 0) return soonest;
                return soonest === null ? retryAt : Math.min(soonest, retryAt);
            }, null);

            if (soonestRetryAt !== null) {
                if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
                const delay = Math.max(0, soonestRetryAt - Date.now());
                retryTimerRef.current = setTimeout(() => {
                    retryTimerRef.current = null;
                    setWorkerTick(tick => tick + 1);
                }, delay);
            }

            return;
        }

        processingJobIdRef.current = nextJob.id;
        log.info('Selected pending contract sync job', {
            contractUri: nextJob.contractUri,
            termsUri: nextJob.termsUri,
            ownerDid: nextJob.ownerDid,
            status: nextJob.status,
            retryCount: nextJob.retryCount,
            totalCredentials: nextJob.totalCredentials,
            completedCredentials: nextJob.completedCredentials,
            failedCredentials: nextJob.failedCredentials,
        });

        let shouldWake = true;
        let leaseHeartbeat: ReturnType<typeof setInterval> | undefined;
        const processJob = async (id: string): Promise<void> => {
            let attemptId: string | undefined;
            let job = nextJob;
            let leaseLost = false;
            let attemptWalletDid: string | undefined;
            const assertAttemptActive = (): void => {
                const currentJob = pendingContractSyncStore.get.jobs()[job.id];
                const currentDid =
                    switchedProfileStore.get.switchedDid() ?? walletStore.get.wallet()?.id.did();
                if (
                    leaseLost ||
                    currentJob?.processingAttemptId !== attemptId ||
                    (currentJob.processingLeaseUntil ?? 0) <= Date.now() ||
                    currentDid !== attemptWalletDid
                ) {
                    leaseLost = true;
                    throw new Error('Background delivery attempt no longer owns this job');
                }
            };
            try {
                const wallet = await initWallet();
                const currentDid =
                    switchedProfileStore.get.switchedDid() ?? walletStore.get.wallet()?.id.did();
                const walletDid = wallet.id.did();
                const isSameWalletCredential =
                    job.kind === 'credential' &&
                    !switchedProfileStore.get.switchedDid() &&
                    job.profileDid === wallet.id.did('key');
                // A stable key DID also owns uploads queued before network identity resolved.
                if (
                    (job.profileDid !== walletDid && !isSameWalletCredential) ||
                    currentDid !== walletDid
                ) {
                    shouldWake =
                        currentDid !== activeDid || walletStore.get.wallet() !== activeWallet;
                    return;
                }
                const claimed = await pendingContractSyncStore.set.claimJob(id);
                if (!claimed) {
                    await hydratePendingContractSyncJobs();
                    return;
                }
                job = claimed;
                attemptId = claimed.processingAttemptId!;
                attemptWalletDid = walletDid;
                leaseHeartbeat = setInterval(() => {
                    void pendingContractSyncStore.set
                        .renewProcessingLease(job.id, attemptId!)
                        .then(renewed => {
                            if (!renewed) {
                                leaseLost = true;
                                log.error('Pending contract sync attempt lost its lease', {
                                    contractUri: job.contractUri,
                                    termsUri: job.termsUri,
                                });
                            }
                        })
                        .catch(error => {
                            leaseLost = true;
                            log.error('Failed to renew pending contract sync lease', error);
                        });
                }, 20_000);

                await queryClient.invalidateQueries({
                    queryKey: ['useConsentedContracts'],
                    refetchType: 'none',
                });
                if (job.kind === 'credential') {
                    if (job.acceptedField) {
                        assertAttemptActive();
                        await indexAcceptedField(wallet, {
                            ...job,
                            acceptedField: job.acceptedField,
                        });
                    }
                    const source = job.record;
                    const records = job.category.startsWith('VerifiableData:')
                        ? await wallet.invoke.learnCloudGetIndexRecordForUpdate(source.id)
                        : await wallet.index.LearnCloud.get({ id: source.id });
                    if (job.category.startsWith('VerifiableData:') && records.length > 1)
                        throw new Error('Ambiguous profile field index record.');
                    const current = records.find(record => record.uri === source.uri);
                    // Recategorization changes which consent applies; never replay the old grant.
                    if (!current || current.category !== job.category) {
                        await pendingContractSyncStore.set.markDone(job.id, attemptId);
                        return;
                    }
                    await pendingContractSyncStore.set.setTotals(job.id, 1, attemptId);
                    assertAttemptActive();
                    await syncCredentialToContracts(
                        { record: job.record, category: job.category },
                        wallet,
                        new Set(job.syncedTermsUris ?? []),
                        {
                            beforeSync: assertAttemptActive,
                            onTermsSynced: termsUri =>
                                pendingContractSyncStore.set.recordTermsSynced(
                                    job.id,
                                    termsUri,
                                    attemptId
                                ),
                            onContractsFailed: contractUris =>
                                pendingContractSyncStore.set.setFailedContractUris(
                                    job.id,
                                    contractUris,
                                    attemptId
                                ),
                        }
                    );
                    await pendingContractSyncStore.set.recordCredentialProcessed(job.id, attemptId);
                    // Credential jobs count source records; contract jobs below count audience copies.
                    await pendingContractSyncStore.set.recordCredentialSynced(
                        job.id,
                        job.category,
                        job.record.uri,
                        attemptId
                    );
                    await pendingContractSyncStore.set.markDone(job.id, attemptId);
                    return;
                }
                log.info('Loaded wallet for contract sync job', {
                    contractUri: job.contractUri,
                    termsUri: job.termsUri,
                });
                const contracts = await getOrFetchConsentedContracts(queryClient, wallet);
                const consentedContract = contracts.find(
                    contract =>
                        contract.uri === job.termsUri &&
                        contract.contract.uri === job.contractUri &&
                        contract.contract.owner.did === job.ownerDid
                );

                if (!consentedContract) {
                    log.error('Consented contract terms were not found for background sync', {
                        contractUri: job.contractUri,
                        termsUri: job.termsUri,
                        ownerDid: job.ownerDid,
                    });
                    throw new Error('Consented contract terms were not found for background sync');
                }

                if (consentedContract.status !== 'live')
                    throw new Error('Sharing is no longer active.');
                const audience = await loadContractAudience(wallet, consentedContract.contract.uri);
                const categoryEntries = Object.entries(
                    consentedContract.terms.read?.credentials?.categories ?? {}
                ).filter(([, categoryConfig]) => isCategoryEligibleForSync(categoryConfig));
                log.info('Resolved contract sync categories', {
                    contractUri: job.contractUri,
                    termsUri: job.termsUri,
                    categoryCount: categoryEntries.length,
                    categories: categoryEntries.map(([categoryName]) => categoryName),
                });

                const taskGroups = await Promise.all(
                    categoryEntries.map(async ([categoryName]) => {
                        const credentialCategory =
                            contractCategoryNameToCategoryMetadata(categoryName)?.credentialType ??
                            categoryName;
                        const records = categoryName.startsWith('VerifiableData:')
                            ? await wallet.invoke.learnCloudGetIndexRecordForUpdate(
                                  getVerifiableDataIndexId(categoryName)
                              )
                            : await wallet.index.LearnCloud.get({ category: credentialCategory });
                        if (categoryName.startsWith('VerifiableData:') && records.length > 1)
                            throw new Error('Ambiguous profile field index record.');
                        log.info('Loaded contract sync credentials for category', {
                            contractUri: job.contractUri,
                            termsUri: job.termsUri,
                            category: categoryName,
                            credentialCategory,
                            credentialCount: records.length,
                        });

                        return records.map((record): SyncCredentialTask => ({
                            categoryName,
                            credentialCategory,
                            sourceUri: record.uri,
                        }));
                    })
                );

                const tasks = taskGroups.flat();
                await pendingContractSyncStore.set.setTotals(job.id, tasks.length, attemptId);
                log.info('Prepared contract sync tasks', {
                    contractUri: job.contractUri,
                    termsUri: job.termsUri,
                    taskCount: tasks.length,
                });

                const sharedUrisByCategory: Record<string, string[]> = {
                    // Re-materialize resumed jobs for the current audience; old URIs may target removed recipients.
                };
                const fieldGenerations: Record<string, string> = {};

                await runWithConcurrency(
                    tasks,
                    MAX_CONCURRENT_CREDENTIAL_SYNCS,
                    async ({ categoryName, credentialCategory, sourceUri }) => {
                        try {
                            log.info('Starting contract sync credential materialization', {
                                contractUri: job.contractUri,
                                termsUri: job.termsUri,
                                category: categoryName,
                                credentialCategory,
                                sourceUri,
                                processedCredentials:
                                    pendingContractSyncStore.get.jobs()[job.id]
                                        ?.processedCredentials,
                                failedCredentials:
                                    pendingContractSyncStore.get.jobs()[job.id]?.failedCredentials,
                            });

                            assertAttemptActive();
                            const sharedUri = await getOrCreateSharedUriForWallet(
                                wallet,
                                audience.recipients,
                                queryClient,
                                sourceUri,
                                credentialCategory
                            );

                            if (!sharedUri) {
                                throw new Error('No shared URI was returned');
                            }

                            if (categoryName.startsWith('VerifiableData:'))
                                fieldGenerations[categoryName] =
                                    await getProfileFieldGenerationForUri(
                                        wallet,
                                        sourceUri,
                                        categoryName
                                    );

                            sharedUrisByCategory[categoryName] = [
                                ...new Set([
                                    ...(sharedUrisByCategory[categoryName] ?? []),
                                    sharedUri,
                                ]),
                            ];

                            await pendingContractSyncStore.set.recordCredentialSynced(
                                job.id,
                                categoryName,
                                sharedUri,
                                attemptId
                            );
                            log.info('Contract sync credential materialized', {
                                contractUri: job.contractUri,
                                termsUri: job.termsUri,
                                category: categoryName,
                                credentialCategory,
                                sourceUri,
                                sharedUri,
                            });
                        } catch (error) {
                            const message = error instanceof Error ? error.message : String(error);
                            await pendingContractSyncStore.set.recordCredentialFailed(
                                job.id,
                                message,
                                attemptId
                            );
                            log.error('Contract sync credential failed', error, {
                                contractUri: job.contractUri,
                                termsUri: job.termsUri,
                                category: categoryName,
                                credentialCategory,
                                sourceUri,
                            });
                        } finally {
                            await pendingContractSyncStore.set.recordCredentialProcessed(
                                job.id,
                                attemptId
                            );
                        }
                    }
                );

                const categoriesToSync = Object.fromEntries(
                    Object.entries(sharedUrisByCategory)
                        .map(([category, uris]): [string, string[]] => [
                            category,
                            [...new Set(uris)],
                        ])
                        .filter(([, uris]) => uris.length > 0)
                ) as Record<string, string[]>;

                if (Object.keys(categoriesToSync).length > 0) {
                    log.info('Syncing contract terms to contract', {
                        contractUri: job.contractUri,
                        termsUri: job.termsUri,
                        categoryCount: Object.keys(categoriesToSync).length,
                        credentialCount: Object.values(categoriesToSync).reduce(
                            (total: number, uris: string[]) => total + uris.length,
                            0
                        ),
                    });
                    assertAttemptActive();
                    await wallet.invoke.syncCredentialsToContract(
                        job.termsUri,
                        categoriesToSync,
                        audience.audienceVersion,
                        true,
                        ...(Object.keys(fieldGenerations).length
                            ? ([fieldGenerations] as const)
                            : ([] as const))
                    );
                    queryClient.invalidateQueries({
                        queryKey: ['useTermsTransactions', job.termsUri],
                    });
                    log.info('Contract sync terms updated', {
                        contractUri: job.contractUri,
                        termsUri: job.termsUri,
                        categoryCount: Object.keys(categoriesToSync).length,
                        credentialCount: Object.values(categoriesToSync).reduce(
                            (total: number, uris: string[]) => total + uris.length,
                            0
                        ),
                    });
                }

                const latestJob = pendingContractSyncStore.get.jobs()[job.id];
                if (latestJob?.failedCredentials && latestJob.failedCredentials > 0) {
                    log.error('Contract sync completed with credential failures', {
                        contractUri: job.contractUri,
                        termsUri: job.termsUri,
                        failedCredentials: latestJob.failedCredentials,
                    });
                    throw new Error(
                        `Background sync completed with ${latestJob.failedCredentials} failed credential(s)`
                    );
                }

                await pendingContractSyncStore.set.markDone(job.id, attemptId);
                log.info('Contract sync job completed', {
                    contractUri: job.contractUri,
                    termsUri: job.termsUri,
                    credentialCount: tasks.length,
                });
            } catch (error) {
                if (leaseLost) return;
                const message = error instanceof Error ? error.message : String(error);
                const failedAttempt =
                    attemptId ??
                    (await pendingContractSyncStore.set.claimJob(job.id))?.processingAttemptId;
                if (failedAttempt) {
                    await pendingContractSyncStore.set.markError(job.id, message, failedAttempt);
                }
                log.error('Contract sync job failed', error, {
                    contractUri: job.contractUri,
                    termsUri: job.termsUri,
                    ownerDid: job.ownerDid,
                    retryCount: job.retryCount,
                });
            }
        };

        const runWithJobLock = async (): Promise<void> => {
            if (typeof navigator === 'undefined' || !navigator.locks) {
                // IndexedDB claim + fenced attempt updates are the fallback on platforms without Web Locks.
                await processJob(nextJob.id);
                return;
            }
            await navigator.locks.request(
                `learn-card-pending-contract-sync:${nextJob.id}`,
                { mode: 'exclusive', ifAvailable: true },
                async lock => {
                    if (!lock) {
                        unavailableLocksRef.current.set(
                            nextJob.id,
                            Date.now() + LOCK_RETRY_DELAY_MS
                        );
                        return;
                    }
                    unavailableLocksRef.current.delete(nextJob.id);
                    await processJob(nextJob.id);
                }
            );
        };

        runWithJobLock()
            .catch(error => {
                shouldWake = false;
                log.error('Failed to process pending contract sync job', error);
            })
            .finally(() => {
                clearInterval(leaseHeartbeat);
                processingJobIdRef.current = null;
                if (shouldWake) setWorkerTick(tick => tick + 1);
            });
    }, [
        enabled,
        activeDid,
        activeKeyDid,
        activeWallet,
        initWallet,
        syncCredentialToContracts,
        jobs,
        queryClient,
        workerTick,
    ]);
};
