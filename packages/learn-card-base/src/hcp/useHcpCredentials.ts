/**
 * LC-2419: entries drawn from credentials the person holds. The brain computes what
 * each credential becomes and verifies it on add; nothing is written until the
 * person adds a credential. The link to the credential stays on the brain.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LCNClient } from '@learncard/network-brain-client';

import { useWallet } from '../hooks/useWallet';
import { switchedProfileStore } from '../stores/walletStore';
import { chunk } from './forgetHcpCredentials';

export { forgetHcpCredentials } from './forgetHcpCredentials';

type HcpClient = LCNClient['hcp']['v1'];
export type HeldCredential = Parameters<HcpClient['credentials']['add']['mutate']>[0];
export type CredentialPreviewItem = Awaited<
    ReturnType<HcpClient['credentials']['preview']['mutate']>
>['items'][number];
export type CredentialAddResult = Awaited<ReturnType<HcpClient['credentials']['add']['mutate']>>;

/** Wallet families that can hold suggestions. The brain still decides each category. */
export const BACKFILL_WALLET_CATEGORIES = [
    'Achievement',
    'Learning History',
    'Accomplishment',
    'Work History',
    'Qualifications',
] as const;

const BACKFILL_LIMIT = 100;
const PREVIEW_BATCH = 50;

const useHcpKey = (): readonly [string, string] => {
    const switchedDid = switchedProfileStore.use.switchedDid();
    return ['hcp', switchedDid ?? ''] as const;
};

type Wallet = Awaited<ReturnType<ReturnType<typeof useWallet>['initWallet']>>;
type IndexRecord = { uri?: string };

/** The person's most recent credentials in the suggestion families, resolved. */
const loadBackfillCredentials = async (wallet: Wallet): Promise<HeldCredential[]> => {
    const index = wallet.index.LearnCloud;
    const pages = await Promise.all(
        BACKFILL_WALLET_CATEGORIES.map(async category => {
            try {
                const page = index.getPage
                    ? ((await index.getPage({ category }, { limit: 50 })) as
                          { records?: IndexRecord[] } | undefined)
                    : { records: ((await index.get({ category })) ?? []) as IndexRecord[] };
                return page?.records ?? [];
            } catch {
                return [];
            }
        })
    );
    const uris = [
        ...new Set(pages.flat().flatMap(record => (record.uri ? [record.uri] : []))),
    ].slice(0, BACKFILL_LIMIT);
    const resolved = await Promise.all(
        uris.map(async uri => {
            try {
                const credential = await wallet.read.get(uri);
                return credential && typeof credential === 'object' && 'proof' in credential
                    ? [{ uri, credential: credential as unknown as HeldCredential['credential'] }]
                    : [];
            } catch {
                return [];
            }
        })
    );
    return resolved.flat();
};

type CredentialSuggestion = { item: CredentialPreviewItem; held: HeldCredential };

/**
 * What the suggestions query caches. The app persists the query cache as JSON, which turns
 * a Map or Set into `{}`, so the cache holds arrays and the lookups are built in `select`.
 */
type CachedSuggestions = { suggestions: CredentialSuggestion[]; added: CredentialPreviewItem[] };
type CachedStatus = { suspended: string[] };

const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

// Module-level so React Query keeps the built lookups until the cached data changes.
// Tolerates snapshots saved before this shape existed: they read as empty until refetched.
const selectSuggestions = (data: CachedSuggestions) => ({
    suggestions: asArray<CredentialSuggestion>(data?.suggestions),
    addedFrom: new Map(
        asArray<CredentialPreviewItem>(data?.added).flatMap(item =>
            item?.entryId ? [[item.entryId, item] as const] : []
        )
    ),
});

const selectStatus = (data: CachedStatus) => ({
    suspended: new Set(asArray<string>(data?.suspended)),
});

/**
 * The staging list: credentials the brain would suggest that are not added or
 * dismissed yet. Writes nothing. Also maps added entries to their credential, so My
 * info can show where an entry came from.
 */
export const useHcpCredentialSuggestions = (enabled = true) => {
    const key = useHcpKey();
    const { initWallet } = useWallet();
    return useQuery({
        queryKey: [...key, 'credential-suggestions'],
        enabled,
        staleTime: 5 * 60 * 1000,
        queryFn: async (): Promise<CachedSuggestions> => {
            const wallet = await initWallet();
            const hcp = await wallet.invoke.getHcpClient();
            const held = await loadBackfillCredentials(wallet);
            const items: CredentialPreviewItem[] = [];
            for (const batch of chunk(held, PREVIEW_BATCH))
                items.push(...(await hcp.credentials.preview.mutate({ credentials: batch })).items);
            const byUri = new Map(held.map(item => [item.uri, item]));
            return {
                suggestions: items
                    .filter(item => item.state === 'new' && item.autoSuggest)
                    .map(item => ({ item, held: byUri.get(item.uri)! })),
                added: items.filter(item => item.state === 'added' && item.entryId),
            };
        },
        select: selectSuggestions,
    });
};

/**
 * Settles entries drawn from credentials: the brain withdraws any whose credential was
 * revoked, and reports suspended ones for the person to decide.
 */
export const useHcpCredentialStatus = (enabled = true) => {
    const key = useHcpKey();
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    return useQuery({
        queryKey: [...key, 'credential-status'],
        enabled,
        queryFn: async (): Promise<CachedStatus> => {
            const hcp = await (await initWallet()).invoke.getHcpClient();
            const status = await hcp.credentials.status.mutate();
            if (status.withdrawn.length > 0)
                await queryClient.invalidateQueries({ queryKey: [...key, 'entries'] });
            return { suspended: [...status.suspended] };
        },
        select: selectStatus,
    });
};

export type HcpCredentialChange =
    | { kind: 'preview'; held: HeldCredential }
    | { kind: 'add'; held: HeldCredential; confirmSensitive?: boolean }
    | { kind: 'dismiss'; sourceKey: string; uri: string };

/** Previews, adds or dismisses one credential. Refreshes the profile's HCP queries after a write. */
export const useHcpCredentialChange = () => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    const key = useHcpKey();
    return useMutation({
        mutationFn: async (change: HcpCredentialChange) => {
            const hcp = await (await initWallet()).invoke.getHcpClient();
            switch (change.kind) {
                case 'preview': {
                    const { items } = await hcp.credentials.preview.mutate({
                        credentials: [change.held],
                    });
                    return { kind: 'preview' as const, item: items[0]! };
                }
                case 'add':
                    return {
                        kind: 'add' as const,
                        result: await hcp.credentials.add.mutate({
                            ...change.held,
                            ...(change.confirmSensitive ? { confirmSensitive: true } : {}),
                        }),
                    };
                case 'dismiss':
                    await hcp.credentials.dismiss.mutate({
                        sourceKey: change.sourceKey,
                        uri: change.uri,
                    });
                    return { kind: 'dismiss' as const };
                default: {
                    const _exhaustive: never = change;
                    return _exhaustive;
                }
            }
        },
        onMutate: () => ({ key }),
        onSuccess: (_result, change, pinned) =>
            change.kind === 'preview'
                ? undefined
                : queryClient.invalidateQueries({ queryKey: pinned?.key ?? key }),
    });
};
