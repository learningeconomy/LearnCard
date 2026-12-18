import {
    useQuery,
    useQueries,
    useQueryClient,
    useMutation,
    useInfiniteQuery,
    UseQueryResult,
    type QueryClient,
} from '@tanstack/react-query';
import { dropMalformedInfiniteCacheEntry } from '../infiniteQueryGuard';
import {
    BoostAndVCType,
    CredentialCategoryEnum,
    useWallet,
    switchedProfileStore,
} from 'learn-card-base';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { walletStore } from 'learn-card-base/stores/walletStore';
import { useAuthGateState } from 'learn-card-base/auth-status/useAuthGateState';
import { hasNetworkProfile, isAuthSettled } from 'learn-card-base/auth-status/authStatus';
import {
    Boost,
    BoostRecipientInfo,
    LCNProfile,
    LCNVisibleProfile,
    LCNProfileConnectionStatusEnum,
    AppStoreListing,
    SentCredentialInfo,
    VC,
    PaginationOptionsType,
    PaginatedLCNProfiles,
    BoostPermissions,
    LCNIntegration,
} from '@learncard/types';
import { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import { CREDENTIAL_CATEGORIES } from 'learn-card-base/types/credentials';
import { LCR } from 'learn-card-base/types/credential-records';
import { useIsLoggedIn, useCurrentUser } from 'learn-card-base';
import { getBespokeLearnCard } from 'learn-card-base/helpers/walletHelpers';
import { getAnonymousNetworkClient } from 'learn-card-base/helpers/anonymousNetworkClient';
import { SELF_ASSIGNED_SKILLS_BOOST_NAME } from 'learn-card-base/helpers/credentialHelpers';
import { getLogger } from '../../logging/logger';
const log = getLogger('queries');

type QueriedProfile = LCNProfile | LCNVisibleProfile;

/** ===============================
 *      BOOST QUERIES
 *  =============================== */

/**
 * Gets all boosts from the wallet and (optionally) filters them by category.
 */
export const getBoosts = async (
    wallet: BespokeLearnCard,
    category?: CredentialCategoryEnum
): Promise<Boost[]> => {
    const baseQuery = category ? { category } : undefined;

    const normalizedQuery = (() => {
        if (!baseQuery) return undefined;

        if (category === CredentialCategoryEnum.learningHistory) {
            return {
                $or: [
                    { category: CredentialCategoryEnum.learningHistory },
                    { category: CredentialCategoryEnum.course },
                ],
            };
        }

        if (category === CredentialCategoryEnum.workHistory) {
            return {
                $or: [
                    { category: CredentialCategoryEnum.workHistory },
                    { category: CredentialCategoryEnum.job },
                ],
            };
        }

        return baseQuery;
    })();

    const paginated = await wallet.invoke.getPaginatedBoosts({
        limit: 1000,
        query: normalizedQuery,
    });

    return paginated?.records ?? [];
};

/**
 * Query: Get boosts for (optionally) a specific category.
 */
export const useGetBoosts = (category?: CredentialCategoryEnum) => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    return useQuery({
        queryKey: ['boosts', switchedDid ?? '', category],
        queryFn: async () => {
            const wallet = await initWallet();
            return getBoosts(wallet, category);
        },
    });
};

/**
 * Query: Get a specific boost by its URI.
 */
export const useGetBoost = (uri: string) => {
    const { initWallet } = useWallet();
    return useQuery({
        queryKey: ['useGetBoost', uri],
        queryFn: async () => {
            const wallet = await initWallet();
            return wallet.invoke.getBoost(uri);
        },
        enabled: !!uri,
    });
};

export const useGetSelfAssignedSkillsBoost = () => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();

    return useQuery({
        queryKey: ['selfAssignedSkillsBoost', switchedDid ?? ''],
        queryFn: async () => {
            const wallet = await initWallet();
            const result = await wallet.invoke.getPaginatedBoosts({
                limit: 1,
                query: {
                    // category: CredentialCategoryEnum.selfAssignedSkills,
                    name: SELF_ASSIGNED_SKILLS_BOOST_NAME,
                },
            });

            const records = result?.records ?? [];
            return records.length > 0 ? records[records.length - 1] : null;
        },
    });
};

export const useGetSelfAssignedSkillsCredential = () => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();

    const { data: boost } = useGetSelfAssignedSkillsBoost();

    return useQuery<{ uri: string; record: LCR; credential: VC | undefined } | null>({
        queryKey: ['selfAssignedSkillsCredential', switchedDid ?? ''],
        queryFn: async () => {
            const wallet = await initWallet();

            if (!boost?.uri) return null;

            const credentialRecords = await wallet.index.all.get<LCR>({ boostUri: boost.uri });
            const credentialRecord =
                credentialRecords.length > 0
                    ? credentialRecords[credentialRecords.length - 1]
                    : undefined;

            if (!credentialRecord?.uri) return null;

            return {
                uri: credentialRecord.uri,
                record: credentialRecord,
                credential: (await wallet.read.get(credentialRecord.uri)) as VC | undefined,
            };
        },
    });
};

/**
 * Query: Get aligned skills (with proficiencyLevel) for a specific boost by its URI.
 */
export const useGetBoostSkills = (uri?: string) => {
    const { initWallet } = useWallet();
    return useQuery({
        queryKey: ['useGetBoostSkills', uri ?? ''],
        queryFn: async () => {
            const wallet = await initWallet();
            if (!uri) return [];
            return wallet.invoke.getBoostSkills(uri);
        },
        enabled: !!uri,
    });
};

