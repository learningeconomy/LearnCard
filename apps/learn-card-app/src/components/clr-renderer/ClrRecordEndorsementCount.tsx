import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useWallet } from 'learn-card-base';
import { useIsClrOwner } from './useIsClrOwner';
import { getLogger } from 'learn-card-base/logging/logger';
import { getBespokeLearnCard } from 'learn-card-base/helpers/walletHelpers';
import type { ClrNormalizedRecord } from 'learn-card-base/helpers/credentials/clr/types';
import { EndorsementThumb } from 'learn-card-base/svgs/EndorsementThumb';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import * as m from '../../paraglide/messages.js';
import { formatLocaleNumber } from '../../i18n/formatters';
import type { ClrEndorsementView } from './ClrChildEndorsements';
import { getClrRecordEndorsementTarget } from './clrChildEndorsementTarget';
import {
    isEndorsementOfClrChild,
    readSharedClrEndorsementCounts,
    type ClrEndorsementShareAccess,
} from './clrChildEndorsementSharing';

const CountsContext = createContext<ReadonlyMap<string, number> | undefined>(undefined);
const log = getLogger('clr-record-endorsement-counts');

const readOwnerCounts = async (wallet: BespokeLearnCard, targetIds: string[]) => {
    const counts = new Map<string, number>();
    const eligible = new Set(targetIds);
    // Use a bounded $in query over the private index rather than a request per empty item.
    for (let i = 0; i < targetIds.length; i += 20) {
        const rows = await wallet.index.LearnCloud.get({
            originalCredentialId: { $in: targetIds.slice(i, i + 20) },
        });
        await Promise.allSettled(
            rows.map(async row => {
                const id = row.originalCredentialId;
                if (!row.id || typeof id !== 'string' || !eligible.has(id)) return;
                if (!isEndorsementOfClrChild(await wallet.read.get(row.uri), id)) return;
                counts.set(id, (counts.get(id) ?? 0) + 1);
            })
        );
    }
    return counts;
};

export const ClrRecordEndorsementCounts = ({
    records,
    learnerDid,
    view,
    revision,
    children,
}: React.PropsWithChildren<{
    records: readonly ClrNormalizedRecord[];
    learnerDid?: string;
    view: ClrEndorsementView;
    revision: number;
}>) => {
    const owner = useIsClrOwner(view.kind === 'owner' ? learnerDid : undefined);
    const { initWallet } = useWallet();
    const initWalletRef = useRef(initWallet);
    useEffect(() => {
        initWalletRef.current = initWallet;
    }, [initWallet]);

    const { linkSecret, passcode, getAccessToken, getBatches, share } =
        view.kind === 'shared' ? view.access : {};
    const shareKind = share?.kind;
    const shareId = share?.id;
    const contentVersion = share?.kind === 'managed' ? share.contentVersion : undefined;
    const envelopeIv = share?.kind === 'managed' ? share.envelopeIv : undefined;
    const scope = useMemo(() => {
        const access: ClrEndorsementShareAccess | undefined =
            linkSecret && shareId && shareKind
                ? {
                      linkSecret,
                      passcode,
                      getAccessToken,
                      getBatches,
                      share:
                          shareKind === 'managed' && contentVersion !== undefined
                              ? {
                                    kind: 'managed',
                                    id: shareId,
                                    contentVersion,
                                    ...(envelopeIv && { envelopeIv }),
                                }
                              : { kind: 'legacy', id: shareId },
                  }
                : undefined;
        return { records, learnerDid, owner, access };
    }, [
        records,
        learnerDid,
        owner,
        linkSecret,
        passcode,
        getAccessToken,
        getBatches,
        shareKind,
        shareId,
        contentVersion,
        envelopeIv,
    ]);
    const [state, setState] = useState<{
        scope: typeof scope;
        counts: ReadonlyMap<string, number>;
    }>();

    useEffect(() => {
        if (!scope.learnerDid || (!scope.owner && !scope.access)) return;
        let active = true;
        const load = async () => {
            const targets = new Map(
                (
                    await Promise.all(
                        scope.records.map(async record => {
                            const target = await getClrRecordEndorsementTarget(
                                record,
                                scope.learnerDid
                            );
                            return target ? ([record.id, target] as const) : undefined;
                        })
                    )
                ).filter(entry => entry !== undefined)
            );
            if (!active || !targets.size) return;
            const targetIds = [...new Set([...targets.values()].map(target => target.id))];
            let countsByTarget: ReadonlyMap<string, number>;
            if (scope.owner) {
                const wallet = await initWalletRef.current();
                countsByTarget = await readOwnerCounts(wallet, targetIds);
            } else if (scope.access) {
                const wallet = await getBespokeLearnCard('a');
                const visible = await readSharedClrEndorsementCounts(
                    wallet,
                    targetIds,
                    scope.access,
                    scope.learnerDid
                );
                countsByTarget = new Map(visible.map(({ targetId, count }) => [targetId, count]));
            } else {
                return;
            }
            const counts = new Map<string, number>();
            for (const [id, target] of targets) {
                const count = countsByTarget.get(target.id);
                if (count) counts.set(id, count);
            }
            if (active) setState({ scope, counts });
        };
        void load().catch(error => log.warn('clr.endorsement.counts.load-failed', error));
        return () => {
            active = false;
        };
    }, [scope, revision]);

    return (
        <CountsContext.Provider value={state?.scope === scope ? state.counts : undefined}>
            {children}
        </CountsContext.Provider>
    );
};

export const ClrRecordEndorsementCount = ({ recordId }: { recordId: string }) => {
    const count = useContext(CountsContext)?.get(recordId);
    if (!count) return null;
    const formatted = formatLocaleNumber(count);
    const label = m['endorsement.child.count']({ count: formatted });
    return (
        <span
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-grayscale-100 px-2 py-0.5 text-xs font-medium text-grayscale-700"
            title={label}
        >
            <span className="sr-only">{label}</span>
            <span aria-hidden="true" className="inline-flex items-center gap-1">
                <EndorsementThumb className="size-3" />
                {formatted}
            </span>
        </span>
    );
};
