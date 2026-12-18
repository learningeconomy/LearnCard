import React, { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { ArrowLeft, ChevronRight, ExternalLink, Unlink } from 'lucide-react';
import type { ConsentFlowTerms } from '@learncard/types';
import {
    ModalTypes,
    ToastTypeEnum,
    getLogger,
    isLearnCardAiPassportContractUri,
    useModal,
    useToast,
    useWallet,
    useWithdrawConsent,
} from 'learn-card-base';
import { useBrandingConfig } from 'learn-card-base/config/TenantConfigProvider';
import { useConsentedContracts } from 'learn-card-base/hooks/useConsentedContracts';
import { useHcpGrants } from 'learn-card-base/hcp/useHcp';
import { AppToggle } from 'learn-card-base/ui/controls/AppToggle';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { curriedStateSlice } from '@learncard/helpers';

import * as m from '../../../paraglide/messages.js';
import GlassCard from '../components/GlassCard';
import '../dataSharingCenter.scss';
import { classifyContract, groupLabel } from '../components/ConnectedAppsSection';
import type { ConsentedContract } from '../../../components/data-sharing/ConsentedContractRow';
import XApiDataFeedModal from '../../../components/data-sharing/XApiDataFeedModal';
import { AddReferralOutcomeButton } from '../../../components/contract-requests/AddReferralOutcomeButton';
import { ContractAudience } from '../../../components/contract-requests/ContractAudience';
import { useAiConsentToggle } from '../../../hooks/useAiConsentToggle';
import { useContractCategoryInfo } from '../../../hooks/useContractCategoryInfo';
import { localizeCategoryTitle } from '../../../i18n/categoryTitle';
import ConsentFlowReadSharing from '../../consentFlow/ConsentFlowReadSharing';
import ConsentFlowPrivacyAndData from '../../consentFlow/ConsentFlowPrivacyAndData';
import { hasHcpSection } from '../../consentFlow/hcpTerms';
import {
    earliestEnd,
    isGrantDuration,
    type GrantDuration,
} from 'learn-card-base/hcp/grantDuration';
import GrantDurationPicker from '../../hcp/GrantDurationPicker';
import { isVerifiableDataContractCategory } from '../../../helpers/contract.helpers';
import { useHcpEnabled } from '../../hcp/useHcpEnabled';
import { HcpError, HcpLoading } from '../../hcp/HcpStates';
import AppHcpActivity from './AppHcpActivity';
import SegmentedControl from './SegmentedControl';
import { useAppGrantEditor, type GrantEditor } from './useAppGrantEditor';
import {
    appInitials,
    applyEdits,
    areaRows,
    areaTitle,
    credentialWriteRows,
    heldGrantDuration,
    hcpAccessEndsAt,
    untilText,
    withArea,
    withWriteMode,
    writeModeLabel,
    yourInfoWriteMode,
    type CredentialWriteRow,
} from './appDetailModel';

const log = getLogger('app-detail-page');

const BackRow: React.FC = () => {
    const navigate = useNavigate();
    const location = useLocation();
    // 'default' is the router's first entry: the page was opened directly (an outside link
    // or a reload), so going back would leave the app. Go to Privacy & Data instead.
    const openedHere = location.key === 'default';
    return (
        <button
            type="button"
            onClick={() => (openedHere ? navigate('/privacy-and-data') : navigate(-1))}
            className="-ms-2 flex min-h-11 items-center gap-1 self-start rounded-xl px-2 text-sm font-medium text-grayscale-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-grayscale-900"
        >
            <ArrowLeft aria-hidden="true" className="h-[22px] w-[22px] rtl:rotate-180" />
            {m['settings.privacyTitle']()}
        </button>
    );
};

const StatusPill: React.FC<{ needsReview: boolean }> = ({ needsReview }) => (
    <span
        className={`rounded-full px-2 py-0.5 text-xs ${
            needsReview ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-701'
        }`}
    >
        {needsReview ? m['consentUpdate.needsReview']() : m['consentFlow.status.active']()}
    </span>
);

export const PrivateTag: React.FC = () => (
    <span className="rounded-full border border-grayscale-300 bg-grayscale-100 px-2 py-0.5 text-xs text-grayscale-600">
        {m['appDetail.private']()}
    </span>
);

const SectionHeader: React.FC<{ id: string; title: string; subtitle?: string }> = ({
    id,
    title,
    subtitle,
}) => (
    <div className="flex flex-col gap-1 px-1">
        <h2 id={id} className="text-[15px] font-semibold leading-normal text-grayscale-900">
            {title}
        </h2>
        {subtitle && <p className="text-sm leading-normal text-grayscale-600">{subtitle}</p>}
    </div>
);

/** What it can see: one toggle per area, all eight in order. */
const YourInfoAreas: React.FC<{ record: ConsentedContract; editor: GrantEditor }> = ({
    record,
    editor,
}) => {
    const contract = record.contract.contract;
    const app = record.contract.name;
    const rows = areaRows(editor.terms, contract);
    return (
        <GlassCard className="p-4" data-testid="app-detail-your-info">
            <h3 className="text-[15px] font-semibold leading-normal text-grayscale-900">
                {m['hcp.access.title']()}
            </h3>
            {/* One choice per area covers reading and suggesting, so say that off stops both. */}
            {rows.some(row => row.alsoSuggests) && (
                <p className="text-xs leading-normal text-grayscale-600">
                    {m['appDetail.offStopsSuggestions']({ app })}
                </p>
            )}
            <ul className="mt-1 flex flex-col">
                {rows.map(row => {
                    const title = areaTitle(row.id);
                    return (
                        <li
                            key={row.id}
                            className="flex items-center justify-between gap-2 border-b border-grayscale-200 py-2.5 last:border-b-0"
                        >
                            <div className="flex min-w-0 flex-col">
                                <span className="flex items-center gap-2 text-sm text-grayscale-900">
                                    {title}
                                    {row.private && <PrivateTag />}
                                </span>
                                {!row.requested && (
                                    <span className="text-xs text-grayscale-600">
                                        {row.suggestOnly
                                            ? m['appDetail.suggestOnlyArea']({ app })
                                            : m['appDetail.notRequested']({ app })}
                                    </span>
                                )}
                            </div>
                            <span className="flex min-h-11 items-center">
                                <AppToggle
                                    mode="ios"
                                    color="emerald-700"
                                    checked={row.on}
                                    disabled={!row.requested || editor.saving}
                                    aria-label={
                                        row.private
                                            ? m['appDetail.privateAreaLabel']({ area: title, app })
                                            : m['appDetail.areaLabel']({ area: title, app })
                                    }
                                    onCheckedChange={on =>
                                        void editor.save(terms =>
                                            withArea(terms, contract, row, on)
                                        )
                                    }
                                />
                            </span>
                        </li>
                    );
                })}
            </ul>
        </GlassCard>
    );
};

/**
 * Opens the full contract editor, for profile details and verifiable data. It opens on
 * the terms on screen (with any change still saving) and its save goes through the page's
 * queue as just what it changed, so it can't undo a change saved meanwhile.
 */
const openFullEditor = (
    newModal: ReturnType<typeof useModal>['newModal'],
    closeModal: () => void,
    record: ConsentedContract,
    editor: GrantEditor
) =>
    newModal(
        <div className="flex h-[80vh] w-full max-w-[450px] flex-col overflow-hidden rounded-[20px] bg-white">
            <ConsentFlowPrivacyAndData
                contractDetails={record.contract}
                terms={editor.terms}
                setTerms={() => {}}
                isPostConsent
                embedded
                onSubmitTerms={(edited, initial) =>
                    editor.save(latest => applyEdits(latest, initial, edited))
                }
                termsUri={record.uri}
                ownerDid={record.contract.owner?.did}
                onSaved={closeModal}
                onCancel={closeModal}
            />
        </div>,
        {
            sectionClassName:
                'bg-transparent! shadow-none! max-w-[450px]! h-[80vh]! max-h-[80vh]! overflow-hidden!',
        },
        { desktop: ModalTypes.Center, mobile: ModalTypes.Center }
    );

/** What the contract reads from LearnCard: credential categories, and profile or verifiable data. */
const learnCardReads = (contract: ConsentedContract['contract']['contract']) => {
    const readCategories = Object.keys(contract.read.credentials.categories ?? {});
    return {
        hasCategories: readCategories.some(c => !isVerifiableDataContractCategory(c)),
        hasProfileData:
            Object.keys(contract.read.personal ?? {}).length > 0 ||
            readCategories.some(isVerifiableDataContractCategory),
    };
};

const LearnCardData: React.FC<{ record: ConsentedContract; editor: GrantEditor }> = ({
    record,
    editor,
}) => {
    const { name: brand } = useBrandingConfig();
    const { newModal, closeModal } = useModal();
    const details = record.contract;
    const { hasCategories, hasProfileData } = learnCardReads(details.contract);
    if (!hasCategories && !hasProfileData) return null;

    const read = editor.terms.read;
    // The AI sessions modal keeps these setters from when it opened, so each change is
    // applied to the terms when it saves, not to the terms on screen now.
    const setRead = curriedStateSlice<ConsentFlowTerms>(updater => {
        void editor
            .save(terms => {
                const draft = structuredClone(terms);
                return typeof updater === 'function' ? (updater(draft) ?? draft) : updater;
            })
            .then(saved => {
                // The modal keeps its own copy of what it changed: close it when a change
                // didn't save, so it never shows a choice that isn't so. The page shows
                // the saved terms.
                if (!saved) closeModal();
            });
    })('read');

    return (
        <GlassCard className="flex flex-col gap-2 p-4" data-testid="app-detail-learncard-data">
            {hasCategories && (
                <>
                    <h3 className="text-[15px] font-semibold leading-normal text-grayscale-900">
                        {m['consentFlow.privacyData.shareData']({ brand: brand ?? '' })}
                    </h3>
                    <fieldset disabled={editor.saving} className="min-w-0">
                        <ConsentFlowReadSharing
                            contract={details.contract.read}
                            terms={read}
                            setState={setRead}
                            contractOwnerDid={details.owner?.did ?? ''}
                            showPersonal={false}
                            categoryFilter={category => !isVerifiableDataContractCategory(category)}
                            contractDetails={details}
                        />
                    </fieldset>
                </>
            )}
            {hasProfileData && (
                <button
                    type="button"
                    onClick={() => openFullEditor(newModal, closeModal, record, editor)}
                    className="flex min-h-11 items-center justify-between gap-2 text-start text-sm font-medium text-grayscale-900"
                >
                    {m['consentFlow.privacyData.sharePersonalData']()}
                    <ChevronRight
                        aria-hidden="true"
                        className="h-[18px] w-[18px] text-grayscale-500"
                    />
                </button>
            )}
        </GlassCard>
    );
};

const CredentialWriteMode: React.FC<{
    row: CredentialWriteRow;
    editor: GrantEditor;
}> = ({ row, editor }) => {
    const { title } = useContractCategoryInfo(row.category);
    const name = localizeCategoryTitle(title);
    const label = m['consentFlow.writeModeLabel']({ category: name });
    return (
        <div className="flex flex-col gap-2">
            <p className="text-xs leading-normal text-grayscale-600">{label}</p>
            <SegmentedControl
                label={label}
                value={row.mode}
                disabled={editor.saving}
                options={row.options.map(mode => ({ value: mode, label: writeModeLabel(mode) }))}
                onChange={mode =>
                    void editor.save(terms => withWriteMode(terms, row.category, mode))
                }
            />
        </div>
    );
};

const WhatItCanAdd: React.FC<{
    record: ConsentedContract;
    editor: GrantEditor;
    showYourInfo: boolean;
}> = ({ record, editor, showYourInfo }) => {
    const contract = record.contract.contract;
    const rows = credentialWriteRows(editor.terms, contract);
    if (!showYourInfo && rows.length === 0) return null;
    const infoMode = yourInfoWriteMode(editor.terms, contract);
    const infoLabel = m['consentFlow.writeModeLabel']({ category: m['hcp.access.title']() });

    return (
        <section aria-labelledby="app-detail-can-add" className="flex flex-col gap-3">
            <SectionHeader id="app-detail-can-add" title={m['appDetail.canAdd']()} />
            <GlassCard className="flex flex-col gap-3 p-4">
                {showYourInfo && (
                    <div className="flex flex-col gap-2" data-testid="app-detail-info-write">
                        <p className="text-xs leading-normal text-grayscale-600">{infoLabel}</p>
                        {/* The contract decides this, so it shows the mode without changing it. */}
                        <SegmentedControl
                            label={infoLabel}
                            value={infoMode}
                            disabled
                            options={[{ value: infoMode, label: writeModeLabel(infoMode) }]}
                            onChange={() => {}}
                        />
                        {infoMode === 'suggest' && (
                            <p className="text-xs leading-normal text-grayscale-600">
                                {m['appDetail.suggestHint']()}
                            </p>
                        )}
                    </div>
                )}
                {rows.map((row, index) => (
                    <React.Fragment key={row.category}>
                        {(showYourInfo || index > 0) && <hr className="border-grayscale-200" />}
                        <CredentialWriteMode row={row} editor={editor} />
                    </React.Fragment>
                ))}
            </GlassCard>
        </section>
    );
};

/**
 * For how long. A time limit picker passed as children renders above the line.
 */
export const AppDetailDuration: React.FC<{
    /** When access ends; null or undefined: until the person stops sharing. */
    expiresAt: string | null | undefined;
    /** False while the end can't be known yet (or failed to load): no end is shown. */
    known?: boolean;
    children?: React.ReactNode;
}> = ({ expiresAt, known = true, children }) => (
    <section aria-labelledby="app-detail-duration" className="flex flex-col gap-3">
        <SectionHeader id="app-detail-duration" title={m['hcp.connect.howLongLabel']()} />
        <GlassCard className="flex flex-col gap-2 p-4" data-testid="app-detail-duration">
            {children}
            {known && (
                <p className="text-xs leading-normal text-grayscale-600">{untilText(expiresAt)}</p>
            )}
        </GlassCard>
    </section>
);

/**
 * For how long, for an app with HCP access: the earliest of the consent's end, the app's
 * grant (an OAuth sign-in's grant lasts hours) and the contract's, as the Consent Flow
 * editor shows it (earliestEnd). Nothing is claimed until the grants load. While an agent
 * holds a grant the person can pick a new length up to the contract's, starting from the
 * one the grant keeps; an OAuth app's grant changes in place, so its sign-in keeps working.
 */
const HcpGrantDuration: React.FC<{
    contract: ConsentedContract['contract'];
    consentExpiresAt?: string;
    editor: GrantEditor;
}> = ({ contract, consentExpiresAt, editor }) => {
    const grants = useHcpGrants('active');
    const [picking, setPicking] = useState<GrantDuration | null>(null);
    if (grants.isPending || grants.isError) {
        return <AppDetailDuration expiresAt={undefined} known={false} />;
    }
    const held = grants.data.filter(
        grant => grant.source.type === 'consentflow' && grant.source.contractUri === contract.uri
    );
    const max = contract.contract.hcp?.duration;
    const canPick = held.length > 0 && isGrantDuration(max);
    const pick = async (duration: GrantDuration) => {
        if (picking) return;
        setPicking(duration);
        try {
            await editor.setDuration(
                duration,
                held.map(grant => ({ grantId: grant.grantId, clientId: grant.client.id }))
            );
        } finally {
            setPicking(null);
        }
    };
    return (
        <AppDetailDuration
            expiresAt={earliestEnd(
                consentExpiresAt,
                hcpAccessEndsAt(grants.data, contract.uri),
                contract.expiresAt
            )}
        >
            {canPick && (
                <GrantDurationPicker
                    value={picking ?? heldGrantDuration(held, max)}
                    max={max}
                    disabled={picking !== null}
                    onChange={duration => void pick(duration)}
                />
            )}
        </AppDetailDuration>
    );
};

const StopSharingConfirm: React.FC<{
    app: string;
    isAi: boolean;
    onConfirm: () => Promise<void>;
    onCancel: () => void;
}> = ({ app, isAi, onConfirm, onCancel }) => {
    const [stopping, setStopping] = useState(false);
    return (
        <div
            role="alertdialog"
            aria-labelledby="app-stop-title"
            className="flex w-full flex-col gap-3 rounded-[24px] border border-grayscale-200 bg-white p-5 desktop:max-w-[420px]"
        >
            <Unlink aria-hidden="true" className="h-[22px] w-[22px] text-grayscale-900" />
            <p id="app-stop-title" className="text-[15px] font-semibold text-grayscale-900">
                {isAi
                    ? m['dataSharing.revokeConfirm.aiBody']()
                    : m['hcp.apps.stopConfirm']({ app })}
            </p>
            <button
                type="button"
                disabled={stopping}
                onClick={async () => {
                    setStopping(true);
                    try {
                        await onConfirm();
                    } finally {
                        setStopping(false);
                    }
                }}
                className="min-h-11 rounded-[20px] bg-red-600 px-4 py-3 text-sm font-medium text-white disabled:opacity-60"
            >
                {stopping ? m['hcp.apps.stopping']() : m['hcp.apps.stop']()}
            </button>
            <button
                type="button"
                disabled={stopping}
                onClick={onCancel}
                className="min-h-11 rounded-[20px] bg-white px-4 py-3 text-sm font-medium text-grayscale-700 ring-1 ring-grayscale-300 ring-inset disabled:opacity-60"
            >
                {m['common.cancel']()}
            </button>
        </div>
    );
};

const useOpenApp = (record: ConsentedContract) => {
    const { initWallet } = useWallet();
    const [opening, setOpening] = useState(false);
    const details = record.contract;
    const redirectUrl = details.redirectUrl?.trim();

    const open = async () => {
        if (!redirectUrl) return;
        setOpening(true);
        try {
            const wallet = await initWallet();
            const url = new URL(redirectUrl);
            url.searchParams.set('did', wallet.id.did());
            if (details.owner?.did) {
                const delegate = await wallet.invoke.issueCredential(
                    wallet.invoke.newCredential({
                        type: 'delegate',
                        subject: details.owner.did,
                        access: ['read', 'write'],
                    })
                );
                const vp = await wallet.invoke.issuePresentation(
                    await wallet.invoke.newPresentation(delegate),
                    { proofPurpose: 'authentication', proofFormat: 'jwt' }
                );
                if (typeof vp !== 'string') throw new Error('Expected a signed presentation token');
                url.searchParams.set('vp', vp);
            }
            window.open(url.toString(), '_blank');
        } catch (error) {
            log.error('Failed to open app:', error);
        } finally {
            setOpening(false);
        }
    };

    return { canOpen: Boolean(redirectUrl), opening, open };
};

const AppDetailContent: React.FC<{ record: ConsentedContract }> = ({ record }) => {
    const navigate = useNavigate();
    const hcpEnabled = useHcpEnabled();
    const editor = useAppGrantEditor(record);
    const { newModal, closeModal } = useModal();
    const { presentToast } = useToast();
    const { handleAiToggle } = useAiConsentToggle();
    const { mutateAsync: withdrawConsent } = useWithdrawConsent(record.uri);
    const openApp = useOpenApp(record);

    const details = record.contract;
    const app = details.name ?? m['dataSharing.unknownApp']();
    const isAi = isLearnCardAiPassportContractUri(details.uri);
    const needsReview = record.status === 'needs_reconsent' || record.status === 'suspended';
    const showYourInfo = hcpEnabled && hasHcpSection(details.contract);
    const reads = learnCardReads(details.contract);
    // An app that reads nothing has no "What it can see" section at all, not an empty heading.
    const canSeeAnything = showYourInfo || reads.hasCategories || reads.hasProfileData;
    const purposes = [
        ...new Set((details.contract.hcp?.purposes ?? []).map(purpose => purpose.description)),
    ];
    const outcomeCount = record.terms.outcomes?.length ?? 0;
    const why = purposes.length > 0 ? purposes.join(' · ') : details.reasonForAccessing;

    const stop = async () => {
        try {
            if (isAi) {
                if (!(await handleAiToggle(false))) return;
            } else {
                await withdrawConsent(record.uri);
            }
            closeModal();
            presentToast(m['appDetail.stopped']({ app }), { type: ToastTypeEnum.Success });
            navigate('/privacy-and-data', { replace: true });
        } catch (error) {
            log.error('Failed to stop sharing:', error);
            presentToast(m['error.generic'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        }
    };

    const openStop = () =>
        newModal(
            <StopSharingConfirm app={app} isAi={isAi} onConfirm={stop} onCancel={closeModal} />,
            {
                sectionClassName:
                    'bg-transparent! shadow-none! w-full! max-w-[420px]! overflow-hidden!',
            },
            { desktop: ModalTypes.Center, mobile: ModalTypes.BottomSheet }
        );

    const openActivity = () =>
        newModal(
            <div className="flex h-[80vh] w-full max-w-[450px] flex-col overflow-hidden rounded-[20px] bg-white">
                <XApiDataFeedModal contractUri={record.uri} contractName={app} embedded />
            </div>,
            {
                sectionClassName:
                    'bg-transparent! shadow-none! max-w-[450px]! h-[80vh]! max-h-[80vh]! overflow-hidden!',
            },
            { desktop: ModalTypes.Center, mobile: ModalTypes.Center }
        );

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-3">
                {details.image ? (
                    <img
                        src={details.image}
                        alt=""
                        className="h-14 w-14 rounded-[15px] object-cover"
                    />
                ) : (
                    <span
                        aria-hidden="true"
                        className="flex h-14 w-14 items-center justify-center rounded-[15px] bg-emerald-50 text-[15px] font-semibold text-emerald-701"
                    >
                        {appInitials(app)}
                    </span>
                )}
                <h1 className="text-[22px] font-semibold leading-tight text-grayscale-900">
                    {app}
                </h1>
                <div className="flex items-center gap-2">
                    <span className="text-xs text-grayscale-600">
                        {groupLabel(classifyContract(record))}
                    </span>
                    <StatusPill needsReview={needsReview} />
                </div>
                {why && (
                    <p className="text-xs leading-normal text-grayscale-600">
                        {m['hcp.apps.why']({ purpose: why })}
                    </p>
                )}
                {details.description && (
                    <p className="text-sm leading-relaxed text-grayscale-600">
                        {details.description}
                    </p>
                )}
                {/* Who sees what this app gets: the owner and any referral recipients. */}
                <ContractAudience contract={details} testId="contract-shared-with" />
                {(openApp.canOpen || record.status === 'live') && (
                    <div className="flex flex-wrap gap-2">
                        {openApp.canOpen && (
                            <button
                                type="button"
                                onClick={openApp.open}
                                disabled={openApp.opening}
                                className="flex min-h-11 items-center gap-2 rounded-[20px] bg-grayscale-900 px-4 py-3 text-sm font-medium text-white disabled:opacity-60"
                            >
                                <ExternalLink aria-hidden="true" className="h-4 w-4" />
                                {openApp.opening
                                    ? m['dataSharing.opening']()
                                    : m['dataSharing.openApp']()}
                            </button>
                        )}
                        {record.status === 'live' && (
                            <AddReferralOutcomeButton contractUri={details.uri} />
                        )}
                    </div>
                )}
                {outcomeCount > 0 && (
                    <p className="text-xs leading-normal text-grayscale-600">
                        {m['referralOutcomes.count']({ count: outcomeCount })}
                    </p>
                )}
            </div>

            {canSeeAnything && (
                <section aria-labelledby="app-detail-can-see" className="flex flex-col gap-3">
                    <SectionHeader
                        id="app-detail-can-see"
                        title={m['appDetail.canSee']()}
                        subtitle={m['hcp.access.intro']({ app })}
                    />
                    {showYourInfo && <YourInfoAreas record={record} editor={editor} />}
                    <LearnCardData record={record} editor={editor} />
                </section>
            )}

            <WhatItCanAdd record={record} editor={editor} showYourInfo={showYourInfo} />

            {showYourInfo ? (
                <HcpGrantDuration
                    contract={details}
                    consentExpiresAt={record.expiresAt}
                    editor={editor}
                />
            ) : (
                <AppDetailDuration expiresAt={record.expiresAt} />
            )}

            <section aria-labelledby="app-detail-activity" className="flex flex-col gap-3">
                <SectionHeader id="app-detail-activity" title={m['hcp.tabs.activity']()} />
                {showYourInfo && <AppHcpActivity contractUri={details.uri} app={app} />}
                <GlassCard className="p-2">
                    <button
                        type="button"
                        onClick={openActivity}
                        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-start text-sm font-medium text-grayscale-900 hover:bg-grayscale-10"
                    >
                        {m['appDetail.seeAllForApp']({ app })}
                        <ChevronRight
                            aria-hidden="true"
                            className="h-[18px] w-[18px] text-grayscale-500"
                        />
                    </button>
                </GlassCard>
            </section>

            <div className="flex flex-col gap-2">
                <button
                    type="button"
                    onClick={openStop}
                    className="min-h-11 rounded-[20px] bg-white px-4 py-3 text-sm font-medium text-red-600 ring-1 ring-red-600 ring-inset"
                >
                    {m['hcp.apps.stop']()}
                </button>
                <p className="text-xs leading-normal text-grayscale-600">
                    {m['appDetail.stopHint']()}
                </p>
            </div>
        </div>
    );
};

const isConnected = (record: ConsentedContract): boolean =>
    record.status !== 'withdrawn' && record.status !== 'consumed';

/** LC-2462: one connected app. Review and change what it can see and add, or stop sharing. */
const AppDetailPage: React.FC = () => {
    const { id } = useParams();
    const contracts = useConsentedContracts();
    const record = contracts.data?.find(item => item.uri === id && isConnected(item));

    return (
        <AppPage>
            <AppContent fullscreen>
                <div className="ds-content-bg relative min-h-full w-full font-poppins">
                    <div aria-hidden className="ds-aurora">
                        <span className="ds-aurora__blob ds-aurora__blob--emerald" />
                        <span className="ds-aurora__blob ds-aurora__blob--sky" />
                        <span className="ds-aurora__blob ds-aurora__blob--violet" />
                    </div>
                    <div className="relative z-10 mx-auto flex w-full max-w-[560px] flex-col gap-6 px-5 pt-[max(24px,calc(var(--ion-safe-area-top,0px)+12px))] pb-14 desktop:pt-10">
                        <BackRow />
                        {contracts.isPending ? (
                            <HcpLoading />
                        ) : contracts.isError ? (
                            <HcpError onRetry={() => void contracts.refetch()} />
                        ) : record ? (
                            <AppDetailContent key={record.uri} record={record} />
                        ) : (
                            <GlassCard className="flex flex-col gap-2 p-6">
                                <h1 className="text-[15px] font-semibold text-grayscale-900">
                                    {m['appDetail.notFound']()}
                                </h1>
                                <p className="text-sm text-grayscale-600">
                                    {m['dataShareCenter.connectedApps.emptySubtitle']()}
                                </p>
                            </GlassCard>
                        )}
                    </div>
                </div>
            </AppContent>
        </AppPage>
    );
};

export default AppDetailPage;
