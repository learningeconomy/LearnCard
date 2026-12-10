import { useState } from 'react';
import { IonIcon, IonSpinner } from '@ionic/react';
import {
    checkmarkCircleOutline,
    clipboardOutline,
    documentTextOutline,
    downloadOutline,
    ellipseOutline,
    gitCompareOutline,
    openOutline,
    rocketOutline,
    sendOutline,
} from 'ionicons/icons';
import { buildReferralConsentContract } from '@learncard/types';
import type { ConsentFlowContract, DirectReferralProgram } from '@learncard/types';
import { useTenantConfig } from 'learn-card-base/config/TenantConfigProvider';
import { contractCategoryNameToCategoryMetadata } from 'learn-card-base/types/boostAndCredentialMetadata';

import * as m from '../../../../../paraglide/messages.js';
import { getLocale } from '../../../../../paraglide/runtime.js';
import { DEVELOPER_DOCS } from '../../../../../helpers/externalLinkHelpers';
import { useContractProfileFieldLabel } from '../../../../../hooks/useContractProfileFieldLabel';
import { localizeCategoryTitle } from '../../../../../i18n/categoryTitle';
import { localizeContractPersonalField } from '../../../../../i18n/contractPersonalField';
import {
    getReferralPersonalFields,
    REFERRAL_PRIMARY,
    REFERRAL_SECONDARY,
    ReferralDelivery,
} from './ReferralGuideFields';
import { ReferralHandoff } from './ReferralHandoff';
import { ReferralSelfTest } from './ReferralSelfTestPanel';
import type { ReferralProgramDraft } from './referralProgramDraft';
import type { useReferralProgramSetup } from './useReferralProgramSetup';
import type { useReferralSelfTest } from './useReferralSelfTest';

type Setup = ReturnType<typeof useReferralProgramSetup>;
type Stage = 'local' | 'staging' | 'production';

const CLI_DOCS = `${DEVELOPER_DOCS}build/send-credentials/bootstrap-an-issuer-org#configure-a-referral-program`;
const INTEGRATION_DOCS = `${DEVELOPER_DOCS}understand/consentflow-overview/brokered-referrals`;

const panel =
    'flex min-w-0 flex-col gap-5 rounded-[20px] border border-solid border-grayscale-200 bg-white p-4 sm:p-5';
const primary = `inline-flex max-w-full items-center justify-center gap-2 text-start ${REFERRAL_PRIMARY}`;
const secondary = `inline-flex max-w-full items-center justify-center gap-2 bg-white text-start ${REFERRAL_SECONDARY}`;

const PanelHeading = ({ icon, children }: { icon: string; children: string }) => (
    <h3 className="flex min-w-0 items-center gap-2.5 text-base font-semibold leading-6 text-grayscale-900">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-grayscale-100 text-grayscale-800">
            <IonIcon icon={icon} className="size-5" aria-hidden="true" />
        </span>
        {children}
    </h3>
);

const getErrorText = (error: NonNullable<Setup['error']>): string => {
    switch (error) {
        case 'wrong-owner':
            return m['developerPortal.guides.referrals.live.wrongOwner']();
        case 'environment-mismatch':
            return m['developerPortal.guides.referrals.live.environmentMismatch']();
        case 'readable-delivery-mismatch':
            return m['developerPortal.guides.referrals.readiness.readableMismatch']();
        case 'promotion-unverified':
            return m['developerPortal.guides.referrals.promotion.unverified']();
        case 'unmanaged-referrer':
            return m['developerPortal.guides.referrals.live.unmanagedReferrer']();
        case 'invalid-program':
            return m['developerPortal.guides.referrals.live.invalidFields']();
        case 'webhook-test-failed':
            return m['developerPortal.guides.referrals.live.webhookFailed']();
        case 'readable-delivery-failed':
            return m['developerPortal.guides.referrals.readiness.readableFailed']();
        case 'signing-setup-failed':
            return m['developerPortal.guides.referrals.readiness.signingFailed']();
        default:
            return m['developerPortal.guides.referrals.live.checkFailed']();
    }
};

const getPlanText = (plan: NonNullable<Setup['preview']>): string => {
    switch (plan.kind) {
        case 'create':
            return m['developerPortal.guides.referrals.live.planCreate']();
        case 'update':
            return m['developerPortal.guides.referrals.live.planUpdate']();
        case 'frozen':
            return m['developerPortal.guides.referrals.locks.newProgram']();
        case 'unchanged':
            return m['developerPortal.guides.referrals.live.planUnchanged']();
    }
};

