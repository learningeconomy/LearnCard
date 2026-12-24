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
 * Direct-grant access after a memory read/write change. Preserves existing write actions per
 * category so toggling read access never promotes read-only or newly readable categories to
 * read+write, and keeps write access alive even when every read area is turned off.
 */
export const nextDirectMemoryAccess = (params: {
    existingAccess: HcpGrant['access'];
    nextReadCategories: readonly string[];
    hasWrite: boolean;
}): GrantAccessDetail[] => {
    const { existingAccess, nextReadCategories, hasWrite } = params;
    const copyPurposes = (purposes: HcpGrant['access'][number]['purposes']) =>
        purposes.map(p => ({ code: p.code, description: p.description }));
    const defaultPurposes = existingAccess[0]
        ? copyPurposes(existingAccess[0].purposes)
        : DEFAULT_PURPOSES;

    const uniqueReads: string[] = [];
    const readSet = new Set<string>();
    for (const cat of nextReadCategories) {
        if (!readSet.has(cat)) {
            readSet.add(cat);
            uniqueReads.push(cat);
        }
    }

    if (!hasWrite) {
        return uniqueReads.length > 0
            ? [{ categories: uniqueReads, actions: ['read'], purposes: defaultPurposes }]
            : [];
    }

    const existingWriteCats: string[] = [];
    const existingWriteSet = new Set<string>();
    const writePurposesByCat = new Map<string, GrantAccessDetail['purposes']>();
    for (const detail of existingAccess) {
        if (!detail.actions.includes('write')) continue;
        const p = copyPurposes(detail.purposes);
        for (const cat of detail.categories) {
            if (!existingWriteSet.has(cat)) {
                existingWriteSet.add(cat);
                existingWriteCats.push(cat);
                writePurposesByCat.set(cat, p);
            }
        }
    }

    // No prior write categories (e.g., user explicitly enabled write from 'off').
    if (existingWriteCats.length === 0) {
        if (uniqueReads.length > 0) {
            return [
                {
                    categories: uniqueReads,
                    actions: ['read', 'write'],
                    purposes: defaultPurposes,
                },
            ];
        }
        return [
            {
                categories: [AREA_CATEGORY.howITalk],
                actions: ['write'],
                purposes: defaultPurposes,
            },
        ];
    }

    const bothCats = uniqueReads.filter(cat => existingWriteSet.has(cat));
    const readOnlyCats = uniqueReads.filter(cat => !existingWriteSet.has(cat));
    const writeOnlyCats = existingWriteCats.filter(cat => !readSet.has(cat));

    const next: GrantAccessDetail[] = [];
    if (bothCats.length > 0) {
        next.push({
            categories: bothCats,
            actions: ['read', 'write'],
            purposes: writePurposesByCat.get(bothCats[0]) ?? defaultPurposes,
        });
    }
    if (readOnlyCats.length > 0) {
        next.push({
            categories: readOnlyCats,
            actions: ['read'],
            purposes: defaultPurposes,
        });
    }
    if (writeOnlyCats.length > 0) {
        next.push({
            categories: writeOnlyCats,
            actions: ['write'],
            purposes: writePurposesByCat.get(writeOnlyCats[0]) ?? defaultPurposes,
        });
    }
    return next;
};

/**
 * Keeps non-OAuth contract HCP grants in sync with the person's updated ConsentFlow terms:
 * - If no HCP categories remain, revokes active grants.
 * - If active grants exist, re-issues them (preserving their expiry).
 * - If no active grant remains (e.g. after disabling all areas previously), creates a fresh
 *   contract grant from the contract's current offer and updated live terms.
 */