/**
 * Query: Get multiple boosts by their URIs.
 * Uses useQueries to fetch multiple boosts in parallel while respecting Rules of Hooks.
 */
export const useGetMultipleBoosts = (uris: string[]) => {
    const { initWallet } = useWallet();
    return useQueries({
        queries: uris.map(uri => ({
            queryKey: ['useGetBoost', uri],
            queryFn: async () => {
                try {
                    const wallet = await initWallet();
                    const boost = await wallet.invoke.getBoost(uri);
                    return boost;
                } catch (error: any) {
                    throw error;
                }
            },
            enabled: !!uri,
        })),
    });
};

/**
 * Prefetch boosts for a given category. (The results will be cached.)
 */
export const prefetchBoosts = async (
    wallet: BespokeLearnCard,
    queryClient: ReturnType<typeof useQueryClient>,
    category?: CredentialCategoryEnum
) => {
    return queryClient.fetchQuery({
        queryKey: ['boosts', category],
        queryFn: () => getBoosts(wallet, category),
    });
};

/**
 * Query: Resolve a boost’s associated credential.
 */
export const useResolveBoost = (uri: string | undefined, enabled = true) => {
    const { initWallet } = useWallet();
    return useQuery<VC | undefined>({
        queryKey: ['useResolveBoost', uri],
        queryFn: async () => {
            if (!uri) throw new Error('Boost URI is required to resolve boost.');
            const wallet = await initWallet();
            const vc = await wallet.invoke.resolveFromLCN(uri);
            if (!vc) throw new Error('Unresolveable boost.');
            return vc as VC | undefined;
        },
        enabled: enabled && Boolean(uri),
    });
};

/**
 * Helper: Merge a credential with boost metadata edits.
 */
export const credentialWithEditsHelper = (credential: VC, boostWithMeta?: Boost): VC => {
    const edits = boostWithMeta?.meta?.edits;

    const achievement = (credential?.credentialSubject as any)?.achievement;
    const boostID = credential?.boostID;
    const display = credential?.display;

    const credentialWithEdits: any = {
        ...credential,
        name: edits?.name ?? credential?.name,
        image: edits?.badgeThumbnail ?? credential?.image,
    };

    const credentialSubject: any = {
        ...credential?.credentialSubject,
    };

    const hasAchievementEdit = typeof edits?.description !== 'undefined';
    if (achievement || hasAchievementEdit) {
        credentialSubject.achievement = {
            ...achievement,
            description: edits?.description ?? achievement?.description,
        };
    }

    if (Object.keys(credentialSubject).length) {
        credentialWithEdits.credentialSubject = credentialSubject;
    }

    const hasBoostIdEdit =
        typeof edits?.accentColor !== 'undefined' ||
        typeof edits?.accentFontColor !== 'undefined' ||
        typeof edits?.idBackgroundImage !== 'undefined' ||
        typeof edits?.dimIdBackgroundImage !== 'undefined' ||
        typeof edits?.fontColor !== 'undefined' ||
        typeof edits?.idBackgroundColor !== 'undefined' ||
        typeof edits?.idDescription !== 'undefined' ||
        typeof edits?.idThumbnail !== 'undefined' ||
        typeof edits?.badgeThumbnail !== 'undefined';

    if (boostID || hasBoostIdEdit) {
        credentialWithEdits.boostID = {
            ...boostID,
            accentColor: edits?.accentColor ?? boostID?.accentColor,
            accentFontColor: edits?.accentFontColor ?? boostID?.accentFontColor,
            backgroundImage: edits?.idBackgroundImage ?? boostID?.backgroundImage,
            dimBackgroundImage: edits?.dimIdBackgroundImage ?? boostID?.dimBackgroundImage,
            fontColor: edits?.fontColor ?? boostID?.fontColor,
            idBackgroundColor: edits?.idBackgroundColor ?? boostID?.idBackgroundColor,
            idDescription: edits?.idDescription ?? boostID?.idDescription,
            idThumbnail: edits?.idThumbnail ?? boostID?.idThumbnail,
            issuerThumbnail: edits?.badgeThumbnail ?? boostID?.issuerThumbnail,
        };
    }

    const hasDisplayEdit =
        typeof edits?.backgroundColor !== 'undefined' ||
        typeof edits?.backgroundImage !== 'undefined' ||
        typeof edits?.fadeBackgroundImage !== 'undefined' ||
        typeof edits?.repeatBackgroundImage !== 'undefined' ||
        Boolean(edits?.emoji?.unified);

    if (display || hasDisplayEdit) {
        credentialWithEdits.display = {
            ...display,
            backgroundColor: edits?.backgroundColor ?? display?.backgroundColor,
            backgroundImage: edits?.backgroundImage ?? display?.backgroundImage,
            fadeBackgroundImage: edits?.fadeBackgroundImage ?? display?.fadeBackgroundImage,
            repeatBackgroundImage: edits?.repeatBackgroundImage ?? display?.repeatBackgroundImage,
            emoji: edits?.emoji?.unified ? edits?.emoji : display?.emoji,
        };
    }

    if (typeof edits?.memberTitles !== 'undefined') {
        credentialWithEdits.familyTitles = edits?.memberTitles;
    }

    return credentialWithEdits;
};

/**
 * Hook: Get a credential enriched with boost edits.
 */
