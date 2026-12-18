import { useMutation, useQueryClient } from '@tanstack/react-query';
import { switchedProfileStore, useWallet } from 'learn-card-base';
import type { HcpGrant } from 'learn-card-base/hcp/useHcp';

import { AREA_CATEGORY, type AreaId } from '../hcp/your-info/areas';
import { DEFAULT_PURPOSE_CODE } from '../hcp/consentLink';
import { toggleHcpCategory } from '../consentFlow/hcpTerms';
import { loadContractAudience } from 'learn-card-base/hooks/consentAudience';
import type { ConnectedApp, UniversalSharingUpdate } from './dataSharingModel';
import type { GrantAccessDetail } from './useAppPermissionsMutations';

const DEFAULT_PURPOSES = [{ code: DEFAULT_PURPOSE_CODE, description: 'Personalize experience' }];

/**
 * Direct-grant access after a memory read change. Write access survives even when
 * every read area is turned off: a combined read+write detail becomes a write-only
 * detail (same fallback as the app permissions editor).
 */
export const nextDirectMemoryAccess = (params: {
    existingAccess: HcpGrant['access'];
    nextReadCategories: readonly string[];
    hasWrite: boolean;
}): GrantAccessDetail[] => {
    const { existingAccess, nextReadCategories, hasWrite } = params;
    const copyPurposes = (purposes: HcpGrant['access'][number]['purposes']) =>
        purposes.map(p => ({ code: p.code, description: p.description }));
    const purposes = existingAccess[0]
        ? copyPurposes(existingAccess[0].purposes)
        : DEFAULT_PURPOSES;
    const writeOnly = existingAccess.filter(
        d => d.actions.includes('write') && !d.actions.includes('read')
    );

    const next: GrantAccessDetail[] = [];
    if (nextReadCategories.length > 0) {
        next.push({
            categories: [...nextReadCategories],
            actions: hasWrite ? ['read', 'write'] : ['read'],
            purposes,
        });
    } else if (hasWrite && writeOnly.length === 0) {
        next.push({ categories: [AREA_CATEGORY.howITalk], actions: ['write'], purposes });
    }
    for (const d of writeOnly) {
        next.push({
            categories: [...d.categories],
            actions: ['write'],
            purposes: copyPurposes(d.purposes),
        });
    }
    return next;
};

const applyMemoryReadChange = async (params: {
    wallet: Awaited<ReturnType<ReturnType<typeof useWallet>['initWallet']>>;
    app: ConnectedApp;
    areaIds: readonly AreaId[];
    allow: boolean;
}): Promise<void> => {
    const { wallet, app, areaIds, allow } = params;

    if (app.contract) {
        const record = app.contract;
        let nextTerms = record.terms;
        for (const areaId of areaIds) {
            nextTerms = toggleHcpCategory(
                nextTerms,
                record.contract.contract,
                AREA_CATEGORY[areaId],
                allow
            );
        }

        const audience = await loadContractAudience(wallet, record.contract.uri);
        await wallet.invoke.updateContractTerms(record.uri, {
            terms: nextTerms,
            audienceVersion: audience.audienceVersion,
        });

        // Re-issue non-OAuth contract HCP grants so the brain enforces the updated categories immediately.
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
        const nextAreas = new Set<AreaId>(app.memoryReadAreas);
        for (const areaId of areaIds) {
            if (allow) nextAreas.add(areaId);
            else nextAreas.delete(areaId);
        }

        const template = activeGrants[0] ?? app.hcpGrants[0];
        const nextCategories = [...nextAreas].map(id => AREA_CATEGORY[id]);
        const nextAccess = nextDirectMemoryAccess({
            existingAccess: template?.access ?? [],
            nextReadCategories: nextCategories,
            hasWrite: app.memoryWriteMode !== 'off',
        });

        if (nextAccess.length > 0) {
            await hcp.grants.create.mutate({
                client: { id: app.directClientDid, name: app.name },
                access: nextAccess,
                grantType: template?.grantType ?? 'temporary',
                ...(template?.grantType === 'temporary' && template.expiresAt
                    ? { expiresAt: template.expiresAt }
                    : {}),
                canWrite: template?.canWrite ?? false,
                source: { type: 'direct' },
            });
        }

        for (const oldGrant of activeGrants) {
            await hcp.grants.revoke.mutate({ grantId: oldGrant.grantId });
        }
    }
};

export const useAreaSharingMutations = () => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();

    const invalidateAll = async () => {
        const switchedDid = switchedProfileStore.get.switchedDid() ?? '';
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['hcp', switchedDid] }),
            queryClient.invalidateQueries({ queryKey: ['useConsentedContracts', switchedDid] }),
        ]);
    };

    const toggleAreaForApp = useMutation({
        mutationFn: async (input: { app: ConnectedApp; areaId: AreaId; allow: boolean }) => {
            const wallet = await initWallet();
            await applyMemoryReadChange({
                wallet,
                app: input.app,
                areaIds: [input.areaId],
                allow: input.allow,
            });
        },
        onSuccess: invalidateAll,
    });

    const applyUniversalDefaults = useMutation({
        mutationFn: async (updates: readonly UniversalSharingUpdate[]) => {
            const wallet = await initWallet();
            for (const update of updates) {
                await applyMemoryReadChange({
                    wallet,
                    app: update.app,
                    areaIds: update.areaIds,
                    allow: update.allow,
                });
            }
        },
        onSuccess: invalidateAll,
    });

    return { toggleAreaForApp, applyUniversalDefaults };
};
