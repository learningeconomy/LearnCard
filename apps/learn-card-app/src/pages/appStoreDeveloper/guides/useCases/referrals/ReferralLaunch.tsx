import { useState } from 'react';
import { IonIcon } from '@ionic/react';
import { checkmarkCircleOutline, downloadOutline, ellipseOutline } from 'ionicons/icons';

import * as m from '../../../../../paraglide/messages.js';
import { DEVELOPER_DOCS } from '../../../../../helpers/externalLinkHelpers';
import { REFERRAL_PRIMARY, REFERRAL_SECONDARY, ReferralDelivery } from './ReferralGuideFields';
import type { ReferralProgramDraft } from './referralProgramDraft';
import type { useReferralProgramSetup } from './useReferralProgramSetup';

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
        case 'test-referral-failed':
            return m['developerPortal.guides.referrals.live.testFailed']();
        default:
            return m['developerPortal.guides.referrals.live.checkFailed']();
    }
};

const getPlanText = (kind: NonNullable<Setup['preview']>['kind']): string => {
    switch (kind) {
        case 'create':
            return m['developerPortal.guides.referrals.live.planCreate']();
        case 'update':
            return m['developerPortal.guides.referrals.live.planUpdate']();
        case 'frozen':
            return m['developerPortal.guides.referrals.live.planFrozen']();
        case 'unchanged':
            return m['developerPortal.guides.referrals.live.planUnchanged']();
    }
};

const Readiness = ({ setup, draft }: { setup: Setup; draft: ReferralProgramDraft }) => {
    const { readiness } = setup;
    if (!readiness) return null;

    const checks = [
        { label: m['developerPortal.guides.referrals.live.contract'](), ready: readiness.contract },
        { label: m['developerPortal.guides.referrals.live.signing'](), ready: readiness.signing },
        {
            label: m['developerPortal.guides.referrals.live.readable'](),
            ready: draft.readable ? readiness.readableDelivery : undefined,
        },
        {
            label: m['developerPortal.guides.referrals.live.webhook'](),
            ready: draft.webhookEnv.trim() ? readiness.webhook : undefined,
        },
        { label: m['developerPortal.guides.referrals.live.testers'](), ready: readiness.testers },
    ];

    return (
        <section className="space-y-2">
            <h3 className="font-semibold text-grayscale-900">
                {m['developerPortal.guides.referrals.live.checklist']()}
            </h3>
            <ul className="divide-y divide-grayscale-100 rounded-xl border border-grayscale-200 px-3">
                {checks.map(({ label, ready }) => (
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
                            {ready === undefined
                                ? m['developerPortal.guides.referrals.live.optional']()
                                : ready
                                  ? m['developerPortal.guides.referrals.live.ready']()
                                  : m['developerPortal.guides.referrals.live.pending']()}
                        </span>
                    </li>
                ))}
            </ul>
            {readiness.webhooks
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
        </section>
    );
};

export const ReferralLaunch = ({
    draft,
    onChange,
    valid,
    stage,
    setup,
    download,
}: {
    draft: ReferralProgramDraft;
    onChange: (next: ReferralProgramDraft) => void;
    valid: boolean;
    stage: Stage;
    setup: Setup;
    download: () => void;
}) => {
    const [confirmedPlan, setConfirmedPlan] = useState<Setup['preview']>();
    const { preview } = setup;
    const canApply = preview && (preview.kind === 'create' || preview.kind === 'update');
    const environment = {
        local: m['developerPortal.guides.referrals.live.local'](),
        staging: m['developerPortal.guides.referrals.live.staging'](),
        production: m['developerPortal.guides.referrals.live.production'](),
    }[stage];
    const contractUri = preview?.kind === 'unchanged' ? preview.uri : undefined;

    return (
        <div className="space-y-5">
            <ReferralDelivery draft={draft} onChange={onChange} />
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
                {!valid && (
                    <p role="status" className="text-sm text-amber-900">
                        {m['developerPortal.guides.referrals.form.incomplete']()}
                    </p>
                )}
                <div className="flex flex-wrap gap-3 pt-4">
                    <button
                        type="button"
                        className={REFERRAL_PRIMARY}
                        disabled={!valid || setup.busy}
                        onClick={() => void setup.preflight()}
                    >
                        {setup.status === 'checking'
                            ? m['developerPortal.guides.referrals.live.checking']()
                            : m['developerPortal.guides.referrals.live.checkSetup']()}
                    </button>
                    <button
                        type="button"
                        className={`inline-flex items-center justify-center gap-2 border-solid bg-white ${REFERRAL_SECONDARY}`}
                        disabled={!valid}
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
                        {getPlanText(preview.kind)}
                    </div>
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
                                : m['developerPortal.guides.referrals.live.apply']({ environment })}
                        </button>
                    </div>
                )}
            </section>
            <Readiness setup={setup} draft={draft} />
            {contractUri && (
                <section className="space-y-2">
                    <h3 className="font-semibold text-grayscale-900">
                        {m['developerPortal.guides.referrals.live.handoff']()}
                    </h3>
                    <p
                        className="break-all rounded-xl bg-grayscale-100 p-3 text-xs text-grayscale-800"
                        dir="ltr"
                    >
                        <code className="font-mono">{contractUri}</code>
                    </p>
                    {setup.canSendTestReferral && (
                        <button
                            type="button"
                            className={REFERRAL_SECONDARY}
                            disabled={setup.busy || !!setup.testRequest}
                            onClick={() => void setup.sendTestReferral()}
                        >
                            {setup.status === 'sending-test'
                                ? m['developerPortal.guides.referrals.live.sendingTest']()
                                : m['developerPortal.guides.referrals.live.sendTestReferral']()}
                        </button>
                    )}
                    {setup.testRequest && (
                        <p role="status" className="text-sm text-emerald-800">
                            {m['developerPortal.guides.referrals.live.testSent']()}
                        </p>
                    )}
                </section>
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
