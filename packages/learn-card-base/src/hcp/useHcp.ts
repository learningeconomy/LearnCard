/**
 * HCP v1 hooks for the Management Client UI. Calls go through the network plugin's
 * authenticated tRPC client, typed from the brain's AppRouter; the signed-in (or
 * switched) profile is the Context Subject.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LCNClient } from '@learncard/network-brain-client';

import { useWallet } from '../hooks/useWallet';
import { switchedProfileStore } from '../stores/walletStore';

type HcpClient = LCNClient['hcp']['v1'];
export type HcpEntry = Awaited<
    ReturnType<HcpClient['entries']['list']['query']>
>['entries'][number];
export type HcpGrant = Awaited<ReturnType<HcpClient['grants']['create']['mutate']>>;
export type HcpGrantStatus = HcpGrant['status'];
export type HcpEvent = Awaited<ReturnType<HcpClient['audit']['list']['query']>>['events'][number];
export type HcpGrantRequest = Parameters<HcpClient['grants']['create']['mutate']>[0];
export type HcpEntryRequest = Parameters<HcpClient['entries']['create']['mutate']>[0];
export type HcpReviseRequest = Parameters<HcpClient['entries']['revise']['mutate']>[0];
export type HcpContractOffer = Awaited<ReturnType<HcpClient['grants']['offer']['query']>>;

export type HcpChange =
    | { kind: 'add'; input: Omit<HcpEntryRequest, 'subject' | 'grantId'> }
    | { kind: 'edit'; input: Omit<HcpReviseRequest, 'grantId'> }
    | { kind: 'remove'; entryId: string }
    // LC-2423: an app's suggestion waits for the person to accept or dismiss it.
    | { kind: 'accept'; entryId: string; version: number }
    | { kind: 'dismiss'; entryId: string }
    | { kind: 'allow'; input: HcpGrantRequest }
    | { kind: 'revoke'; grantId: string };

const HCP_KEY = 'hcp';

const useHcpKey = (): readonly [string, string] => {
    const switchedDid = switchedProfileStore.use.switchedDid();
    return [HCP_KEY, switchedDid ?? ''] as const;
};

const useHcpClient = (): (() => Promise<HcpClient>) => {
    const { initWallet } = useWallet();
    return async () => (await initWallet()).invoke.getHcpClient();
};

/** The person's entries that are not withdrawn, newest first. */
export const useHcpEntries = (enabled = true) => {
    const key = useHcpKey();
    const client = useHcpClient();
    return useQuery({
        queryKey: [...key, 'entries'],
        queryFn: async () => (await client()).entries.list.query({}),
        enabled,
    });
};

export const useHcpGrants = (status: HcpGrantStatus = 'active', enabled = true) => {
    const key = useHcpKey();
    const client = useHcpClient();
    return useQuery({
        queryKey: [...key, 'grants', status],
        queryFn: async () => (await client()).grants.list.query({ status }),
        enabled,
    });
};

/** What allowing a contract's agents would grant, resolved by the brain (LC-2421). */
export const useHcpContractOffer = (contractUri: string | null) => {
    const key = useHcpKey();
    const client = useHcpClient();
    return useQuery({
        queryKey: [...key, 'contract-offer', contractUri],
        queryFn: async () => (await client()).grants.offer.query({ contractUri: contractUri! }),
        enabled: contractUri !== null,
    });
};

/** The audit log, newest first, 50 events a page. */
export const useHcpActivity = (enabled = true) => {
    const key = useHcpKey();
    const client = useHcpClient();
    return useInfiniteQuery({
        queryKey: [...key, 'activity'],
        initialPageParam: undefined as string | undefined,
        queryFn: async ({ pageParam }) =>
            (await client()).audit.list.query({ limit: 50, cursor: pageParam }),
        getNextPageParam: page => page.nextCursor ?? undefined,
        enabled,
    });
};

/**
 * LC-2461: the first step of an HCP OAuth sign-in (an MCP host such as Claude Code,
 * from `/connect-app?oauth_request=`). The brain checks the AS's ticket and returns the
 * client's ConsentFlow contract, which the app opens like any other.
 */
export const useHcpOAuthContract = () => {
    const client = useHcpClient();
    return useMutation({
        mutationFn: async (input: { ticket: string }) =>
            (await client()).oauth.contract.mutate(input),
    });
};

/**
 * LC-2461: after the person accepts the client's contract and the grant is issued from
 * their terms, the brain returns the AS URL that finishes signing in; the caller
 * navigates there.
 */
export const useHcpOAuthApproveFromTerms = () => {
    const client = useHcpClient();
    const queryClient = useQueryClient();
    const key = useHcpKey();
    return useMutation({
        mutationFn: async (input: { ticket: string }) =>
            (await client()).oauth.approveFromTerms.mutate(input),
        onMutate: () => ({ key }),
        onSuccess: (_result, _input, pinned) =>
            queryClient.invalidateQueries({ queryKey: pinned?.key ?? key }),
    });
};

/**
 * Don't allow an HCP OAuth client: the brain checks the ticket, issues nothing, and
 * returns the AS URL that answers the client `access_denied`; the caller navigates
 * there so the client (e.g. `claude mcp login`) stops waiting.
 */
export const useHcpOAuthDeny = () => {
    const client = useHcpClient();
    return useMutation({
        mutationFn: async (input: { ticket: string }) => (await client()).oauth.deny.mutate(input),
    });
};

/** Every change the UI makes. Refreshes the profile's HCP queries on success. */
export const useHcpChange = () => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    const key = useHcpKey();

    return useMutation({
        mutationFn: async (change: HcpChange) => {
            const wallet = await initWallet();
            const hcp = await wallet.invoke.getHcpClient();
            switch (change.kind) {
                case 'add': {
                    // entries.list names the Context Subject: the profile's stored DID
                    // (normally its did:key), not the did:web that getProfile returns.
                    const { subject } = await queryClient.fetchQuery({
                        queryKey: [...key, 'entries'],
                        queryFn: () => hcp.entries.list.query({}),
                    });
                    return hcp.entries.create.mutate({ ...change.input, subject });
                }
                case 'edit':
                    return hcp.entries.revise.mutate(change.input);
                case 'remove':
                    return hcp.entries.withdraw.mutate({
                        entryId: change.entryId,
                        reason: 'Removed by the person',
                    });
                case 'accept':
                    return hcp.entries.accept.mutate({
                        entryId: change.entryId,
                        version: change.version,
                    });
                case 'dismiss':
                    return hcp.entries.withdraw.mutate({
                        entryId: change.entryId,
                        reason: 'Suggestion dismissed by the person',
                    });
                case 'allow':
                    return hcp.grants.create.mutate(change.input);
                case 'revoke':
                    return hcp.grants.revoke.mutate({ grantId: change.grantId });
                default: {
                    const _exhaustive: never = change;
                    return _exhaustive;
                }
            }
        },
        // Pin the key when the change starts: useMutation swaps in new callbacks on every
        // render, so a profile switch mid-change would otherwise refresh the wrong profile.
        onMutate: () => ({ key }),
        onSuccess: (_result, _change, pinned) =>
            queryClient.invalidateQueries({ queryKey: pinned?.key ?? key }),
    });
};
