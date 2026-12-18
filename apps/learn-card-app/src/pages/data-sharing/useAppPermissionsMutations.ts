import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ConsentFlowTerms } from '@learncard/types';
import { switchedProfileStore, useWallet } from 'learn-card-base';
import type { HcpGrant } from 'learn-card-base/hcp/useHcp';
import { loadContractAudience } from 'learn-card-base/hooks/consentAudience';

import { AREA_CATEGORY, type AreaId } from '../hcp/your-info/areas';
import { toggleHcpCategory } from '../consentFlow/hcpTerms';
import { DEFAULT_PURPOSE_CODE } from '../hcp/consentLink';
import {
    PASSPORT_CATEGORIES,
    passportCategoryForContractKey,
    type ConnectedApp,
    type GrantDurationOption,
    type PassportCategoryId,
    type WriteMode,
} from './dataSharingModel';

export type AppPermissionsDraft = {
    memoryReadAreas: AreaId[];
    memoryWriteMode: WriteMode;
    passportRead: PassportCategoryId[];
    passportWrite: Partial<Record<PassportCategoryId, WriteMode>>;
    duration: GrantDurationOption;
};

export const initialDraftForApp = (app: ConnectedApp): AppPermissionsDraft => ({
    memoryReadAreas: [...app.memoryReadAreas],
    memoryWriteMode: app.memoryWriteMode,
    passportRead: [...app.passportRead],
    passportWrite: { ...app.passportWrite },
    duration: durationFromExpiresAt(app.expiresAt),
});

export const durationFromExpiresAt = (expiresAt: string | null): GrantDurationOption => {
    if (!expiresAt) return 'ongoing';
    const remainingMs = Date.parse(expiresAt) - Date.now();
    if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '4h';
    const hours = remainingMs / (60 * 60 * 1000);
    if (hours <= 1.5) return '1h';
    if (hours <= 6) return '4h';
    if (hours <= 25) return '24h';
    return 'ongoing';
};

export const isDraftDirty = (app: ConnectedApp, draft: AppPermissionsDraft): boolean => {
    const init = initialDraftForApp(app);
    if (init.duration !== draft.duration) return true;
    if (init.memoryWriteMode !== draft.memoryWriteMode) return true;
    if (init.memoryReadAreas.length !== draft.memoryReadAreas.length) return true;
    if (init.memoryReadAreas.some(a => !draft.memoryReadAreas.includes(a))) return true;
    if (init.passportRead.length !== draft.passportRead.length) return true;
    if (init.passportRead.some(c => !draft.passportRead.includes(c))) return true;
    for (const spec of PASSPORT_CATEGORIES) {
        if ((init.passportWrite[spec.id] ?? 'off') !== (draft.passportWrite[spec.id] ?? 'off')) {
            return true;
        }
    }
    return false;
};

const expiresAtFromDuration = (duration: GrantDurationOption): string | undefined => {
    const now = Date.now();
    if (duration === '1h') return new Date(now + 1 * 60 * 60 * 1000).toISOString();
    if (duration === '4h') return new Date(now + 4 * 60 * 60 * 1000).toISOString();
    if (duration === '24h') return new Date(now + 24 * 60 * 60 * 1000).toISOString();
    return undefined;
};

export const buildUpdatedContractTerms = (
    app: ConnectedApp,
    draft: AppPermissionsDraft
): ConsentFlowTerms => {
    const record = app.contract!;
    const prev = record.terms;
    const offeredRead = record.contract.contract?.read?.credentials?.categories ?? {};
    const offeredWrite = record.contract.contract?.write?.credentials?.categories ?? {};

    const nextReadCats: ConsentFlowTerms['read']['credentials']['categories'] = {
        ...(prev.read?.credentials?.categories ?? {}),
    };
    for (const key of Object.keys(offeredRead)) {
        const spec = passportCategoryForContractKey(key);
        if (!spec) continue;
        const enabled = draft.passportRead.includes(spec.id);
        const existing = nextReadCats[key] ?? {};
        nextReadCats[key] = {
            ...existing,
            sharing: enabled,
            shareAll: enabled ? (existing.shareAll ?? true) : false,
        };
    }

    const nextWriteCats: Record<string, boolean> = {
        ...(prev.write?.credentials?.categories ?? {}),
    };
    const nextCanWrite: Record<string, boolean> = {
        ...(prev.write?.credentials?.canWrite ?? {}),
    };
    for (const [key, meta] of Object.entries(offeredWrite)) {
        const spec = passportCategoryForContractKey(key);
        if (!spec) continue;
        const mode = draft.passportWrite[spec.id] ?? 'off';
        const contractAllowsDirect =
            (meta as { canWrite?: boolean } | undefined)?.canWrite !== false;
        nextWriteCats[key] = mode !== 'off';
        nextCanWrite[key] = mode === 'direct' && contractAllowsDirect;
    }

    const hcpCategories = draft.memoryReadAreas.map(areaId => AREA_CATEGORY[areaId]);

    return {
        ...prev,
        read: {
            ...prev.read,
            credentials: {
                ...(prev.read?.credentials ?? {}),
                categories: nextReadCats,
            },
        },
        write: {
            ...prev.write,
            credentials: {
                ...(prev.write?.credentials ?? {}),
                categories: nextWriteCats,
                canWrite: nextCanWrite,
            },
        },
        ...(record.contract.contract?.hcp ? { hcp: { categories: hcpCategories } } : {}),
    };
};