export const useGetCredentialWithEdits = (credential: VC | undefined, boostUri?: string) => {
    const {
        data: boostWithMeta,
        isLoading,
        error,
        isError,
    } = useGetBoost(credential?.boostId || boostUri);

    if (!credential || !(credential?.boostId || boostUri)) {
        return { credentialWithEdits: undefined, isLoading: false };
    }
    const credentialWithEdits = credentialWithEditsHelper(credential, boostWithMeta);
    return { credentialWithEdits, isLoading, isError, error };
};

/**
 * Recipient lists are expensive on brain-service and only change when someone sends,
 * accepts, or revokes a boost. Those paths invalidate via invalidateBoostRecipientQueries,
 * so we don't need to refetch on every mount/focus.
 */
export const BOOST_RECIPIENTS_STALE_TIME = 5 * 60 * 1000;

/**
 * Invalidate every cached recipient list/count for a boost (or for all boosts when no URI
 * is given). Call this after sending, accepting, or revoking a boost.
 */
export const invalidateBoostRecipientQueries = async (
    queryClient: QueryClient,
    boostUri?: string | null
) => {
    const keys = ['boostRecipients', 'useCountBoostRecipients', 'paginatedBoostRecipients'];
    await Promise.all(
        keys.map(key =>
            queryClient.invalidateQueries({ queryKey: boostUri ? [key, boostUri] : [key] })
        )
    );
};

/**
 * Query: Count the number of recipients for a given boost.
 * @param includeUnacceptedBoosts - If true, includes pending (sent but not claimed) credentials. Default: false
 */
export const useCountBoostRecipients = (
    uri: string | undefined,
    enabled = true,
    includeUnacceptedBoosts = false
) => {
    const { initWallet } = useWallet();
    return useQuery<number>({
        queryKey: ['useCountBoostRecipients', uri, includeUnacceptedBoosts],
        queryFn: async () => {
            if (!uri) throw new Error('Boost URI is required.');
            const wallet = await initWallet();
            return wallet.invoke.countBoostRecipients(uri, includeUnacceptedBoosts);
        },
        enabled: enabled && Boolean(uri),
        staleTime: BOOST_RECIPIENTS_STALE_TIME,
        refetchOnWindowFocus: false,
    });
};

/**
 * Query: Resolve multiple boosts via their URIs (using useQueries).
 */
export const useResolveBoosts = (uris?: (string | undefined)[], enabled = true) => {
    const { initWallet } = useWallet();
    const validUris = uris?.filter(Boolean) as string[] | undefined;
    const queries = useQueries({
        queries:
            enabled && validUris
                ? validUris.map(uri => ({
                      queryKey: ['useResolveBoost', uri],
                      queryFn: async (): Promise<VC> => {
                          if (!uri) throw new Error('Boost URI is required.');
                          const wallet = await initWallet();
                          const vc = await wallet.invoke.resolveFromLCN(uri);
                          if (!vc) throw new Error('Unresolveable boost.');
                          return vc as VC;
                      },
                  }))
                : [],
    });
    return queries.map((result, index) => ({ ...result, uri: validUris?.[index] }));
};

/**
 * Query: Get resolved boosts (with boost metadata and associated VC) for a category.
 */
type ResolvedBoost = {
    boost: Boost;
    boostVC: VC;
};

export const useGetResolvedBoostsFromCategory = (category?: CredentialCategoryEnum) => {
    const { initWallet } = useWallet();
    // Optionally, only run if the current user is an LCN user.
    const { data: currentUserIsLCNUser } = useIsCurrentUserLCNUser();
    return useQuery<BoostAndVCType[]>({
        queryKey: ['useGetResolvedBoostsFromCategory', category],
        queryFn: async () => {
            const wallet = await initWallet();
            const boosts = await getBoosts(wallet, category);
            if (!Array.isArray(boosts) || boosts.length === 0) return [];
            const resolvedData = await Promise.all(
                boosts.map(async boost => {
                    const boostVC = await wallet.invoke.resolveFromLCN(boost.uri ?? '');
                    return { boost, boostVC } as ResolvedBoost;
                })
            );
            // Sort by issuance date (newest first)
            return resolvedData.sort((a, b) => {
                const aDate = a.boostVC.issuanceDate || new Date().toISOString();
                const bDate = b.boostVC.issuanceDate || new Date().toISOString();
                return -aDate.localeCompare(bDate);
            });
        },
        enabled: Boolean(currentUserIsLCNUser),
    });
};

/**
 * Query: Get resolved boosts for an array of boosts.
 */
export const useGetResolvedBoosts = (boosts: Boost[]) => {
    const { initWallet } = useWallet();
    return useQuery<BoostAndVCType[]>({
        queryKey: ['resolvedBoost', boosts],
        queryFn: async () => {
            if (!Array.isArray(boosts) || boosts.length === 0) return [];
            const wallet = await initWallet();
            const resolvedData = await Promise.all(
                boosts.map(async boost => {
                    const boostVC = await wallet.invoke.resolveFromLCN(boost.uri);
                    return { boost, boostVC } as ResolvedBoost;
                })
            );
            return resolvedData.sort((a, b) => {
                const aDate = a.boostVC.issuanceDate || new Date().toISOString();
                const bDate = b.boostVC.issuanceDate || new Date().toISOString();
                return -aDate.localeCompare(bDate);
            });
        },
        enabled: !!boosts,
    });
};

/**
 * Hook: Prefetch boosts (and then set categorized data into cache).
 */
