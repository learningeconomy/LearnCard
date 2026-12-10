/**
 * LC-2419: entries drawn from credentials the person holds. Suggestions are built on
 * the device with the shared mapping (`@learncard/helpers`); the brain only hears source
 * keys until the person picks Add, and then gets that one credential, which it maps again
 * and verifies. Nothing is written until Add. The link to the credential stays on the brain.
 */
import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { mapHcpCredential, type HcpCredentialMapping } from '@learncard/helpers';
import type { LCNClient } from '@learncard/network-brain-client';

import { useWallet } from '../hooks/useWallet';
import { switchedProfileStore } from '../stores/walletStore';
import { activeHcpProfileDid, chunk, hcpProfileDidOf } from './forgetHcpCredentials';
import { isHcpHeldCredentialsEnabled } from './hcpHeldCredentialsGate';
import { markHcpEntriesFromCredentials } from './pendingHcpForgetStore';

export { forgetHcpCredentials } from './forgetHcpCredentials';

type HcpClient = LCNClient['hcp']['v1'];
export type HeldCredential = Pick<
    Parameters<HcpClient['credentials']['add']['mutate']>[0],
    'uri' | 'credential'
>;
export type CredentialLookupItem = Awaited<
    ReturnType<HcpClient['credentials']['lookup']['mutate']>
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
const LOOKUP_BATCH = 200;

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

/**
 * A suggestion as cached (and persisted with the query cache): what My info shows and the
 * wallet URI to resolve the credential from on Add. Never the credential's claims or proof.
 */
export type CredentialSuggestion = {
    uri: string;
    sourceKey: string;
    name: string;
    issuer: string;
    category: string;
    statement: string;
    sensitive: boolean;
};

/** An entry already drawn from a wallet credential: enough to say where it came from. */
export type AddedCredential = { entryId: string; uri: string; sourceKey: string; name: string };

/**
 * What the suggestions query caches. The app persists the query cache as JSON, which turns
 * a Map or Set into `{}`, so the cache holds arrays and the lookups are built in `select`.
 */
type CachedSuggestions = { suggestions: CredentialSuggestion[]; added: AddedCredential[] };
type CachedStatus = { suspended: string[] };

const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

// Module-level so React Query keeps the built lookups until the cached data changes.
// Tolerates snapshots saved before this shape existed: they read as empty until refetched.
const selectSuggestions = (data: CachedSuggestions) => ({
    suggestions: asArray<CredentialSuggestion>(data?.suggestions).filter(
        s => typeof s?.uri === 'string' && typeof s?.sourceKey === 'string'
    ),
    addedFrom: new Map(
        asArray<AddedCredential>(data?.added).flatMap(item =>
            item?.entryId ? [[item.entryId, item] as const] : []
        )
    ),
});

const selectStatus = (data: CachedStatus) => ({
    suspended: new Set(asArray<string>(data?.suspended)),
});

/** The DIDs a credential may name as its subject for this profile: its did:key and did:web. */
const holderDids = async (wallet: Wallet): Promise<Set<string>> => {
    const dids = new Set<string>([wallet.id.did()]);
    const switched = switchedProfileStore.get.switchedDid();
    if (switched) dids.add(switched);
    try {
        const profile = (await wallet.invoke.getProfile?.()) as { did?: string } | undefined;
        if (profile?.did) dids.add(profile.did);
    } catch {
        // Offline: the did:key still matches; add checks again on the brain.
    }
    return dids;
};

/** Mirrors the brain's check on add: every subject is this profile. */
const isHolders = (mapping: HcpCredentialMapping, dids: Set<string>) =>
    mapping.subjectIds.length > 0 && mapping.subjectIds.every(id => dids.has(id));

const lookupSourceKeys = async (
    hcp: HcpClient,
    sourceKeys: string[]
): Promise<Map<string, CredentialLookupItem>> => {
    const states = new Map<string, CredentialLookupItem>();
    for (const batch of chunk([...new Set(sourceKeys)], LOOKUP_BATCH))
        for (const item of (await hcp.credentials.lookup.mutate({ sourceKeys: batch })).items)
            states.set(item.sourceKey, item);
    return states;
};

/** What "Add to My info" can do with one credential, decided on the device. */
export type MyInfoCheck =
    | { kind: 'cant-add' }
    | { kind: 'added' | 'dismissed' | 'new'; sensitive: boolean; sourceKey: string };