export type GrantAccessDetail = {
    categories: string[];
    actions: ('read' | 'write')[];
    purposes: { code: string; description: string }[];
};

const DEFAULT_PURPOSES = [{ code: DEFAULT_PURPOSE_CODE, description: 'Personalize experience' }];

const copyAccess = (access: HcpGrant['access']): GrantAccessDetail[] =>
    access.map(d => ({
        categories: [...d.categories],
        actions: [...d.actions],
        purposes: d.purposes.map(p => ({ code: p.code, description: p.description })),
    }));

/**
 * Adds read access to one category while keeping every existing access detail
 * (write actions included). The category joins an existing read-only detail when
 * there is one; otherwise it gets its own read-only detail so write is not widened.
 */
export const addReadCategoryPreservingAccess = (
    access: HcpGrant['access'],
    category: string
): GrantAccessDetail[] => {
    const next = copyAccess(access);
    if (next.some(d => d.actions.includes('read') && d.categories.includes(category))) return next;
    const readOnly = next.find(d => d.actions.includes('read') && !d.actions.includes('write'));
    if (readOnly) {
        readOnly.categories.push(category);
        return next;
    }
    const purposes = next[0]?.purposes ?? DEFAULT_PURPOSES.map(p => ({ ...p }));
    return [...next, { categories: [category], actions: ['read'], purposes }];
};