export const usePrefetchBoosts = (enabled = true) => {
    const queryClient = useQueryClient();
    const { data } = useGetBoosts();
    if (data) {
        CREDENTIAL_CATEGORIES.forEach(category => {
            const categorizedBoosts = data.filter(boost => {
                if (boost?.category === category) return true;
                if (
                    boost?.category === CredentialCategoryEnum.course &&
                    category === CredentialCategoryEnum.learningHistory
                )
                    return true;
                if (
                    boost?.category === CredentialCategoryEnum.job &&
                    category === CredentialCategoryEnum.workHistory
                )
                    return true;
                return false;
            });
            queryClient.setQueryData(['boosts', category], categorizedBoosts);
        });
    }
    return useResolveBoosts(
        data?.map(boost => boost.uri),
        enabled
    );
};

/**
 * Query: Get boost recipients.
 * @param includeUnacceptedBoosts - If true, includes pending (sent but not claimed) credentials. Default: false
 */
export const useGetBoostRecipients = (
    boostUri: string | null,
    enabled = true,
    includeUnacceptedBoosts = false
) => {
    const { initWallet } = useWallet();
    return useQuery<BoostRecipientInfo[]>({
        queryKey: ['boostRecipients', boostUri, includeUnacceptedBoosts],
        queryFn: async () => {
            if (!boostUri) throw new Error('Boost URI required.');
            const wallet = await initWallet();
            const data = await wallet.invoke.getBoostRecipients(
                boostUri,
                25,
                undefined,
                includeUnacceptedBoosts
            );
            return Array.isArray(data) ? data : [];
        },
        enabled,
        staleTime: BOOST_RECIPIENTS_STALE_TIME,
        refetchOnWindowFocus: false,
    });
};

/**
 * Query: Get paginated boost recipients.
 */
export const useGetPaginatedBoostRecipients = (
    boostUri: string | null,
    initialOptions: PaginationOptionsType = { limit: 10 },
    enabled = true
) => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    const queryKey = ['paginatedBoostRecipients', boostUri, initialOptions] as const;
    dropMalformedInfiniteCacheEntry(queryClient, queryKey, 'paginatedBoostRecipients');
    return useInfiniteQuery({
        queryKey,
        queryFn: async ({ pageParam }) => {
            if (!boostUri) throw new Error('Boost URI required.');
            const wallet = await initWallet();
            const options = { ...initialOptions, cursor: pageParam as string | undefined };
            return wallet.invoke.getPaginatedBoostRecipients(
                boostUri,
                options.limit,
                options.cursor
            );
        },
        initialPageParam: initialOptions.cursor,
        getNextPageParam: lastPage => (lastPage?.hasMore ? lastPage.cursor : undefined),
        enabled: enabled && !!boostUri,
    });
};

/**
 * Query: Get boost permissions.
 */
export const useGetBoostPermissions = (boostUri?: string, profileId?: string) => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    return useQuery<BoostPermissions>({
        queryKey: ['boostPermissions', switchedDid ?? '', boostUri ?? ''],
        queryFn: async () => {
            if (!boostUri) throw new Error('Boost URI required.');
            const wallet = await initWallet();
            return wallet.invoke.getBoostPermissions(boostUri, profileId);
        },
        enabled: Boolean(boostUri),
    });
};

export const useGetBoostAdmins = (boostUri?: string) => {
    const { initWallet } = useWallet();
    return useQuery<PaginatedLCNProfiles>({
        queryKey: ['boostAdmins', boostUri ?? ''],
        queryFn: async () => {
            if (!boostUri) throw new Error('Boost URI required.');
            const wallet = await initWallet();
            return wallet.invoke.getBoostAdmins(boostUri, { limit: 100 });
        },
        enabled: Boolean(boostUri),
    });
};

/** ===============================
 *      CONNECTION QUERIES
 *  =============================== */

/**
 * Query: Get all connections.
 * (Deprecated – consider using paginated queries.)
 */
export const useGetConnections = () => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    return useQuery<LCNVisibleProfile[]>({
        queryKey: ['connections', switchedDid ?? ''],
        queryFn: async () => {
            const wallet = await initWallet();
            const paginated = await wallet.invoke.getPaginatedConnections({ limit: 1000 });
            return paginated?.records ?? [];
        },
    });
};

/**
 * Query: Get paginated connections.
 */
export const useGetPaginatedConnections = (
    initialOptions: PaginationOptionsType = { limit: 10 }
) => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    const switchedDid = switchedProfileStore.use.switchedDid();
    const queryKey = ['paginatedConnections', switchedDid ?? '', initialOptions] as const;
    dropMalformedInfiniteCacheEntry(queryClient, queryKey, 'paginatedConnections');
    return useInfiniteQuery({
        queryKey,
        queryFn: async ({ pageParam }) => {
            const wallet = await initWallet();
            const options = { ...initialOptions, cursor: pageParam as string | undefined };
            return wallet.invoke.getPaginatedConnections(options);
        },
        initialPageParam: initialOptions.cursor,
        getNextPageParam: lastPage => (lastPage?.hasMore ? lastPage.cursor : undefined),
    });
};

/**
 * Query: Get a specific connection by profileId.
 */
export const useGetConnection = (profileId: string) => {
    const normalizedProfileId = profileId?.toLowerCase();
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    return useQuery<LCNVisibleProfile | undefined>({
        queryKey: ['connection', switchedDid ?? '', normalizedProfileId],
        queryFn: async () => {
            const wallet = await initWallet();
            const connections = await wallet.invoke.getPaginatedConnections({ limit: 1000 });
            return connections?.records.find(
                connection => connection?.profileId?.toLowerCase() === normalizedProfileId
            );
        },
    });
};