/**
 * The staging list: credentials the wallet would suggest that are not added or dismissed
 * yet. Mapped on the device; the brain gets only their source keys. Writes nothing. Also
 * maps added entries to their credential, so My info can show where an entry came from.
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
            const [held, dids] = await Promise.all([
                loadBackfillCredentials(wallet),
                holderDids(wallet),
            ]);
            const mapped = new Map<string, { uri: string; mapping: HcpCredentialMapping }>();
            for (const { uri, credential } of held) {
                const mapping = mapHcpCredential(credential);
                if (mapping.kind !== 'mapped' || !isHolders(mapping, dids)) continue;
                if (!mapped.has(mapping.sourceKey)) mapped.set(mapping.sourceKey, { uri, mapping });
            }
            const states = mapped.size
                ? await lookupSourceKeys(hcp, [...mapped.keys()])
                : new Map<string, CredentialLookupItem>();
            const suggestions: CredentialSuggestion[] = [];
            const added: AddedCredential[] = [];
            for (const [sourceKey, { uri, mapping }] of mapped) {
                const state = states.get(sourceKey);
                if (state?.state === 'added' && state.entryId)
                    added.push({ entryId: state.entryId, uri, sourceKey, name: mapping.name });
                else if (state?.state === 'new' && mapping.autoSuggest)
                    suggestions.push({
                        uri,
                        sourceKey,
                        name: mapping.name,
                        issuer: mapping.issuer,
                        category: mapping.category,
                        statement: mapping.statement,
                        sensitive: mapping.sensitive,
                    });
            }
            return { suggestions, added };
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

/**
 * What a screen passes. Variables carry only the wallet reference: the app persists paused
 * mutations with their variables (offline), so a credential here would be written to storage.
 */
export type HcpCredentialChange =
    /** Decides on the device whether one credential can be added; sends only its source key. */
    (
        | { kind: 'check'; uri: string }
        /** Sends the one credential at `uri` to the brain. */
        | { kind: 'add'; uri: string; confirmSensitive?: boolean }
        | { kind: 'dismiss'; sourceKey: string; uri: string }
    ) & {
        /**
         * The profile that owns this action. Defaults to the active profile when it starts; a flow
         * that continues later (a confirmation dialog) passes the one it captured, so the action
         * is rejected, with nothing sent, if the active profile changed in between.
         */
        profileDid?: string;
    };

/**
 * The same, bound to the profile that started it (item 4's owner capture, `activeHcpProfileDid`).
 * A paused or delayed action can resume after a profile switch; it must not run with another
 * profile's wallet, so it checks this before anything is sent.
 */
type BoundChange = HcpCredentialChange & { profileDid: string | undefined };

/**
 * Credentials a screen already has decrypted, keyed by (profile, wallet URI), so the mutation
 * can use the copy the person is looking at. Memory only, never in mutation variables or any
 * cache; a copy held for one profile is never visible to another.
 */
const heldInMemory = new Map<string, HeldCredential['credential']>();
const heldKey = (profileDid: string | undefined, uri: string) =>
    JSON.stringify([profileDid ?? null, uri]);

/** Keeps `credential` in memory for a coming check or add of `uri` by `profileDid`. */
export const holdCredentialForMyInfo = (
    profileDid: string | undefined,
    uri: string,
    credential: HeldCredential['credential']
) => void heldInMemory.set(heldKey(profileDid, uri), credential);

/** Forgets one credential held for My info (the flow ended). */
export const releaseCredentialForMyInfo = (profileDid: string | undefined, uri: string) =>
    void heldInMemory.delete(heldKey(profileDid, uri));

/** Forgets everything held for a profile: it was switched away from, or the screen went away. */
export const releaseCredentialsForMyInfo = (profileDid: string | undefined) => {
    const prefix = `[${JSON.stringify(profileDid ?? null)},`;
    for (const key of [...heldInMemory.keys()])
        if (key.startsWith(prefix)) heldInMemory.delete(key);
};

/** Number of credentials held in memory (tests assert nothing is left behind). */
export const heldCredentialCountForMyInfo = () => heldInMemory.size;

/**
 * The signed credential at `uri`: the copy held for this profile, else read from the wallet
 * now. Throws when it isn't signed: only signed ones can be added.
 */