export const useAppPermissionsMutations = () => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();

    const invalidateAll = async () => {
        const switchedDid = switchedProfileStore.get.switchedDid() ?? '';
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['hcp', switchedDid] }),
            queryClient.invalidateQueries({ queryKey: ['useConsentedContracts', switchedDid] }),
            queryClient.invalidateQueries({ queryKey: ['useAllContractRequestsForProfile'] }),
        ]);
    };

    const savePermissions = useMutation({
        mutationFn: async (input: { app: ConnectedApp; draft: AppPermissionsDraft }) => {
            const { app, draft } = input;
            const wallet = await initWallet();

            if (app.contract) {
                const record = app.contract;
                const nextTerms = buildUpdatedContractTerms(app, draft);
                const audience = await loadContractAudience(wallet, record.contract.uri);
                await wallet.invoke.updateContractTerms(record.uri, {
                    terms: nextTerms,
                    audienceVersion: audience.audienceVersion,
                });

                // Re-issue non-OAuth contract HCP grants with chosen duration
                if (!app.isOAuthClient && app.hcpGrants.length > 0) {
                    const hcp = await wallet.invoke.getHcpClient();
                    const chosenCats = nextTerms.hcp?.categories ?? [];
                    for (const grant of app.hcpGrants) {
                        if (grant.status !== 'active') continue;
                        if (chosenCats.length === 0) {
                            await hcp.grants.revoke.mutate({ grantId: grant.grantId });
                        } else {
                            await hcp.grants.create.mutate({
                                client: { id: grant.client.id, name: grant.client.name },
                                duration: draft.duration,
                                reissue: true,
                                source: {
                                    type: 'consentflow',
                                    contractUri: record.contract.uri,
                                    contractVersion:
                                        grant.source.type === 'consentflow'
                                            ? grant.source.contractVersion
                                            : 1,
                                    termsUri: record.uri,
                                },
                            });
                        }
                    }
                }
                return;
            }

            if (app.directClientDid) {
                const hcp = await wallet.invoke.getHcpClient();
                const activeGrants = app.hcpGrants.filter(g => g.status === 'active');
                const template = activeGrants[0] ?? app.hcpGrants[0];
                const purposes =
                    template?.access[0]?.purposes.map(p => ({
                        code: p.code,
                        description: p.description,
                    })) ?? DEFAULT_PURPOSES;

                const readCats = draft.memoryReadAreas.map(id => AREA_CATEGORY[id]);
                const hasWrite = draft.memoryWriteMode !== 'off';
                const access: GrantAccessDetail[] = [];

                if (readCats.length > 0) {
                    access.push({
                        categories: readCats,
                        actions: hasWrite ? ['read', 'write'] : ['read'],
                        purposes,
                    });
                } else if (hasWrite) {
                    access.push({
                        categories: [AREA_CATEGORY.howITalk],
                        actions: ['write'],
                        purposes,
                    });
                }

                if (access.length > 0) {
                    const isOngoing = draft.duration === 'ongoing';
                    await hcp.grants.create.mutate({
                        client: { id: app.directClientDid, name: app.name },
                        access,
                        grantType: isOngoing ? 'persistent' : 'temporary',
                        ...(!isOngoing ? { expiresAt: expiresAtFromDuration(draft.duration) } : {}),
                        canWrite: draft.memoryWriteMode === 'direct',
                        source: { type: 'direct' },
                    });
                }

                for (const g of activeGrants) {
                    await hcp.grants.revoke.mutate({ grantId: g.grantId });
                }
            }
        },
        onSuccess: invalidateAll,
    });

    const revokeApp = useMutation({
        mutationFn: async (app: ConnectedApp) => {
            const wallet = await initWallet();
            const hcp = await wallet.invoke.getHcpClient();

            for (const grant of app.hcpGrants) {
                if (grant.status === 'active') {
                    await hcp.grants.revoke.mutate({ grantId: grant.grantId });
                }
            }
            if (app.contract) {
                await wallet.invoke.withdrawConsent(app.contract.uri);
            }
        },
        onSuccess: invalidateAll,
    });

    const grantMissingCategory = useMutation({
        mutationFn: async (input: {
            clientDid: string;
            clientName: string;
            category: string;
            app?: ConnectedApp;
        }) => {
            const wallet = await initWallet();
            const app = input.app;

            // Contract-backed apps: widen the person's contract terms, then re-issue the
            // contract grant so the brain enforces the new category. Never replace a
            // contract grant with a direct one.
            if (app?.contract) {
                const record = app.contract;
                const nextTerms = toggleHcpCategory(
                    record.terms,
                    record.contract.contract,
                    input.category,
                    true
                );
                const audience = await loadContractAudience(wallet, record.contract.uri);
                await wallet.invoke.updateContractTerms(record.uri, {
                    terms: nextTerms,
                    audienceVersion: audience.audienceVersion,
                });

                if (!app.isOAuthClient) {
                    const hcp = await wallet.invoke.getHcpClient();
                    for (const grant of app.hcpGrants) {
                        if (grant.status !== 'active') continue;
                        await hcp.grants.create.mutate({
                            client: { id: grant.client.id, name: grant.client.name },
                            reissue: true,
                            source: {
                                type: 'consentflow',
                                contractUri: record.contract.uri,
                                contractVersion:
                                    grant.source.type === 'consentflow'
                                        ? grant.source.contractVersion
                                        : 1,
                                termsUri: record.uri,
                            },
                        });
                    }
                }
                return;
            }

            // Direct grants: re-create with the added read category, preserving the
            // existing write actions, canWrite, grant type and expiry.
            const hcp = await wallet.invoke.getHcpClient();
            const activeGrants = app?.hcpGrants.filter(g => g.status === 'active') ?? [];
            const existing = activeGrants[0];
            const access = existing
                ? addReadCategoryPreservingAccess(existing.access, input.category)
                : [
                      {
                          categories: [input.category],
                          actions: ['read' as const],
                          purposes: DEFAULT_PURPOSES,
                      },
                  ];

            await hcp.grants.create.mutate({
                client: { id: input.clientDid, name: input.clientName },
                access,
                grantType: existing?.grantType ?? 'temporary',
                ...(existing?.grantType === 'temporary' && existing.expiresAt
                    ? { expiresAt: existing.expiresAt }
                    : {}),
                ...(existing ? { canWrite: existing.canWrite } : {}),
                source: { type: 'direct' },
            });
            for (const grant of activeGrants) {
                await hcp.grants.revoke.mutate({ grantId: grant.grantId });
            }
        },
        onSuccess: invalidateAll,
    });

    return { savePermissions, revokeApp, grantMissingCategory };
};
