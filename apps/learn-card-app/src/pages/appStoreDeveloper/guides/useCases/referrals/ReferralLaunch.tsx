import { useState } from 'react';
import { IonIcon } from '@ionic/react';
import { checkmarkCircleOutline, downloadOutline, ellipseOutline } from 'ionicons/icons';
import { buildReferralConsentContract } from '@learncard/types';
import type { ConsentFlowContract, DirectReferralProgram } from '@learncard/types';
import { useTenantConfig } from 'learn-card-base/config/TenantConfigProvider';

import * as m from '../../../../../paraglide/messages.js';
import { DEVELOPER_DOCS } from '../../../../../helpers/externalLinkHelpers';
import { REFERRAL_PRIMARY, REFERRAL_SECONDARY, ReferralDelivery } from './ReferralGuideFields';
import { ReferralHandoff } from './ReferralHandoff';
import { ReferralSelfTest } from './ReferralSelfTestPanel';
import type { ReferralProgramDraft } from './referralProgramDraft';
import type { useReferralProgramSetup } from './useReferralProgramSetup';
import type { useReferralSelfTest } from './useReferralSelfTest';

type Setup = ReturnType<typeof useReferralProgramSetup>;
type Stage = 'local' | 'staging' | 'production';

const CLI_DOCS = `${DEVELOPER_DOCS}build/send-credentials/bootstrap-an-issuer-org#configure-a-referral-program`;
const INTEGRATION_DOCS = `${DEVELOPER_DOCS}understand/consentflow-overview/brokered-referrals`;