const resolveHeldCredential = async (
    wallet: Wallet,
    profileDid: string | undefined,
    uri: string
): Promise<HeldCredential['credential']> => {
    const credential = heldInMemory.get(heldKey(profileDid, uri)) ?? (await wallet.read.get(uri));
    if (!credential || typeof credential !== 'object' || !('proof' in credential))
        throw new Error('This credential is no longer in the wallet.');
    return credential as unknown as HeldCredential['credential'];
};

/** Thrown, with nothing sent, when adding held credentials to My info is turned off. */
const heldCredentialsOff = () => new Error('Adding credentials to My info is not turned on.');

/** Thrown, with nothing sent, when the profile changed since the action started. */
const profileChanged = () => new Error('The profile changed before this was sent.');

/** Checks, adds or dismisses one credential. Refreshes the profile's HCP queries after a write. */
export const useHcpCredentialChange = () => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    const key = useHcpKey();
    const mutation = useMutation({
        mutationFn: async (change: BoundChange) => {
            // The wallet is whichever profile is active when this runs, so it must still be the
            // one that started the action, before and after the wallet is ready, and right
            // before anything is sent (the last check has no await between it and the send).
            const owner = change.profileDid;
            // Turned off (or not loaded yet): nothing here may reach the brain.
            if (!isHcpHeldCredentialsEnabled()) throw heldCredentialsOff();
            const wallet = await initWallet();
            const hcp = await wallet.invoke.getHcpClient();
            const sameProfile = () =>
                hcpProfileDidOf(wallet) === owner && activeHcpProfileDid() === owner;
            if (!sameProfile()) throw profileChanged();
            switch (change.kind) {
                case 'check': {
                    const credential = await resolveHeldCredential(wallet, owner, change.uri).catch(
                        () => undefined
                    );
                    const mapping = mapHcpCredential(credential);
                    if (mapping.kind !== 'mapped' || !isHolders(mapping, await holderDids(wallet)))
                        return {
                            kind: 'check' as const,
                            result: { kind: 'cant-add' } as MyInfoCheck,
                        };
                    if (!sameProfile()) throw profileChanged();
                    const state = (await lookupSourceKeys(hcp, [mapping.sourceKey])).get(
                        mapping.sourceKey
                    );
                    return {
                        kind: 'check' as const,
                        result: {
                            kind: state?.state ?? 'new',
                            sensitive: mapping.sensitive,
                            sourceKey: mapping.sourceKey,
                        } as MyInfoCheck,
                    };
                }
                case 'add': {
                    const credential = await resolveHeldCredential(wallet, owner, change.uri);
                    if (!sameProfile()) throw profileChanged();
                    // Before the request: the brain may commit even if the answer never comes.
                    if (owner) markHcpEntriesFromCredentials(owner);
                    return {
                        kind: 'add' as const,
                        result: await hcp.credentials.add.mutate({
                            uri: change.uri,
                            credential,
                            ...(change.confirmSensitive ? { confirmSensitive: true } : {}),
                        }),
                    };
                }
                case 'dismiss':
                    if (!sameProfile()) throw profileChanged();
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
            change.kind === 'check'
                ? undefined
                : queryClient.invalidateQueries({ queryKey: pinned?.key ?? key }),
        // An add ends here whatever happened (sent, failed, or aborted): drop the copy.
        onSettled: (_result, _error, change) => {
            if (change.kind === 'add') releaseCredentialForMyInfo(change.profileDid, change.uri);
        },
    });

    // The profile is read when the action starts, so it is the one that confirmed it.
    const { mutate, mutateAsync } = mutation;
    const start = useCallback(
        (change: HcpCredentialChange): BoundChange => ({
            ...change,
            profileDid: 'profileDid' in change ? change.profileDid : activeHcpProfileDid(),
        }),
        []
    );
    return {
        ...mutation,
        mutate: useCallback(
            (change: HcpCredentialChange, options?: Parameters<typeof mutate>[1]) =>
                mutate(start(change), options),
            [mutate, start]
        ),
        mutateAsync: useCallback(
            (change: HcpCredentialChange, options?: Parameters<typeof mutateAsync>[1]) =>
                mutateAsync(start(change), options),
            [mutateAsync, start]
        ),
    };
};