const readPermissions = (contract: ConsentFlowContract | undefined) =>
    contract && [
        ...Object.keys(contract.read.personal)
            .sort()
            .map(key => ({
                kind: 'personal',
                key,
                required: !!contract.read.personal[key]?.required,
            })),
        ...Object.keys(contract.read.credentials.categories)
            .sort()
            .map(key => ({
                kind: 'category',
                key,
                required: !!contract.read.credentials.categories[key]?.required,
            })),
    ];

const ProductionReview = ({
    preview,
    program,
    readiness,
}: {
    preview: Setup['preview'];
    program: DirectReferralProgram;
    readiness: Setup['readiness'];
}) => {
    const tenant = useTenantConfig();
    const getProfileFieldLabel = useContractProfileFieldLabel();
    const list = new Intl.ListFormat(getLocale());
    const personalFields = getReferralPersonalFields();
    const categoryLabel = (key: string) =>
        getProfileFieldLabel(key) ??
        localizeCategoryTitle(contractCategoryNameToCategoryMetadata(key)?.title ?? key);
    const permissionLabels = (permissions: NonNullable<ReturnType<typeof readPermissions>>) =>
        list.format(
            permissions.map(({ kind, key, required }) => {
                const label =
                    kind === 'personal'
                        ? (personalFields.find(field => field.key === key)?.label ??
                          localizeContractPersonalField(key))
                        : categoryLabel(key);
                return required
                    ? `${label} (${m['developerPortal.guides.referrals.form.required']()})`
                    : label;
            })
        );
    let proposed: ConsentFlowContract | undefined;
    try {
        proposed = buildReferralConsentContract(program, {
            [tenant.tenantId]: tenant.verifiableDataSchemas ?? {},
        });
    } catch {
        // Check setup reports missing production field schemas.
    }
    const current = preview?.current;
    const currentReferrers =
        current?.recipients?.map(recipient => recipient.profileId).sort() ?? [];
    const draftReferrers = [...program.referrers].sort();
    const currentCategories = current
        ? Object.keys(current.contract.write.credentials.categories).sort()
        : [];
    const currentPermissions = readPermissions(current?.contract);
    const proposedPermissions = readPermissions(proposed);
    const pending = m['developerPortal.guides.referrals.readiness.unchecked']();
    const missing = m['developerPortal.guides.referrals.promotion.none']();
    const deliveryState = (enabled: boolean) =>
        enabled
            ? m['developerPortal.guides.referrals.promotion.enabled']()
            : m['developerPortal.guides.referrals.promotion.disabled']();
    const currentReadable =
        current?.readableDeliveryRecipients?.filter(recipient => recipient.enabled) ?? [];
    const stageDelivery = program.delivery?.readable === true;
    const matchingDelivery = stageDelivery
        ? currentReadable.length > 0 &&
          currentReadable.length === currentReferrers.length &&
          currentReadable.every(recipient => recipient.disclosureVersion === '2')
        : currentReadable.length === 0;
    const rows = [
        {
            label: m['developerPortal.guides.referrals.form.partner'](),
            current: current?.owner.profileId,
            draft: program.partner,
            changed: current?.owner.profileId !== program.partner,
        },
        {
            label: m['developerPortal.guides.referrals.form.referrers'](),
            current: list.format(currentReferrers),
            draft: list.format(draftReferrers),
            changed: JSON.stringify(currentReferrers) !== JSON.stringify(draftReferrers),
        },
        {
            label: m['developerPortal.guides.referrals.form.outcomeIssuer'](),
            current: preview?.currentOutcomeIssuer,
            draft: program.outcomes.issuer,
            changed: preview?.currentOutcomeIssuer !== program.outcomes.issuer,
        },
        {
            label: m['developerPortal.guides.referrals.form.outcomeCategory'](),
            current: list.format(currentCategories.map(categoryLabel)),
            draft: categoryLabel(program.outcomes.category),
            changed:
                currentCategories.length !== 1 ||
                currentCategories[0] !== program.outcomes.category,
        },
        {
            label: m['developerPortal.guides.referrals.promotion.permissions'](),
            current: currentPermissions && permissionLabels(currentPermissions),
            draft: proposedPermissions && permissionLabels(proposedPermissions),
            changed:
                proposedPermissions !== undefined &&
                JSON.stringify(currentPermissions ?? []) !== JSON.stringify(proposedPermissions),
        },
        {
            label: m['developerPortal.guides.referrals.live.readable'](),
            current: current
                ? currentReadable.length > 0 && !matchingDelivery
                    ? list.format(currentReadable.map(recipient => recipient.profileId))
                    : deliveryState(currentReadable.length > 0)
                : undefined,
            draft: deliveryState(stageDelivery),
            changed: Boolean(readiness) && !matchingDelivery,
        },
    ];

    return (
        <section className={panel}>
            <PanelHeading icon={gitCompareOutline}>
                {m['developerPortal.guides.referrals.promotion.reviewProduction']()}
            </PanelHeading>
            <p className="rounded-xl bg-amber-50 p-3 text-sm leading-6 text-amber-900">
                {m['developerPortal.guides.referrals.promotion.linkedDraft']()}
            </p>
            <p className="text-sm leading-6 text-grayscale-700">
                {m['developerPortal.guides.referrals.promotion.productionHint']()}
            </p>
            <div className="min-w-0 overflow-hidden rounded-xl border border-solid border-grayscale-200">
                <table className="w-full table-fixed text-xs leading-5 [overflow-wrap:anywhere]">
                    <thead className="bg-grayscale-100 text-grayscale-900">
                        <tr>
                            <th
                                scope="col"
                                className="px-2 py-2.5 text-start font-semibold sm:px-3"
                            >
                                {m['developerPortal.guides.referrals.promotion.setting']()}
                            </th>
                            <th
                                scope="col"
                                className="px-2 py-2.5 text-start font-semibold sm:px-3"
                            >
                                {m['developerPortal.guides.referrals.live.production']()}
                            </th>
                            <th
                                scope="col"
                                className="px-2 py-2.5 text-start font-semibold sm:px-3"
                            >
                                {m['developerPortal.guides.referrals.promotion.proposed']()}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(row => (
                            <tr
                                key={row.label}
                                className="border-t border-solid border-grayscale-200"
                            >
                                <th
                                    scope="row"
                                    className="px-2 py-2.5 text-start align-top font-medium text-grayscale-900 sm:px-3"
                                >
                                    {row.label}
                                </th>
                                <td className="px-2 py-2.5 text-start align-top text-grayscale-700 sm:px-3">
                                    {preview ? row.current || missing : pending}
                                </td>
                                <td
                                    className={`px-2 py-2.5 text-start align-top sm:px-3 ${preview && row.changed ? 'bg-emerald-50 font-semibold text-emerald-900' : 'bg-grayscale-10 text-grayscale-900'}`}
                                >
                                    {(row.draft ?? pending) || missing}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
};

const Readiness = ({ setup, draft }: { setup: Setup; draft: ReferralProgramDraft }) => {
    const { readiness } = setup;
    const [confirmedSetup, setConfirmedSetup] = useState<Setup['preview']>();
    const confirmed = confirmedSetup !== undefined && confirmedSetup === setup.preview;

    const checks = [
        {
            label: m['developerPortal.guides.referrals.live.contract'](),
            ready: readiness?.contract,
        },
        { label: m['developerPortal.guides.referrals.live.signing'](), ready: readiness?.signing },
        {
            label: m['developerPortal.guides.referrals.live.readable'](),
            ready: readiness?.readableDelivery,
            optional: !draft.readable,
        },
        {
            label: m['developerPortal.guides.referrals.live.webhook'](),
            ready: readiness?.webhook,
        },
        {
            label: m['developerPortal.guides.referrals.readiness.testers'](),
            ready: readiness?.testers,
        },
    ];

    return (
        <section className={panel}>
            <PanelHeading icon={clipboardOutline}>
                {m['developerPortal.guides.referrals.live.checklist']()}
            </PanelHeading>
            <ul className="m-0 list-none rounded-xl border border-solid border-grayscale-200 p-0">
                {checks.map(({ label, ready, optional }) => (
                    <li
                        key={label}
                        className="flex items-center justify-between gap-3 border-t border-solid border-grayscale-200 px-3 py-2.5 text-sm first:border-t-0"
                    >
                        <span className="flex min-w-0 items-center gap-2.5">
                            <IonIcon
                                icon={ready ? checkmarkCircleOutline : ellipseOutline}
                                className={`size-4 shrink-0 ${ready ? 'text-emerald-700' : 'text-grayscale-500'}`}
                                aria-hidden="true"
                            />
                            {label}
                        </span>
                        <span
                            className={`min-w-0 rounded-full px-2 py-1 text-end text-xs [overflow-wrap:anywhere] ${ready ? 'bg-emerald-50 text-emerald-800' : 'bg-grayscale-100 text-grayscale-700'}`}
                        >
                            {ready
                                ? m['developerPortal.guides.referrals.live.ready']()
                                : optional
                                  ? m['developerPortal.guides.referrals.live.optional']()
                                  : ready === undefined
                                    ? m['developerPortal.guides.referrals.readiness.unchecked']()
                                    : m['developerPortal.guides.referrals.live.pending']()}
                        </span>
                    </li>
                ))}
            </ul>
            {readiness?.testers === false && (
                <a
                    href={`${INTEGRATION_DOCS}#enable-and-verify-the-app-experience`}
                    target="_blank"
                    rel="noreferrer"
                    className="self-start text-sm leading-6 underline underline-offset-4"
                >
                    {m['developerPortal.guides.referrals.readiness.enableTesters']()}
                </a>
            )}
            {setup.canEnableSigning && (
                <button
                    type="button"
                    className={`self-start ${secondary}`}
                    disabled={setup.busy}
                    onClick={() => void setup.enableSigning()}
                >
                    {setup.status === 'enabling-signing'
                        ? m['developerPortal.guides.referrals.readiness.enablingSigning']()
                        : m['developerPortal.guides.referrals.readiness.enableSigning']()}
                </button>
            )}
            {setup.canEnableReadableDelivery && (
                <div className="flex min-w-0 flex-col items-start gap-3 rounded-xl bg-grayscale-100 p-3">
                    <label className="flex items-start gap-2 text-xs text-grayscale-800">
                        <input
                            type="checkbox"
                            checked={confirmed}
                            disabled={setup.busy}
                            className="mt-0.5 size-4 shrink-0 accent-emerald-600"
                            onChange={event =>
                                setConfirmedSetup(event.target.checked ? setup.preview : undefined)
                            }
                        />
                        {m['developerPortal.guides.referrals.readiness.delegation']()}
                    </label>
                    <button
                        type="button"
                        disabled={!confirmed || setup.busy}
                        className={secondary}
                        onClick={() => void setup.enableReadableDelivery(confirmed)}
                    >
                        {setup.status === 'enabling-readable'
                            ? m['developerPortal.guides.referrals.readiness.enablingReadable']()
                            : m['developerPortal.guides.referrals.readiness.enableReadable']()}
                    </button>
                </div>
            )}
            {readiness?.readableDeliveryBlock && (
                <p className="text-xs text-amber-900">
                    {readiness.readableDeliveryBlock === 'first-consent'
                        ? m['developerPortal.guides.referrals.readiness.readableLocked']()
                        : m['developerPortal.guides.referrals.readiness.replaceRecipient']()}
                </p>
            )}
            {readiness?.webhooks
                .filter(webhook => webhook.configured)
                .map(webhook => (
                    <div
                        key={webhook.referrerId}
                        className="flex min-w-0 flex-wrap items-center justify-between gap-3"
                    >
                        <span
                            className="min-w-0 text-xs text-grayscale-600 [overflow-wrap:anywhere]"
                            dir="ltr"
                        >
                            {webhook.referrerId}
                        </span>
                        <button
                            type="button"
                            className={secondary}
                            onClick={() => void setup.sendWebhookTest(webhook.referrerId)}
                            disabled={setup.busy}
                        >
                            {setup.status === 'sending-test' ? (
                                <>
                                    <IonSpinner
                                        name="crescent"
                                        className="size-4 shrink-0"
                                        aria-hidden="true"
                                    />
                                    {m['developerPortal.guides.referrals.live.sendingTest']()}
                                </>
                            ) : (
                                <>
                                    <IonIcon
                                        icon={sendOutline}
                                        className="size-4 shrink-0"
                                        aria-hidden="true"
                                    />
                                    {m['developerPortal.guides.referrals.live.sendWebhookTest']()}
                                </>
                            )}
                        </button>
                    </div>
                ))}
            {readiness && !readiness.webhook && (
                <p className="text-xs text-grayscale-600">
                    {m['developerPortal.guides.referrals.readiness.webhookRequired']()}
                </p>
            )}
        </section>
    );
};

export const ReferralLaunch = ({
    draft,
    onChange,
    program,
    stage,
    setup,
    download,
    test,
    onStartTest,
    onReviewProduction,
    productionReview,
}: {
    draft: ReferralProgramDraft;
    onChange: (next: ReferralProgramDraft) => void;
    program: DirectReferralProgram | undefined;
    stage: Stage;
    setup: Setup;
    download: () => void;
    test: ReturnType<typeof useReferralSelfTest>;
    onStartTest: () => void;
    onReviewProduction?: () => Promise<void>;
    productionReview: boolean;
}) => {
    const [confirmedPlan, setConfirmedPlan] = useState<Setup['preview']>();
    const { preview } = setup;
    const canApply =
        preview &&
        (preview.kind === 'update' || preview.kind === 'create') &&
        setup.environmentMatches !== false &&
        !setup.readiness?.readableDeliveryMismatch &&
        (stage !== 'production' || (productionReview && setup.productionVerified));
    const environment = {
        local: m['developerPortal.guides.referrals.live.local'](),
        staging: m['developerPortal.guides.referrals.live.staging'](),
        production: m['developerPortal.guides.referrals.live.production'](),
    }[stage];
    const contractUri = preview?.kind === 'unchanged' ? preview.uri : setup.publishedUri;

    return (
        <div className="flex min-w-0 flex-col gap-5 sm:gap-6">
            <ReferralDelivery draft={draft} onChange={onChange} />
            {productionReview && program && (
                <ProductionReview preview={preview} program={program} readiness={setup.readiness} />
            )}
            <section className={panel}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <PanelHeading icon={documentTextOutline}>
                        {m['developerPortal.guides.referrals.live.review']()}
                    </PanelHeading>
                    <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${stage === 'production' ? 'bg-amber-50 text-amber-900' : 'bg-grayscale-100 text-grayscale-700'}`}
                    >
                        {environment}
                    </span>
                </div>
                <p className="text-sm leading-6 text-grayscale-700">
                    {m['developerPortal.guides.referrals.live.checkHint']()}
                </p>
                {!program && (
                    <p role="status" className="text-sm text-amber-900">
                        {m['developerPortal.guides.referrals.form.incomplete']()}
                    </p>
                )}
                <div className="flex flex-wrap gap-2.5 sm:gap-3">
                    <button
                        type="button"
                        className={primary}
                        disabled={!program || setup.busy || setup.environmentMatches === false}
                        onClick={() => void setup.preflight()}
                    >
                        {setup.status === 'checking' ? (
                            <>
                                <IonSpinner
                                    name="crescent"
                                    className="size-4 shrink-0"
                                    aria-hidden="true"
                                />
                                {m['developerPortal.guides.referrals.live.checking']()}
                            </>
                        ) : (
                            <>
                                <IonIcon
                                    icon={clipboardOutline}
                                    className="size-4 shrink-0"
                                    aria-hidden="true"
                                />
                                {m['developerPortal.guides.referrals.live.checkSetup']()}
                            </>
                        )}
                    </button>
                    <button
                        type="button"
                        className={secondary}
                        disabled={!program}
                        onClick={download}
                    >
                        <IonIcon
                            icon={downloadOutline}
                            aria-hidden="true"
                            className="size-4 shrink-0"
                        />
                        {m['developerPortal.guides.referrals.live.download']()}
                    </button>
                </div>
                {setup.error && (
                    <p
                        role="alert"
                        className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700"
                    >
                        {getErrorText(setup.error)}
                    </p>
                )}
                {preview && (
                    <div
                        role="status"
                        className={`rounded-xl px-4 py-3 text-sm leading-6 ${preview.kind === 'frozen' ? 'bg-amber-50 text-amber-900' : 'bg-grayscale-100 text-grayscale-800'}`}
                    >
                        {getPlanText(preview)}
                    </div>
                )}
                {stage === 'production' &&
                    !productionReview &&
                    (preview?.kind === 'create' || preview?.kind === 'update') && (
                        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                            {m['developerPortal.guides.referrals.promotion.startStaging']()}
                        </p>
                    )}
                {canApply && (
                    <div className="flex min-w-0 flex-col items-start gap-5 border-t border-solid border-grayscale-200 pt-5">
                        {preview.requiresConsent && (
                            <label className="flex w-full items-start gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                                <input
                                    type="checkbox"
                                    className="mt-1 size-4 shrink-0 accent-emerald-600"
                                    checked={confirmedPlan === preview}
                                    onChange={e =>
                                        setConfirmedPlan(e.target.checked ? preview : undefined)
                                    }
                                />
                                {m['developerPortal.guides.referrals.live.reconsent']({
                                    count: preview.affectedUsers ?? 0,
                                })}
                            </label>
                        )}
                        {stage === 'production' && (
                            <p className="text-sm leading-6 text-amber-900">
                                {m['developerPortal.guides.referrals.live.productionReview']()}
                            </p>
                        )}
                        <button
                            type="button"
                            disabled={
                                setup.busy || (preview.requiresConsent && confirmedPlan !== preview)
                            }
                            className={primary}
                            onClick={() => void setup.apply(confirmedPlan === preview)}
                        >
                            {setup.status === 'applying' ? (
                                <>
                                    <IonSpinner
                                        name="crescent"
                                        className="size-4 shrink-0"
                                        aria-hidden="true"
                                    />
                                    {m['developerPortal.guides.referrals.live.applying']()}
                                </>
                            ) : (
                                <>
                                    <IonIcon
                                        icon={rocketOutline}
                                        className="size-4 shrink-0"
                                        aria-hidden="true"
                                    />
                                    {productionReview
                                        ? m['developerPortal.guides.referrals.promotion.promote']()
                                        : m['developerPortal.guides.referrals.live.apply']({
                                              environment,
                                          })}
                                </>
                            )}
                        </button>
                    </div>
                )}
            </section>
            <Readiness setup={setup} draft={draft} />
            {program && contractUri && (
                <ReferralHandoff
                    program={program}
                    contractUri={contractUri}
                    disabled={setup.busy || test.busy || setup.environmentMatches === false}
                    defaultWebhookUrl={draft.webhookUrl}
                    onWebhookChanged={setup.refreshWebhooks}
                />
            )}
            {stage === 'staging' && (
                <ReferralSelfTest
                    test={test}
                    allowStart={setup.canSendTestReferral}
                    onStart={onStartTest}
                />
            )}
            {stage === 'staging' && (
                <section className={panel}>
                    <PanelHeading icon={rocketOutline}>
                        {m['developerPortal.guides.referrals.promotion.promote']()}
                    </PanelHeading>
                    <p className="text-sm leading-6 text-grayscale-700">
                        {m['developerPortal.guides.referrals.promotion.stagingHint']()}
                    </p>
                    {onReviewProduction && (
                        <button
                            type="button"
                            className={`mt-1 self-start ${secondary}`}
                            disabled={setup.busy || test.busy}
                            onClick={() => void onReviewProduction()}
                        >
                            {setup.status === 'preparing-promotion' ? (
                                <>
                                    <IonSpinner
                                        name="crescent"
                                        className="size-4 shrink-0"
                                        aria-hidden="true"
                                    />
                                    {m['developerPortal.guides.referrals.promotion.preparing']()}
                                </>
                            ) : (
                                <>
                                    {m[
                                        'developerPortal.guides.referrals.promotion.reviewProduction'
                                    ]()}
                                    <IonIcon
                                        icon={openOutline}
                                        className="size-4 shrink-0"
                                        aria-hidden="true"
                                    />
                                </>
                            )}
                        </button>
                    )}
                </section>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-3 text-xs font-medium">
                <a
                    href={CLI_DOCS}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 underline underline-offset-4"
                >
                    <IonIcon icon={openOutline} className="size-4 shrink-0" aria-hidden="true" />
                    {m['developerPortal.guides.referrals.live.cliSetup']()}
                </a>
                <a
                    href={INTEGRATION_DOCS}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 underline underline-offset-4"
                >
                    <IonIcon icon={openOutline} className="size-4 shrink-0" aria-hidden="true" />
                    {m['developerPortal.guides.referrals.launch.integrationGuide']()}
                </a>
            </div>
        </div>
    );
};