/**
 * Query: Get pending connections.
 */
export const useGetPendingConnections = () => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    return useQuery<LCNVisibleProfile[]>({
        queryKey: ['pendingConnections', switchedDid ?? ''],
        queryFn: async () => {
            const wallet = await initWallet();
            const data = await wallet.invoke.getPendingConnections();
            return Array.isArray(data) ? data : [];
        },
    });
};

/**
 * Query: Get paginated pending connections.
 */
export const useGetPaginatedPendingConnections = (
    initialOptions: PaginationOptionsType = { limit: 10 }
) => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    const switchedDid = switchedProfileStore.use.switchedDid();
    const queryKey = ['paginatedPendingConnections', switchedDid ?? '', initialOptions] as const;
    dropMalformedInfiniteCacheEntry(queryClient, queryKey, 'paginatedPendingConnections');
    return useInfiniteQuery({
        queryKey,
        queryFn: async ({ pageParam }) => {
            const wallet = await initWallet();
            const options = { ...initialOptions, cursor: pageParam as string | undefined };
            return wallet.invoke.getPaginatedPendingConnections(options);
        },
        initialPageParam: initialOptions.cursor,
        getNextPageParam: lastPage => (lastPage?.hasMore ? lastPage.cursor : undefined),
    });
};

/**
 * Query: Get connection requests.
 */
export const useGetConnectionsRequests = () => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    return useQuery<LCNVisibleProfile[]>({
        queryKey: ['getConnectionRequests', switchedDid ?? ''],
        queryFn: async () => {
            const wallet = await initWallet();
            const allRecords: LCNVisibleProfile[] = [];
            let cursor: string | undefined;
            const MAX_PAGES = 50; // Safety limit: 50 pages × 100 = 5000 max records

            for (let page = 0; page < MAX_PAGES; page++) {
                const result = await wallet.invoke.getPaginatedConnectionRequests({
                    limit: 100,
                    cursor,
                });
                const records = result?.records;
                if (Array.isArray(records)) {
                    allRecords.push(...records);
                }
                cursor = result?.cursor;
                if (!result?.hasMore || !cursor || !records?.length) break;
            }

            return allRecords;
        },
    });
};

/**
 * Query: Get paginated connection requests.
 */
export const useGetPaginatedConnectionRequests = (
    initialOptions: PaginationOptionsType = { limit: 10 }
) => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    const switchedDid = switchedProfileStore.use.switchedDid();
    const queryKey = ['paginatedConnectionRequests', switchedDid ?? '', initialOptions] as const;
    dropMalformedInfiniteCacheEntry(queryClient, queryKey, 'paginatedConnectionRequests');
    return useInfiniteQuery({
        queryKey,
        queryFn: async ({ pageParam }) => {
            const wallet = await initWallet();
            const options = { ...initialOptions, cursor: pageParam as string | undefined };
            return wallet.invoke.getPaginatedConnectionRequests(options);
        },
        initialPageParam: initialOptions.cursor,
        getNextPageParam: lastPage => (lastPage?.hasMore ? lastPage.cursor : undefined),
    });
};

/**
 * Query: Get blocked profiles.
 */
export const useGetBlockedProfiles = () => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    return useQuery<LCNVisibleProfile[]>({
        queryKey: ['getBlockedProfiles', switchedDid ?? ''],
        queryFn: async () => {
            const wallet = await initWallet();
            const data = await wallet.invoke.getBlockedProfiles();
            return Array.isArray(data) ? data : [];
        },
    });
};

/** ===============================
 *      PROFILE QUERIES
 *  =============================== */

/**
 * Mutation: Generate an invite.
 */
interface GenerateInviteInput {
    expiration: number;
    challenge?: string;
}
export const useGenerateInvite = () => {
    const { initWallet } = useWallet();
    return useMutation({
        mutationFn: async ({ expiration, challenge }: GenerateInviteInput) => {
            const wallet = await initWallet();
            if (!wallet?.invoke?.generateInvite) {
                throw new Error('Wallet or generateInvite function not available');
            }
            const data = await wallet.invoke.generateInvite({ expiration, challenge });
            return data;
        },
    });
};

/**
 * Query: Search profiles by profileId.
 *
 * @param options.enabled Whether the profile search query should run.
 */
export const useGetSearchProfiles = (profileId: string, options: { enabled?: boolean } = {}) => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    return useQuery<(LCNVisibleProfile & { connectionStatus?: LCNProfileConnectionStatusEnum })[]>({
        queryKey: ['getSearchProfiles', switchedDid ?? '', profileId],
        enabled: options.enabled ?? true,
        queryFn: async () => {
            const wallet = await initWallet();
            const data = await wallet.invoke.searchProfiles(profileId, {
                includeSelf: false,
                includeConnectionStatus: true,
            });
            return Array.isArray(data) ? data : [];
        },
    });
};

/**
 * Hook: Determine if the current user is an LCN user.
 *
 * Re-rooted on the canonical auth-gate selector: `data` is true ONLY for a
 * confirmed network profile, and `isLoading` stays true until auth is settled —
 * the profile is definitively resolved (present or absent) or the user is
 * definitively unauthenticated. A transient wallet/network failure
 * resolves to "still resolving", never "no profile", so the Complete Profile /
 * age gate / JoinNetworkModal prompts can't fire during the resume race.
 */