export const syncContractHcpGrants = async (params: {
    wallet: Awaited<ReturnType<ReturnType<typeof useWallet>['initWallet']>>;
    app: ConnectedApp;
    record: NonNullable<ConnectedApp['contract']>;
    chosenCats: readonly string[];
}): Promise<void> => {
    const { wallet, app, record, chosenCats } = params;
    if (app.isOAuthClient) return;

    const activeGrants = app.hcpGrants.filter(g => g.status === 'active');
    if (chosenCats.length === 0) {
        if (activeGrants.length === 0) return;
        const hcp = await wallet.invoke.getHcpClient();
        for (const grant of activeGrants) {
            await hcp.grants.revoke.mutate({ grantId: grant.grantId });
        }
        return;
    }

    const hcp = await wallet.invoke.getHcpClient();
    if (activeGrants.length > 0) {
        for (const grant of activeGrants) {
            await hcp.grants.create.mutate({
                client: { id: grant.client.id, name: grant.client.name },
                reissue: true,
                source: {
                    type: 'consentflow',
                    contractUri: record.contract.uri,
                    contractVersion:
                        grant.source.type === 'consentflow' ? grant.source.contractVersion : 1,
                    termsUri: record.uri,
                },
            });
        }
        return;
    }

    const offer = await hcp.grants.offer.query({ contractUri: record.contract.uri });
    const priorClientIds = new Set(app.hcpGrants.map(g => g.client.id));
    const matchedPrior =
        priorClientIds.size > 0 ? offer.agents.filter(agent => priorClientIds.has(agent)) : [];
    const targetAgents = matchedPrior.length > 0 ? matchedPrior : offer.agents;
    for (const agent of targetAgents) {
        await hcp.grants.create.mutate({
            client: { id: agent, name: record.contract.name },
            source: {
                type: 'consentflow',
                contractUri: record.contract.uri,
                contractVersion: offer.version,
                termsUri: record.uri,
            },
        });
    }
};

const FRESH_TEMPORARY_MS = 4 * 60 * 60 * 1000;

/**
 * Grant type + expiry for a re-created direct grant. Keeps the template's type and exact
 * expiry while that expiry is still in the future (or the grant is persistent). An expired
 * temporary template gets a fresh 4 hour expiry instead of its past one.
 */
export const nextDirectGrantExpiry = (
    template: Pick<HcpGrant, 'grantType' | 'expiresAt'> | undefined,
    now: number = Date.now()
): { grantType: 'persistent' | 'temporary'; expiresAt?: string } => {
    if (!template) return { grantType: 'temporary' };
    if (template.grantType === 'persistent') return { grantType: 'persistent' };
    if (!template.expiresAt) return { grantType: 'temporary' };
    if (Date.parse(template.expiresAt) > now) {
        return { grantType: 'temporary', expiresAt: template.expiresAt };
    }
    return { grantType: 'temporary', expiresAt: new Date(now + FRESH_TEMPORARY_MS).toISOString() };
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

        await syncContractHcpGrants({
            wallet,
            app,
            record,
            chosenCats: nextTerms.hcp?.categories ?? [],
        });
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
        const existingAccess =
            activeGrants.length > 0
                ? (activeGrants.flatMap(g => g.access) as HcpGrant['access'])
                : (template?.access ?? []);
        const nextCategories = [...nextAreas].map(id => AREA_CATEGORY[id]);
        const nextAccess = nextDirectMemoryAccess({
            existingAccess,
            nextReadCategories: nextCategories,
            hasWrite: app.memoryWriteMode !== 'off',
        });

        if (nextAccess.length > 0) {
            // Keep the active grant's type and exact expiry. With no active grant left the
            // template is an expired grant, so issue a fresh temporary grant (4 hours, the
            // duration the editor preselects for an expired grant) instead of a past expiry.
            const { grantType, expiresAt } = nextDirectGrantExpiry(template);
            const canWrite =
                activeGrants.length > 0
                    ? activeGrants.some(g => g.canWrite)
                    : (template?.canWrite ?? false);
            await hcp.grants.create.mutate({
                client: { id: app.directClientDid, name: app.name },
                access: nextAccess,
                grantType,
                ...(expiresAt ? { expiresAt } : {}),
                canWrite,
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
        // A multi-app update can fail partway, so refresh caches on failure too.
        onSettled: invalidateAll,
    });

    return { toggleAreaForApp, applyUniversalDefaults };
};