const getErrorText = (error: NonNullable<Setup['error']>): string => {
    switch (error) {
        case 'wrong-owner':
            return m['developerPortal.guides.referrals.live.wrongOwner']();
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

const permissionLabels = (contract: ConsentFlowContract): string[] => [
    ...Object.entries(contract.read.personal).map(([key, value]) =>
        value.required ? `${key} (${m['developerPortal.guides.referrals.form.required']()})` : key
    ),
    ...Object.entries(contract.read.credentials.categories).map(([key, value]) =>
        value.required ? `${key} (${m['developerPortal.guides.referrals.form.required']()})` : key
    ),
];

const ProductionReview = ({
    preview,
    program,
}: {
    preview: Setup['preview'];
    program: DirectReferralProgram;
}) => {
    const tenant = useTenantConfig();
    let proposed: ConsentFlowContract | undefined;
    try {
        proposed = buildReferralConsentContract(program, {
            [tenant.tenantId]: tenant.verifiableDataSchemas ?? {},
        });
    } catch {
        // Check setup reports missing production field schemas.
    }
    const current = preview?.current;
    const pending = m['developerPortal.guides.referrals.readiness.unchecked']();
    const missing = m['developerPortal.guides.referrals.promotion.none']();
    const rows = [
        {
            label: m['developerPortal.guides.referrals.form.partner'](),
            current: current?.owner.profileId,
            draft: program.partner,
        },
        {
            label: m['developerPortal.guides.referrals.form.referrers'](),
            current: current?.recipients?.map(recipient => recipient.profileId).join(', '),
            draft: program.referrers.join(', '),
        },
        {
            label: m['developerPortal.guides.referrals.form.outcomeIssuer'](),
            current: preview?.currentOutcomeIssuer,
            draft: program.outcomes.issuer,
        },
        {
            label: m['developerPortal.guides.referrals.form.outcomeCategory'](),
            current:
                current && Object.keys(current.contract.write.credentials.categories).join(', '),
            draft: program.outcomes.category,
        },
        {
            label: m['developerPortal.guides.referrals.promotion.permissions'](),
            current: current && permissionLabels(current.contract).join(', '),
            draft: proposed ? permissionLabels(proposed).join(', ') : pending,
        },
    ];

    return (
        <section className="space-y-3 rounded-xl border border-grayscale-200 p-4">
            <h3 className="font-semibold text-grayscale-900">
                {m['developerPortal.guides.referrals.promotion.reviewProduction']()}
            </h3>
            <p className="text-sm text-grayscale-700">
                {m['developerPortal.guides.referrals.promotion.productionHint']()}
            </p>
            <table className="w-full table-fixed text-start text-xs">
                <thead className="border-b border-grayscale-200 text-grayscale-900">
                    <tr>
                        <th scope="col" className="py-2 pe-2">
                            {m['developerPortal.guides.referrals.promotion.setting']()}
                        </th>
                        <th scope="col" className="py-2 pe-2">
                            {m['developerPortal.guides.referrals.live.production']()}
                        </th>
                        <th scope="col" className="py-2">
                            {m['developerPortal.guides.referrals.promotion.proposed']()}
                        </th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-grayscale-100">
                    {rows.map(row => (
                        <tr key={row.label}>
                            <th scope="row" className="py-2 pe-2 text-start font-medium">
                                {row.label}
                            </th>
                            <td className="break-words py-2 pe-2">
                                {preview ? row.current || missing : pending}
                            </td>
                            <td className="break-words py-2">{row.draft || missing}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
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
        <section className="space-y-2">
            <h3 className="font-semibold text-grayscale-900">
                {m['developerPortal.guides.referrals.live.checklist']()}
            </h3>
            <ul className="divide-y divide-grayscale-100 rounded-xl border border-grayscale-200 px-3">
                {checks.map(({ label, ready, optional }) => (
                    <li
                        key={label}
                        className="flex items-center justify-between gap-3 py-2 text-sm"
                    >
                        <span className="flex items-center gap-2">
                            <IonIcon
                                icon={ready ? checkmarkCircleOutline : ellipseOutline}
                                className={ready ? 'text-emerald-700' : 'text-grayscale-400'}
                                aria-hidden="true"
                            />
                            {label}
                        </span>
                        <span
                            className={
                                ready ? 'text-xs text-emerald-700' : 'text-xs text-grayscale-600'
                            }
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
            {setup.canEnableSigning && (
                <button
                    type="button"
                    className={REFERRAL_SECONDARY}
                    disabled={setup.busy}
                    onClick={() => void setup.enableSigning()}
                >
                    {setup.status === 'enabling-signing'
                        ? m['developerPortal.guides.referrals.readiness.enablingSigning']()
                        : m['developerPortal.guides.referrals.readiness.enableSigning']()}
                </button>
            )}
            {setup.canEnableReadableDelivery && (
                <div className="space-y-2 rounded-xl bg-grayscale-100 p-3">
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
                        className={REFERRAL_SECONDARY}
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
                        className="flex flex-wrap items-center justify-between gap-2"
                    >
                        <span className="text-xs text-grayscale-600" dir="ltr">
                            {webhook.referrerId}
                        </span>
                        <button
                            type="button"
                            className={REFERRAL_SECONDARY}
                            onClick={() => void setup.sendWebhookTest(webhook.referrerId)}
                            disabled={setup.busy}
                        >
                            {setup.status === 'sending-test'
                                ? m['developerPortal.guides.referrals.live.sendingTest']()
                                : m['developerPortal.guides.referrals.live.sendWebhookTest']()}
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
    promotionUrl,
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
    promotionUrl: string | undefined;
    productionReview: boolean;
}) => {
    const [confirmedPlan, setConfirmedPlan] = useState<Setup['preview']>();
    const { preview } = setup;
    const canApply =
        preview &&
        (preview.kind === 'update' || preview.kind === 'create') &&
        (stage !== 'production' || productionReview);
    const environment = {
        local: m['developerPortal.guides.referrals.live.local'](),
        staging: m['developerPortal.guides.referrals.live.staging'](),
        production: m['developerPortal.guides.referrals.live.production'](),
    }[stage];
    const contractUri = preview?.kind === 'unchanged' ? preview.uri : setup.publishedUri;

    return (
        <div className="space-y-5">
            <ReferralDelivery draft={draft} onChange={onChange} />
            {productionReview && program && (
                <ProductionReview preview={preview} program={program} />
            )}
            <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-grayscale-900">
                        {m['developerPortal.guides.referrals.live.review']()}
                    </h3>
                    <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${stage === 'production' ? 'bg-amber-50 text-amber-900' : 'bg-grayscale-100 text-grayscale-700'}`}
                    >
                        {environment}
                    </span>
                </div>
                <p className="text-sm text-grayscale-700">
                    {m['developerPortal.guides.referrals.live.checkHint']()}
                </p>
                {!program && (
                    <p role="status" className="text-sm text-amber-900">
                        {m['developerPortal.guides.referrals.form.incomplete']()}
                    </p>
                )}
                <div className="flex flex-wrap gap-3 pt-4">
                    <button
                        type="button"
                        className={REFERRAL_PRIMARY}
                        disabled={!program || setup.busy}
                        onClick={() => void setup.preflight()}
                    >
                        {setup.status === 'checking'
                            ? m['developerPortal.guides.referrals.live.checking']()
                            : m['developerPortal.guides.referrals.live.checkSetup']()}
                    </button>
                    <button
                        type="button"
                        className={`inline-flex items-center justify-center gap-2 border-solid bg-white ${REFERRAL_SECONDARY}`}
                        disabled={!program}
                        onClick={download}
                    >
                        <IonIcon icon={downloadOutline} aria-hidden="true" className="size-4" />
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
                        className={`rounded-xl p-3 text-sm ${preview.kind === 'frozen' ? 'bg-amber-50 text-amber-900' : 'bg-grayscale-100 text-grayscale-800'}`}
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
                    <div className="space-y-3">
                        {preview.requiresConsent && (
                            <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                                <input
                                    type="checkbox"
                                    className="mt-0.5 size-4 shrink-0 accent-emerald-600"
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
                            <p className="text-xs text-amber-900">
                                {m['developerPortal.guides.referrals.live.productionReview']()}
                            </p>
                        )}
                        <button
                            type="button"
                            disabled={
                                setup.busy || (preview.requiresConsent && confirmedPlan !== preview)
                            }
                            className={REFERRAL_PRIMARY}
                            onClick={() => void setup.apply(confirmedPlan === preview)}
                        >
                            {setup.status === 'applying'
                                ? m['developerPortal.guides.referrals.live.applying']()
                                : productionReview
                                  ? m['developerPortal.guides.referrals.promotion.promote']()
                                  : m['developerPortal.guides.referrals.live.apply']({
                                        environment,
                                    })}
                        </button>
                    </div>
                )}
            </section>
            <Readiness setup={setup} draft={draft} />
            {stage === 'staging' && (
                <ReferralSelfTest
                    test={test}
                    allowStart={setup.canSendTestReferral}
                    onStart={onStartTest}
                />
            )}
            {stage === 'staging' && (
                <section className="space-y-3 rounded-xl border border-grayscale-200 p-4">
                    <h3 className="font-semibold text-grayscale-900">
                        {m['developerPortal.guides.referrals.promotion.promote']()}
                    </h3>
                    <p className="text-sm text-grayscale-700">
                        {m['developerPortal.guides.referrals.promotion.stagingHint']()}
                    </p>
                    {promotionUrl && (
                        <a
                            className={`inline-block ${REFERRAL_SECONDARY}`}
                            href={promotionUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {m['developerPortal.guides.referrals.promotion.reviewProduction']()}
                        </a>
                    )}
                </section>
            )}
            {program && contractUri && (
                <ReferralHandoff
                    program={program}
                    contractUri={contractUri}
                    disabled={setup.busy || test.busy}
                />
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium">
                <a
                    href={CLI_DOCS}
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-4"
                >
                    {m['developerPortal.guides.referrals.live.cliSetup']()}
                </a>
                <a
                    href={INTEGRATION_DOCS}
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-4"
                >
                    {m['developerPortal.guides.referrals.launch.integrationGuide']()}
                </a>
            </div>
        </div>
    );
};