export const useIsCurrentUserLCNUser = () => {
    const result = useGetProfile();
    const authStatus = useAuthGateState(result.status, Boolean(result.data));

    return {
        ...result,
        data: hasNetworkProfile(authStatus),
        isLoading: !isAuthSettled(authStatus),
    };
};

export const useGetProfile = (
    profileId?: string,
    enabled = true
): UseQueryResult<QueriedProfile | null> => {
    const { initWallet } = useWallet();
    const isLoggedIn = useIsLoggedIn();
    const wallet = walletStore.use.wallet();
    const switchedDid = switchedProfileStore.use.switchedDid();

    // Fetching the current user's OWN profile (no explicit profileId) needs a
    // reconstructed wallet. On resume the persisted `currentUser` rehydrates (so
    // `isLoggedIn` flips true) before the private key is restored; gating on the
    // wallet being present stops the query from running early and caching a bogus
    // `null` for the whole staleTime — the root cause of the mixed-login state.
    const requiresOwnWallet = isLoggedIn && !profileId;
    const walletReady = !!wallet;

    return useQuery<QueriedProfile | null>({
        enabled: enabled && (!!profileId || isLoggedIn) && (!requiresOwnWallet || walletReady),
        queryKey: ['getProfile', switchedDid ?? '', profileId],
        // Cache profiles for 5 minutes; profile edits update the affected cache entries.
        staleTime: 5 * 60 * 1000,
        queryFn: async (): Promise<QueriedProfile | null> => {
            // Own profile: the wallet MUST resolve here. On failure, throw so React
            // Query records an error rather than caching `null` as a definitive
            // "no profile" (which would falsely trigger onboarding). Recovery is the
            // `enabled` false→true transition once the wallet lands, not retries.
            if (isLoggedIn && !profileId) {
                const ownWallet = await initWallet();
                if (!ownWallet) throw new Error('Wallet not ready for profile fetch');
                const data = await ownWallet.invoke.getProfile();
                return data ?? null;
            }

            if (isLoggedIn && profileId) {
                try {
                    const loggedInWallet = await initWallet();
                    if (loggedInWallet) {
                        const data = await loggedInWallet.invoke.getProfile(profileId);
                        return data ?? null;
                    }
                } catch (error) {
                    log.warn('Failed to initialize wallet, falling back to public API', error);
                }
            }

            if (!isLoggedIn && profileId) {
                // Signed out: read the public profile through the anonymous client. Building a
                // throwaway wallet here delays the lookup on public pages such as Claim Boost.
                try {
                    const data = await getAnonymousNetworkClient().profile.getOtherProfile.query({
                        profileId,
                    });
                    return data ?? null;
                } catch (error) {
                    log.warn(
                        'Failed to fetch profile with the anonymous client, falling back to public API',
                        error
                    );
                }
            }

            // Fallback to public API if not logged in or wallet init fails
            if (profileId) {
                try {
                    const response = await fetch(
                        `${networkStore.get.networkApiUrl()}/profile/${profileId}`
                    );
                    if (!response.ok) throw new Error('Failed to fetch profile');
                    const data = await response.json();
                    return data ?? null;
                } catch (error) {
                    log.error('Failed to fetch profile from public API', error);
                    return null;
                }
            }

            return null;
        },
    });
};

export const useGetAppStoreListingBySlug = (
    slug?: string,
    enabled = true
): UseQueryResult<AppStoreListing | undefined> => {
    const { initWallet } = useWallet();

    return useQuery<AppStoreListing | undefined>({
        enabled: enabled && Boolean(slug),
        queryKey: ['getPublicAppStoreListingBySlug', slug],
        queryFn: async () => {
            if (!slug) return undefined;

            const wallet = await initWallet();

            if (wallet?.invoke?.getPublicAppStoreListingBySlug) {
                try {
                    return await wallet.invoke.getPublicAppStoreListingBySlug(slug);
                } catch (error) {
                    log.warn('Failed to load app listing by slug', error);
                }
            }

            const networkUrl = networkStore.get.networkApiUrl();

            try {
                const response = await fetch(`${networkUrl}/app-store/public/listing/slug/${slug}`);

                if (!response.ok) return undefined;

                return (await response.json()) as AppStoreListing;
            } catch (error) {
                log.warn('Failed to load app listing by slug', error);
                return undefined;
            }
        },
    });
};

/**
 * Query: Get integration for a listing
 */
export const useGetIntegrationForListing = (
    listingId?: string,
    enabled = true
): UseQueryResult<LCNIntegration | undefined> => {
    const { initWallet } = useWallet();

    return useQuery<LCNIntegration | null>({
        enabled: enabled && Boolean(listingId),
        queryKey: ['getIntegrationForListing', listingId],
        queryFn: async () => {
            if (!listingId) return null;

            const wallet = await initWallet();

            return (await wallet.invoke.getIntegrationForListing(listingId)) || null;
        },
        staleTime: 1000 * 60 * 5,
    });
};

// Helper to get integration for listing from cache or fetch manually and cache result
export const getOrFetchIntegrationForListing = async (
    queryClient: QueryClient,
    learnCard: BespokeLearnCard,
    listingId?: string
) => {
    const queryKey = ['getIntegrationForListing', listingId];

    return queryClient.fetchQuery<LCNIntegration | null>({
        queryKey,
        queryFn: async () => {
            if (!listingId) return null;

            return (await learnCard.invoke.getIntegrationForListing(listingId)) || null;
        },
    });
};

/** ===============================
 *      CREDENTIAL QUERIES
 *  =============================== */

/**
 * Query: Get incoming credentials.
 */
