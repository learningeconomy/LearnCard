import { updateProfileFieldIndex } from './profileFieldIndex';
import { getProfileFieldGenerationForUri } from './profileFieldGeneration';
import { ConsentFlowTerms } from '@learncard/types';
import { InfiniteData, QueryClient, useQueryClient } from '@tanstack/react-query';
import { switchedProfileStore, useWallet } from 'learn-card-base';
import { LCR } from 'learn-card-base/types/credential-records';
import { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import { cloneDeep } from 'lodash';
import { getVerifiableDataIndexId } from './createVerifiableDataCredential';
import { getLogger } from '../logging/logger';

const log = getLogger('use-shared-uris-in-terms');

type CredentialListPage = {
    records: LCR[];
    hasMore: boolean;
    cursor?: string;
};

const MAX_LEARN_CLOUD_PAGE_ITERATIONS = 1000;

type SharedUriResolution = {
    sharedUri: string | false;
    status: 'reused' | 'created' | 'missing';
};

type CredentialListQueryKey = ['useGetCredentialList', string, string, string];

const getCredentialListQueryKey = (category: string, readerDid: string): CredentialListQueryKey => [
    'useGetCredentialList',
    switchedProfileStore.get.switchedDid() ?? '',
    category,
    readerDid,
];

export type ConsentDataAudience = string | string[];

const getRecipientsForOwnerDid = (contractOwnerDid: string): string[] => {
    const isSmartResume =
        contractOwnerDid === 'did:web:network.learncard.com:users:smart-resume-integration' ||
        contractOwnerDid === 'did:web:localhost%3A4000:users:in-service' ||
        contractOwnerDid === 'did:web:localhost%3A4000:users:smart-resume' ||
        contractOwnerDid === 'did:web:localhost%3A4000:users:smart-resume-test';

    const recipients = [contractOwnerDid];
    if (isSmartResume) {
        recipients.push('did:web:network.learncard.com');
        recipients.push('did:web:localhost%3A4000');
    }

    return recipients;
};

/** Cache ciphertext by its entire effective audience; never by a single recipient. */
export const getConsentAudienceRecipients = (audience: ConsentDataAudience): string[] =>
    [
        ...new Set(
            (typeof audience === 'string' ? [audience] : audience).flatMap(getRecipientsForOwnerDid)
        ),
    ].sort();
export const getConsentAudienceCacheKey = (audience: ConsentDataAudience): string =>
    `audience:${JSON.stringify(getConsentAudienceRecipients(audience))}`;

/** Bind field copies to both their original answer and their effective audience. */
export const getProfileFieldAudienceCacheKey = (audience: ConsentDataAudience, uri: string) =>
    `audience:${JSON.stringify([uri, getConsentAudienceRecipients(audience)])}`;

const syncCachedCategoryRecords = (
    queryClient: QueryClient,
    queryKey: CredentialListQueryKey,
    records: LCR[]
): void => {
    const recordMap = new Map(records.map(record => [record.id, record]));

    queryClient.setQueriesData<InfiniteData<CredentialListPage, string>>({ queryKey }, oldData =>
        Array.isArray(oldData?.pages)
            ? {
                  ...oldData,
                  pages: oldData.pages.map(oldPage => ({
                      ...oldPage,
                      records: oldPage.records.map(oldRecord => {
                          const updatedRecord = recordMap.get(oldRecord.id);
                          return updatedRecord ?? oldRecord;
                      }),
                  })),
              }
            : oldData
    );
};

const loadCategoryRecordsForWallet = async (
    wallet: BespokeLearnCard,
    category: string
): Promise<{ records: LCR[]; pageCount: number }> => {
    if (category.startsWith('VerifiableData:')) {
        // A category page can be stale even after a successful CAS: an older
        // cache-miss read may have filled it after the write invalidated it.
        const records = (await wallet.invoke.learnCloudGetIndexRecordForUpdate(
            getVerifiableDataIndexId(category)
        )) as LCR[];
        if (records.length > 1) throw new Error('Ambiguous profile field index record.');
        return { records, pageCount: records.length ? 1 : 0 };
    }
    const getPage = wallet.index.LearnCloud.getPage;

    if (!getPage) {
        const records = ((await wallet.index.LearnCloud.get({ category })) ?? []) as LCR[];
        return { records, pageCount: records.length > 0 ? 1 : 0 };
    }

    const records: LCR[] = [];
    let cursor: string | undefined = undefined;
    let pageCount = 0;
    const seenCursors = new Set<string>();

    while (pageCount < MAX_LEARN_CLOUD_PAGE_ITERATIONS) {
        const page = (await getPage({ category }, { cursor, limit: 100 })) as
            CredentialListPage | undefined;

        pageCount += 1;

        if (!page) {
            break;
        }

        records.push(...(page.records ?? []));

        if (!page.hasMore || !page.cursor) {
            break;
        }

        if (seenCursors.has(page.cursor) || page.cursor === cursor) {
            break;
        }

        seenCursors.add(page.cursor);

        cursor = page.cursor;
    }

    return { records, pageCount };
};

const getOrCreateSharedUriFromCategoryRecords = async (
    wallet: BespokeLearnCard,
    contractOwnerDid: ConsentDataAudience,
    credUri: string,
    records: LCR[],
    category: string
): Promise<SharedUriResolution> => {
    const mainRecord = records.find(
        record =>
            record.uri === credUri ||
            Object.values(record.sharedUris ?? {}).some(uris => uris.includes(credUri))
    );

    if (mainRecord) {
        const isField = category.startsWith('VerifiableData:');
        if (isField && mainRecord.id !== getVerifiableDataIndexId(category)) {
            return { sharedUri: false, status: 'missing' };
        }
        // Legacy owner-keyed copies are safe only when their complete effective
        // audience (including SmartResume servers) matches the current audience.
        const audienceKey = isField
            ? getProfileFieldAudienceCacheKey(contractOwnerDid, mainRecord.uri)
            : getConsentAudienceCacheKey(contractOwnerDid);
        const legacyOwnerKey =
            !isField &&
            Object.keys(mainRecord.sharedUris ?? {}).find(
                key =>
                    !key.startsWith('audience:') && getConsentAudienceCacheKey(key) === audienceKey
            );
        const existingSharedUris =
            mainRecord.sharedUris?.[audienceKey] ??
            (legacyOwnerKey ? mainRecord.sharedUris?.[legacyOwnerKey] : undefined);
        const cachedUri = existingSharedUris?.at(-1);
        if (cachedUri && !isField) return { sharedUri: cachedUri, status: 'reused' };

        const vc = await wallet.read.get(mainRecord.uri);
        if (!vc) {
            return { sharedUri: false, status: 'missing' };
        }

        if (isField) {
            const subject = vc.credentialSubject;
            const fieldName = category.split(':').at(-1)!;
            if (
                Array.isArray(subject) ||
                subject?.dataKey !== category ||
                typeof subject.dataPayload?.[fieldName] !== 'string' ||
                Object.keys(subject.dataPayload).length !== 1
            ) {
                return { sharedUri: false, status: 'missing' };
            }
        }

        if (cachedUri) return { sharedUri: cachedUri, status: 'reused' };

        const newUri = await wallet.store.LearnCloud.uploadEncrypted?.(vc, {
            recipients: getConsentAudienceRecipients(contractOwnerDid),
        });

        if (!newUri) {
            return { sharedUri: false, status: 'missing' };
        }

        if (isField) {
            const current = await updateProfileFieldIndex(wallet, mainRecord.id, latest => {
                if (latest?.uri !== mainRecord.uri || latest.sharedUris?.[audienceKey]?.length)
                    return;
                return { ...latest, sharedUris: { ...latest.sharedUris, [audienceKey]: [newUri] } };
            });
            const sharedUri =
                current?.uri === mainRecord.uri && current.sharedUris?.[audienceKey]?.at(-1);
            if (!sharedUri) return { sharedUri: false, status: 'missing' };
            mainRecord.sharedUris = current.sharedUris;
            return { sharedUri, status: sharedUri === newUri ? 'created' : 'reused' };
        }

        const newSharedUris = mainRecord.sharedUris
            ? { ...mainRecord.sharedUris, [audienceKey]: [newUri] }
            : { [audienceKey]: [newUri] };

        await wallet.index.LearnCloud.update(mainRecord.id, {
            sharedUris: newSharedUris,
        });

        mainRecord.sharedUris = newSharedUris;

        return { sharedUri: newUri, status: 'created' };
    }

    return { sharedUri: false, status: 'missing' };
};

/**
 * In-flight shared URI creations, keyed by profile, credential, and full data audience.
 * Concurrent callers (e.g. the background contract sync worker and lazy
 * materialization in getCredentialById) await the same promise instead of
 * each uploading a shared URI, which would orphan all but the last one.
 */
const inFlightSharedUriCreations = new Map<string, Promise<string | false>>();
// Serialize index updates for the same source credential across different audiences.
const inFlightCredentialCreations = new Map<string, Promise<string | false>>();

export const getOrCreateSharedUriForWallet = async (
    wallet: BespokeLearnCard,
    contractOwnerDid: ConsentDataAudience,
    queryClient: QueryClient,
    credUri: string,
    category: string
): Promise<string | false> => {
    const didWeb = wallet.id.did();
    const credentialKey = JSON.stringify([didWeb, category, credUri]);
    const inFlightKey = JSON.stringify([
        didWeb,
        category,
        credUri,
        getConsentAudienceCacheKey(contractOwnerDid),
    ]);
    const inFlight = inFlightSharedUriCreations.get(inFlightKey);
    if (inFlight) return inFlight;

    const previous = inFlightCredentialCreations.get(credentialKey);
    const creation = Promise.resolve(previous)
        .catch(() => undefined)
        .then(() =>
            createSharedUriForWallet(wallet, contractOwnerDid, queryClient, credUri, category)
        )
        .finally(() => {
            inFlightSharedUriCreations.delete(inFlightKey);
            if (inFlightCredentialCreations.get(credentialKey) === creation)
                inFlightCredentialCreations.delete(credentialKey);
        });

    inFlightCredentialCreations.set(credentialKey, creation);
    inFlightSharedUriCreations.set(inFlightKey, creation);

    return creation;
};

const createSharedUriForWallet = async (
    wallet: BespokeLearnCard,
    contractOwnerDid: ConsentDataAudience,
    queryClient: QueryClient,
    credUri: string,
    category: string
): Promise<string | false> => {
    const queryKey = getCredentialListQueryKey(category, wallet.id.did());
    const cache = queryClient.getQueryData<InfiniteData<CredentialListPage, string>>(queryKey);
    const cachedRecords = Array.isArray(cache?.pages)
        ? cache.pages.flatMap(page => page?.records ?? [])
        : [];

    if (!category.startsWith('VerifiableData:') && cachedRecords.length > 0) {
        const cachedResult = await getOrCreateSharedUriFromCategoryRecords(
            wallet,
            contractOwnerDid,
            credUri,
            cachedRecords,
            category
        );

        if (cachedResult.status !== 'missing') {
            syncCachedCategoryRecords(queryClient, queryKey, cachedRecords);
            return cachedResult.sharedUri;
        }
    }

    const { records } = await loadCategoryRecordsForWallet(wallet, category);
    const result = await getOrCreateSharedUriFromCategoryRecords(
        wallet,
        contractOwnerDid,
        credUri,
        records,
        category
    );

    syncCachedCategoryRecords(queryClient, queryKey, records);
    return result.sharedUri;
};

export const getTermsWithSharedUrisForWallet = async (
    wallet: BespokeLearnCard,
    contractOwnerDid: ConsentDataAudience,
    queryClient: QueryClient,
    _terms: {
        terms: ConsentFlowTerms;
        expiresAt?: string;
        oneTime?: boolean;
    },
    shareAllCategories: readonly string[] = []
) => {
    const terms = cloneDeep(_terms);
    const categories = Object.keys(terms.terms.read.credentials.categories);
    const explicitlyFullCategories = new Set(shareAllCategories);
    const totalCredentialUris = categories.reduce(
        (count, category) =>
            count + (terms.terms.read.credentials.categories[category].shared?.length ?? 0),
        0
    );

    log.debug('Preparing shared URIs for consent terms', {
        categoryCount: categories.length,
        totalCredentialUris,
    });

    for (const category of categories) {
        const queryKey = getCredentialListQueryKey(category, wallet.id.did());
        const categoryGrant = terms.terms.read.credentials.categories[category];
        if (terms.terms.read.credentials.sharing === false || categoryGrant.sharing === false) {
            categoryGrant.shared = [];
            continue;
        }
        const materializeAll =
            !category.startsWith('VerifiableData:') &&
            explicitlyFullCategories.has(category) &&
            categoryGrant.shareAll === true;
        const requestedCredUris = materializeAll
            ? undefined
            : Array.from(new Set(categoryGrant.shared ?? []));

        if (requestedCredUris?.length === 0) {
            categoryGrant.shared = [];
            continue;
        }

        const { records, pageCount } = await loadCategoryRecordsForWallet(wallet, category);
        const urisToMaterialize =
            requestedCredUris ?? Array.from(new Set(records.map(record => record.uri)));
        let reusedCount = 0;
        let createdCount = 0;
        let missingCount = 0;
        const newCredUris: string[] = [];

        for (const credUri of urisToMaterialize) {
            const result = await getOrCreateSharedUriFromCategoryRecords(
                wallet,
                contractOwnerDid,
                credUri,
                records,
                category
            );

            if (result.status === 'reused' && result.sharedUri) {
                reusedCount += 1;
                newCredUris.push(result.sharedUri);
            } else if (result.status === 'created' && result.sharedUri) {
                createdCount += 1;
                newCredUris.push(result.sharedUri);
            } else {
                missingCount += 1;
            }
        }

        if (category.startsWith('VerifiableData:') && missingCount > 0) {
            throw new Error('A reviewed profile field could not be prepared for sharing.');
        }
        if (category.startsWith('VerifiableData:') && urisToMaterialize.length === 1) {
            const source = records.find(
                record =>
                    record.uri === urisToMaterialize[0] ||
                    Object.values(record.sharedUris ?? {}).some(uris =>
                        uris.includes(urisToMaterialize[0]!)
                    )
            );
            if (!source)
                throw new Error('A reviewed profile field could not be prepared for sharing.');
            categoryGrant.fieldGeneration = await getProfileFieldGenerationForUri(
                wallet,
                source.uri,
                category
            );
        }
        syncCachedCategoryRecords(queryClient, queryKey, records);
        terms.terms.read.credentials.categories[category].shared = newCredUris;

        log.debug('Prepared shared URIs for category', {
            category,
            requestedCount: urisToMaterialize.length,
            matchedRecordCount: records.length,
            pageCount,
            reusedCount,
            createdCount,
            missingCount,
        });
    }

    return terms;
};

export const useSharedUrisInTerms = (contractOwnerDid: ConsentDataAudience) => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();

    return {
        getTermsWithSharedUris: async (_terms: {
            terms: ConsentFlowTerms;
            expiresAt?: string;
            oneTime?: boolean;
        }) => {
            const wallet = await initWallet();
            return getTermsWithSharedUrisForWallet(wallet, contractOwnerDid, queryClient, _terms);
        },
    };
};
