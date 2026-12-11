import React, { useEffect, useState } from 'react';
import {
    CredentialCategoryEnum,
    ToastTypeEnum,
    getLogger,
    useGetCurrentLCNUser,
    useToast,
    useWallet,
} from 'learn-card-base';
import { getDefaultCategoryForCredential } from 'learn-card-base/helpers/credentialHelpers';
import { getBespokeLearnCard } from 'learn-card-base/helpers/walletHelpers';
import type { ClrNormalizedRecord } from 'learn-card-base/helpers/credentials/clr/types';
import EndorsementCard from '../boost-endorsements/EndorsementCard';
import EndorsementFullView from '../boost-endorsements/EndorsementsList/EndorsementFullView';
import { ClrRecordDrawerSection } from '../clr-transcript/ClrRecordDrawerSection';
import {
    getClrRecordEndorsementTarget,
    type ClrChildEndorsementTarget,
} from './clrChildEndorsementTarget';
import {
    isEndorsementOfClrChild,
    readSharedClrChildEndorsements,
    setSharedClrChildEndorsement,
    type ClrChildSharedEndorsement,
    type ClrEndorsementShareAccess,
} from './clrChildEndorsementSharing';
import * as m from '../../paraglide/messages.js';

export type ClrEndorsementView =
    { kind: 'owner' } | { kind: 'shared'; access: ClrEndorsementShareAccess };

type OwnerEntry = ClrChildSharedEndorsement & { id: string; visible: boolean };
const log = getLogger('clr-child-endorsements');

const ClrChildEndorsements = ({
    view,
    learnerDid,
    record,
    parentTitle,
}: {
    view: ClrEndorsementView;
    learnerDid?: string;
    record?: ClrNormalizedRecord;
    parentTitle: string;
}) => {
    const [selection, setSelection] = useState<{
        record: ClrNormalizedRecord | undefined;
        target?: ClrChildEndorsementTarget;
    }>();
    useEffect(() => {
        let active = true;
        void getClrRecordEndorsementTarget(record, learnerDid).then(
            target => {
                if (active) setSelection({ record, target });
            },
            error => {
                log.warn('clr.endorsement.target.unavailable', error);
                if (active) setSelection({ record });
            }
        );
        return () => {
            active = false;
        };
    }, [record, learnerDid]);

    const { currentLCNUser } = useGetCurrentLCNUser();
    const owner =
        view.kind === 'owner' &&
        learnerDid &&
        currentLCNUser &&
        'did' in currentLCNUser &&
        currentLCNUser.did === learnerDid;
    if (view.kind === 'owner' && !owner) return null;
    if (!selection || selection.record !== record) return null;
    if (!selection.target) {
        return owner ? (
            <p className="text-sm text-grayscale-600">{m['endorsement.child.unavailable']()}</p>
        ) : null;
    }
    return view.kind === 'owner' ? (
        <OwnedEndorsements
            key={selection.target.id}
            target={selection.target}
            parentTitle={parentTitle}
        />
    ) : (
        <SharedEndorsements
            key={selection.target.id}
            target={selection.target}
            access={view.access}
        />
    );
};