export const useGetIncomingCredentials = (enabled: boolean = true) => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    return useQuery<SentCredentialInfo[]>({
        queryKey: ['incomingCredentials', switchedDid ?? ''],
        queryFn: async () => {
            const wallet = await initWallet();
            const data = await wallet.invoke.getIncomingCredentials();
            return Array.isArray(data) ? data : [];
        },
        enabled,
    });
};

/**
 * Query: Resolve incoming credentials.
 */
export const useGetResolvedIncomingCredentials = (incomingCredentials: SentCredentialInfo[]) => {
    const { resolveCredential } = useWallet();
    return useQuery<any[]>({
        queryKey: ['useGetResolvedIncomingCredentials', incomingCredentials],
        queryFn: async () => {
            if (!Array.isArray(incomingCredentials) || incomingCredentials.length === 0) return [];
            const resolved = await Promise.all(
                incomingCredentials.map(async credential => {
                    const vc = await resolveCredential(credential.uri);
                    return { credential, vc, from: credential.from };
                })
            );
            return resolved;
        },
        enabled: Array.isArray(incomingCredentials) && incomingCredentials.length > 0,
    });
};

/**
 * Query: Get boost admins.
 */
export const useGetAdmins = (boostUri: string) => {
    const { initWallet } = useWallet();
    return useQuery<{ hasMore: boolean; records: LCNProfile[] }>({
        queryKey: ['getAdmins', boostUri],
        queryFn: async () => {
            const wallet = await initWallet();
            return (await wallet.invoke.getBoostAdmins(boostUri)) ?? null;
        },
    });
};

/**
 * Query: Get boost children profile managers.
 */
export const useGetBoostChildrenProfileManagers = (boostUri: string) => {
    const { initWallet } = useWallet();
    return useQuery<{ hasMore: boolean; cursor: string; records: LCNProfile[] }>({
        queryKey: ['getBoostChildrenProfileManagers', boostUri],
        queryFn: async () => {
            const wallet = await initWallet();
            return (await wallet.invoke.getBoostChildrenProfileManagers(boostUri)) ?? null;
        },
    });
};

/**
 * Query: Get available profiles.
 */
export const useGetAvailableProfiles = (query?: { isServiceProfile?: boolean }) => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    return useQuery<{ hasMore: boolean; records: { profile: LCNProfile; manager: LCNProfile } }>({
        queryKey: ['getAvailableProfiles', switchedDid ?? '', query],
        queryFn: async () => {
            const wallet = await initWallet();
            return (await wallet.invoke.getAvailableProfiles({ query, limit: 50 })) ?? null;
        },
    });
};

/**
 * Query: Get managed profiles.
 */
export const useGetManagedProfiles = (userDid: string) => {
    const currentUser = useCurrentUser();
    return useQuery<{ hasMore: boolean; records: LCNProfile[] }>({
        queryKey: ['useGetManagedProfiles', userDid],
        queryFn: async () => {
            const managerLc = await getBespokeLearnCard(currentUser?.privateKey ?? '', userDid);
            return (await managerLc.invoke.getManagedProfiles()) ?? null;
        },
    });
};

export const useGetMyManagedChildren = () => {
    const { initWallet } = useWallet();
    return useQuery<LCNProfile[]>({
        queryKey: ['useGetMyManagedChildren'],
        queryFn: async () => {
            const wallet = await initWallet();
            return (await wallet.invoke.getMyManagedChildren?.()) ?? [];
        },
    });
};

export const useGetMyGuardians = () => {
    const { initWallet } = useWallet();
    return useQuery<LCNProfile[]>({
        queryKey: ['useGetMyGuardians'],
        queryFn: async () => {
            const wallet = await initWallet();
            if (!wallet.invoke.getMyGuardians) {
                log.warn('[useGetMyGuardians] wallet.invoke.getMyGuardians is not available');
                return [];
            }
            return (await wallet.invoke.getMyGuardians()) ?? [];
        },
    });
};

export const useGetDid = (method?: string, enabled = true) => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();

    return useQuery({
        enabled,
        queryKey: ['useGetDid', switchedDid ?? '', method],
        queryFn: async () => {
            const wallet = await initWallet();

            return wallet.id.did(method);
        },
    });
};

/** ===============================
 *   SKILL FRAMEWORK QUERIES
 *  =============================== */

/**
 * Query: List skill frameworks managed by the current user
 */
export const useListMySkillFrameworks = () => {
    const { initWallet } = useWallet();
    const switchedDid = switchedProfileStore.use.switchedDid();

    return useQuery({
        queryKey: ['listMySkillFrameworks', switchedDid ?? ''],
        queryFn: async () => {
            const wallet = await initWallet();
            return wallet.invoke.listMySkillFrameworks();
        },
    });
};

/**
 * Query: Get a skill framework by ID with its skills
 */
export const useGetSkillFrameworkById = (
    frameworkId: string,
    options?: { limit?: number; childrenLimit?: number },
    enabled = true
) => {
    const { initWallet } = useWallet();

    return useQuery({
        queryKey: ['getSkillFrameworkById', frameworkId, options],
        queryFn: async () => {
            const wallet = await initWallet();
            return wallet.invoke.getSkillFrameworkById(frameworkId, options);
        },
        enabled: !!frameworkId && enabled,
    });
};

/**
 * Query: Search skills within a framework
 */
export const useSearchFrameworkSkills = (
    frameworkId: string,
    query: any,
    options?: { limit?: number; enabled?: boolean }
) => {
    const { initWallet } = useWallet();
    const enabled = options?.enabled ?? true;

    return useQuery({
        queryKey: ['searchFrameworkSkills', frameworkId, query, options],
        queryFn: async () => {
            const wallet = await initWallet();
            return wallet.invoke.searchFrameworkSkills(frameworkId, query, options);
        },
        enabled: !!frameworkId && !!query && enabled,
    });
};

export const useSemanticSearchSkills = (
    text: string,
    frameworkId: string,
    options?: { limit?: number; excludeTiers?: boolean }
) => {
    const { initWallet } = useWallet();

    return useQuery({
        queryKey: ['semanticSearchSkills', text, frameworkId, options],
        queryFn: async () => {
            const wallet = await initWallet();
            const rawResults = await wallet.invoke.semanticSearchSkills({
                text,
                limit: options?.limit ?? 50,
                frameworkId,
            });

            const results = rawResults;

            const { excludeTiers = true } = options ?? {};
            if (excludeTiers) {
                results.records = results.records.filter(s => s.type !== 'container');
            }

            return results;
        },
        enabled: !!text?.trim() && !!frameworkId,
    });
};

export const useGetSkill = (frameworkId: string, skillId: string) => {
    const { initWallet } = useWallet();

    return useQuery({
        queryKey: ['getSkill', frameworkId, skillId],
        queryFn: async () => {
            const wallet = await initWallet();
            return wallet.invoke.getSkill(frameworkId, skillId);
        },
        enabled: !!frameworkId && !!skillId,
    });
};

export const useCountSkillsInFramework = (
    frameworkId: string,
    skillId?: string,
    options?: { recursive?: boolean; onlyCountCompetencies?: boolean }
) => {
    const { initWallet } = useWallet();

    const { recursive = true, onlyCountCompetencies = true } = options ?? {};

    return useQuery({
        queryKey: [
            'countSkillsInFramework',
            frameworkId,
            skillId,
            recursive,
            onlyCountCompetencies,
        ],
        queryFn: async () => {
            const wallet = await initWallet();
            return wallet.invoke.countSkills({
                frameworkId,
                skillId,
                recursive,
                onlyCountCompetencies,
            });
        },
        enabled: !!frameworkId,
    });
};

export const useGetSkillChildren = (frameworkId: string, skillId: string) => {
    const { initWallet } = useWallet();

    return useQuery({
        queryKey: ['getSkillChildren', frameworkId, skillId],
        queryFn: async () => {
            const wallet = await initWallet();
            return wallet.invoke.getSkillChildren(frameworkId, skillId);
        },
        enabled: !!frameworkId && !!skillId,
    });
};

/**
 * Infinite Query: Get paginated skill children for a specific skill (or root skills if no skillId)
 * Supports loading more pages via cursor-based pagination
 */
export const useGetSkillChildrenInfinite = (
    frameworkId: string,
    skillId?: string,
    options?: { limit?: number; enabled?: boolean }
) => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    const { limit = 50, enabled = true } = options ?? {};
    const queryKey = ['getSkillChildrenInfinite', frameworkId, skillId, limit] as const;
    dropMalformedInfiniteCacheEntry(queryClient, queryKey, 'getSkillChildrenInfinite');

    return useInfiniteQuery({
        queryKey,
        queryFn: async ({ pageParam }) => {
            const wallet = await initWallet();
            if (skillId) {
                return wallet.invoke.getSkillChildren(frameworkId, skillId, {
                    limit,
                    cursor: pageParam as string | undefined,
                });
            } else {
                // For root level skills, use getSkillFrameworkById with pagination
                const result = await wallet.invoke.getSkillFrameworkById(frameworkId, {
                    limit,
                    cursor: pageParam as string | undefined,
                });
                return result?.skills;
            }
        },
        initialPageParam: undefined as string | undefined,
        getNextPageParam: lastPage => (lastPage?.hasMore ? lastPage.cursor : undefined),
        enabled: !!frameworkId && enabled,
    });
};

export const useGetSkillPath = (
    frameworkId: string,
    skillId: string,
    options?: { enabled?: boolean }
) => {
    const { initWallet } = useWallet();
    const enabled = options?.enabled ?? true;

    return useQuery({
        queryKey: ['getSkillPath', frameworkId, skillId],
        queryFn: async () => {
            const wallet = await initWallet();
            return wallet.invoke.getSkillPath({ frameworkId, skillId });
        },
        enabled: !!frameworkId && !!skillId && enabled,
    });
};

export const useGetSkillFrameworkAdmins = (
    frameworkId: string,
    options?: { enabled?: boolean }
) => {
    const { initWallet } = useWallet();
    const { enabled = true } = options ?? {};

    return useQuery({
        queryKey: ['getSkillFrameworkAdmins', frameworkId],
        queryFn: async () => {
            const wallet = await initWallet();
            return wallet.invoke.getSkillFrameworkAdmins(frameworkId);
        },
        enabled: !!frameworkId && enabled,
    });
};

export const useGetBoostsThatUseFramework = (
    frameworkId: string,
    query: any,
    options?: { enabled?: boolean }
) => {
    const { initWallet } = useWallet();
    const { enabled = true } = options ?? {};

    return useQuery({
        queryKey: ['getBoostsThatUseFramework', frameworkId, query],
        queryFn: async () => {
            const wallet = await initWallet();
            return wallet.invoke.getBoostsThatUseFramework(
                frameworkId,
                query ? { query } : undefined
            );
        },
        enabled: !!frameworkId && enabled,
    });
};