const OwnedEndorsements = ({
    target,
    parentTitle,
}: {
    target: ClrChildEndorsementTarget;
    parentTitle: string;
}) => {
    const { initWallet } = useWallet();
    const { presentToast } = useToast();
    const [entries, setEntries] = useState<OwnerEntry[]>([]);
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const [attempt, setAttempt] = useState(0);
    const [deletingId, setDeletingId] = useState<string>();
    const categoryType = getDefaultCategoryForCredential(
        target.credential
    ) as CredentialCategoryEnum;

    useEffect(() => {
        let active = true;
        const load = async () => {
            const wallet = await initWallet();
            const [records, visibleIds] = await Promise.all([
                wallet.index.LearnCloud.get({ originalCredentialId: target.id }),
                wallet.invoke.getOwnedClrEndorsementVisibility(target.id),
            ]);
            const visible = new Set(visibleIds);
            const matches = await Promise.all(
                records.map(async record => {
                    if (!record.id) return undefined;
                    const endorsement = await wallet.read.get(record.uri);
                    if (!isEndorsementOfClrChild(endorsement, target.id)) return undefined;
                    const relationship = record.relationship as OwnerEntry['relationship'];
                    return {
                        id: record.id,
                        visible: visible.has(record.id),
                        endorsement,
                        relationship,
                    };
                })
            );
            if (!active) return;
            setEntries(matches.filter(entry => entry !== undefined));
            setStatus('ready');
        };
        void load().catch(error => {
            log.warn('clr.endorsement.owner.load-failed', error);
            if (active) setStatus('error');
        });
        return () => {
            active = false;
        };
    }, [target, attempt]);

    const changeVisibility = async (entry: OwnerEntry, visible: boolean): Promise<boolean> => {
        try {
            const wallet = await initWallet();
            await setSharedClrChildEndorsement(
                wallet.invoke,
                target,
                entry.id,
                visible ? entry : null
            );
            setEntries(previous =>
                previous.map(item => (item.id === entry.id ? { ...item, visible } : item))
            );
            return true;
        } catch (error) {
            log.warn('clr.endorsement.visibility-failed', error);
            presentToast(m['endorsement.child.saveFailed'](), { type: ToastTypeEnum.Error });
            return false;
        }
    };
    const removeEndorsement = async (entry: OwnerEntry) => {
        setDeletingId(entry.id);
        try {
            if (!(await changeVisibility(entry, false))) return;
            const wallet = await initWallet();
            if (!(await wallet.index.LearnCloud.remove(entry.id)))
                throw new Error('Unable to remove endorsement');
            setEntries(previous => previous.filter(item => item.id !== entry.id));
        } catch (error) {
            log.warn('clr.endorsement.remove-failed', error);
            presentToast(m['endorsement.child.saveFailed'](), { type: ToastTypeEnum.Error });
        } finally {
            setDeletingId(undefined);
        }
    };

    return (
        <ClrRecordDrawerSection title={m['endorsement.child.title']()}>
            <div className="space-y-4">
                <EndorsementCard
                    credential={target.credential}
                    categoryType={categoryType}
                    clrChild={{ targetId: target.id, parentTitle }}
                />
                {status === 'loading' && (
                    <p role="status" className="text-sm text-grayscale-600">
                        {m['common.loading']()}
                    </p>
                )}
                {status === 'error' && (
                    <button
                        type="button"
                        className="self-start text-sm text-grayscale-900 underline"
                        onClick={() => {
                            setStatus('loading');
                            setAttempt(value => value + 1);
                        }}
                    >
                        {m['endorsement.child.loadFailed']()}
                    </button>
                )}
                {status === 'ready' && entries.length > 0 && (
                    <div className="divide-y divide-grayscale-200 border-t border-grayscale-200">
                        {entries.map(entry => (
                            <EndorsementFullView
                                key={entry.id}
                                credential={target.credential}
                                categoryType={categoryType}
                                endorsement={entry.endorsement}
                                metadata={{
                                    id: entry.id,
                                    relationship: entry.relationship,
                                    visibility: entry.visible ? 'public' : 'private',
                                }}
                                onChangeVisibility={visible => changeVisibility(entry, visible)}
                                showDeleteButton
                                readOnly={deletingId === entry.id}
                                handleDeleteEndorsement={() => void removeEndorsement(entry)}
                                drawer
                            />
                        ))}
                    </div>
                )}
            </div>
        </ClrRecordDrawerSection>
    );
};

const SharedEndorsements = ({
    target,
    access,
}: {
    target: ClrChildEndorsementTarget;
    access: ClrEndorsementShareAccess;
}) => {
    const [entries, setEntries] = useState<ClrChildSharedEndorsement[]>([]);
    useEffect(() => {
        let active = true;
        setEntries([]);
        void getBespokeLearnCard('a')
            .then(wallet => readSharedClrChildEndorsements(wallet, target, access))
            .then(endorsements => {
                if (active) setEntries(endorsements);
            })
            .catch(error => log.warn('clr.endorsement.shared.load-failed', error));
        return () => {
            active = false;
        };
    }, [target, access]);

    if (!entries.length) return null;
    return (
        <ClrRecordDrawerSection title={m['endorsement.child.title']()}>
            <div className="space-y-3">
                {entries.map((entry, index) => (
                    <details key={entry.endorsement.id ?? index}>
                        <summary className="cursor-pointer rounded-sm text-sm font-medium text-grayscale-900 focus-visible:outline-2 focus-visible:outline-emerald-600">
                            {entry.endorsement.name || m['endorsement.child.view']()}
                        </summary>
                        <EndorsementFullView
                            credential={target.credential}
                            endorsement={entry.endorsement}
                            metadata={{ relationship: entry.relationship, visibility: 'public' }}
                            readOnly
                            drawer
                        />
                    </details>
                ))}
            </div>
        </ClrRecordDrawerSection>
    );
};

export default ClrChildEndorsements;
