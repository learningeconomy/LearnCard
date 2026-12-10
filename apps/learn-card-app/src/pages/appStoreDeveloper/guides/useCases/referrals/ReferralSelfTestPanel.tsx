import { useState } from 'react';
import { IonIcon, IonSpinner } from '@ionic/react';
import {
    alertCircleOutline,
    checkmarkCircleOutline,
    documentTextOutline,
    flaskOutline,
    lockClosedOutline,
    notificationsOutline,
    refreshOutline,
    sendOutline,
    shieldCheckmarkOutline,
    timeOutline,
} from 'ionicons/icons';
import { Link } from 'react-router-dom';

import * as m from '../../../../../paraglide/messages.js';
import { REFERRAL_INPUT, REFERRAL_PRIMARY, REFERRAL_SECONDARY } from './ReferralGuideFields';
import type { useReferralSelfTest } from './useReferralSelfTest';

const primary = `inline-flex items-center justify-center gap-2 self-start text-start ${REFERRAL_PRIMARY}`;
const secondary = `inline-flex items-center justify-center gap-2 self-start bg-white text-start ${REFERRAL_SECONDARY}`;

const phaseText = () => ({
    'awaiting-consent': m['developerPortal.guides.referrals.selfTest.accept'](),
    'outcome-unconfirmed': m['developerPortal.guides.referrals.selfTest.confirmOutcome'](),
    'awaiting-outcome-share': m['developerPortal.guides.referrals.selfTest.share'](),
    'awaiting-webhook': m['developerPortal.guides.referrals.selfTest.waitWebhook'](),
    complete: m['developerPortal.guides.referrals.selfTest.complete'](),
    ended: m['developerPortal.guides.referrals.selfTest.ended'](),
});

export const ReferralSelfTest = ({
    test,
    allowStart,
    onStart,
}: {
    test: ReturnType<typeof useReferralSelfTest>;
    allowStart: boolean;
    onStart: () => void;
}) => {
    const [templateUri, setTemplateUri] = useState('');
    const { state, busy, templates, error, activity } = test;
    const phase = state?.phase;
    const needsLearner = phase === 'awaiting-consent' || phase === 'awaiting-outcome-share';
    const canContinue =
        needsLearner || phase === 'awaiting-webhook' || phase === 'outcome-unconfirmed';
    const issuingOutcome = phase === 'outcome-unconfirmed' && activity === 'advancing';
    const showPrivacyLink = needsLearner || (phase === 'outcome-unconfirmed' && !issuingOutcome);
    const showAlertsLink =
        phase === 'awaiting-outcome-share' || (phase === 'outcome-unconfirmed' && !issuingOutcome);
    const canStart = test.canStart && allowStart;
    const errorText = {
        'not-available': m['developerPortal.guides.referrals.selfTest.unavailable'](),
        'setup-changed': m['developerPortal.guides.referrals.selfTest.setupChanged'](),
        'existing-consent': m['developerPortal.guides.referrals.selfTest.existingConsent'](),
        'template-unavailable':
            m['developerPortal.guides.referrals.selfTest.templateUnavailable'](),
        'signer-unavailable': m['developerPortal.guides.referrals.selfTest.signerUnavailable'](),
        'test-failed': m['developerPortal.guides.referrals.selfTest.failed'](),
        'webhook-failed': m['developerPortal.guides.referrals.selfTest.webhookFailed'](),
    };

    return (
        <section className="flex min-w-0 flex-col gap-5 rounded-[20px] border border-solid border-grayscale-200 bg-white p-4 sm:p-5">
            <h3 className="flex min-w-0 items-center gap-2.5 text-base font-semibold leading-6 text-grayscale-900">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-grayscale-100 text-grayscale-800">
                    <IonIcon icon={flaskOutline} aria-hidden="true" className="size-5" />
                </span>
                {m['developerPortal.guides.referrals.selfTest.title']()}
            </h3>
            {phase ? (
                <p
                    role="status"
                    className={`flex items-start gap-3 rounded-xl px-4 py-3 text-sm leading-6 ${phase === 'complete' ? 'bg-emerald-50 text-emerald-900' : 'bg-grayscale-100 text-grayscale-800'}`}
                >
                    <IonIcon
                        icon={phase === 'complete' ? checkmarkCircleOutline : timeOutline}
                        className="mt-1 size-4 shrink-0"
                        aria-hidden="true"
                    />
                    {issuingOutcome
                        ? m['developerPortal.guides.referrals.live.checking']()
                        : phaseText()[phase]}
                </p>
            ) : (
                <p className="text-sm leading-6 text-grayscale-700">
                    {m['developerPortal.guides.referrals.selfTest.intro']()}
                </p>
            )}
            {test.webhooksVerified && (
                <p
                    className="flex items-start gap-3 text-sm leading-6 text-emerald-800"
                    role="status"
                >
                    <IonIcon
                        icon={checkmarkCircleOutline}
                        className="mt-1 size-4 shrink-0"
                        aria-hidden="true"
                    />
                    {m['developerPortal.guides.referrals.selfTest.webhooksVerified']()}
                </p>
            )}
            {!state && !canStart && (
                <p className="rounded-xl bg-grayscale-100 p-3 text-sm leading-relaxed text-grayscale-700">
                    {!test.webhooksConfigured
                        ? m['developerPortal.guides.referrals.selfTest.webhooksRequired']()
                        : !test.testers
                          ? m['developerPortal.guides.referrals.selfTest.rollout']()
                          : m['developerPortal.guides.referrals.selfTest.unavailable']()}
                </p>
            )}
            {!state && canStart && (
                <>
                    <p className="text-sm leading-6 text-grayscale-700">
                        {m['developerPortal.guides.referrals.selfTest.rollout']()}
                    </p>
                    <p className="flex items-start gap-2.5 rounded-xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">
                        <IonIcon
                            icon={lockClosedOutline}
                            className="mt-0.5 size-4 shrink-0"
                            aria-hidden="true"
                        />
                        {m['developerPortal.guides.referrals.selfTest.lockWarning']()}
                    </p>
                    {!templates ? (
                        <button
                            type="button"
                            className={secondary}
                            disabled={busy}
                            onClick={() => void test.loadTemplates()}
                        >
                            {activity === 'loading-templates' ? (
                                <>
                                    <IonSpinner
                                        name="crescent"
                                        className="size-4 shrink-0"
                                        aria-hidden="true"
                                    />
                                    {m[
                                        'developerPortal.guides.referrals.selfTest.loadingTemplates'
                                    ]()}
                                </>
                            ) : (
                                <>
                                    <IonIcon
                                        icon={documentTextOutline}
                                        className="size-4 shrink-0"
                                        aria-hidden="true"
                                    />
                                    {m['developerPortal.guides.referrals.selfTest.loadTemplates']()}
                                </>
                            )}
                        </button>
                    ) : templates.length ? (
                        <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-grayscale-800">
                            <span>{m['developerPortal.guides.referrals.selfTest.template']()}</span>
                            <select
                                className={`min-w-0 ${REFERRAL_INPUT}`}
                                value={templateUri}
                                onChange={event => setTemplateUri(event.target.value)}
                                disabled={busy}
                            >
                                <option value="">
                                    {m[
                                        'developerPortal.guides.referrals.selfTest.chooseTemplate'
                                    ]()}
                                </option>
                                {templates.map(template => (
                                    <option key={template.uri} value={template.uri}>
                                        {template.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                    ) : (
                        <p role="status" className="text-sm text-grayscale-600">
                            {m['developerPortal.guides.referrals.selfTest.noTemplates']()}
                        </p>
                    )}
                    {!!templates?.length && (
                        <button
                            type="button"
                            className={primary}
                            disabled={
                                !templates.some(template => template.uri === templateUri) || busy
                            }
                            onClick={() => {
                                onStart();
                                void test.start(templateUri);
                            }}
                        >
                            {activity === 'starting' ? (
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
                                    {m['developerPortal.guides.referrals.live.sendTestReferral']()}
                                </>
                            )}
                        </button>
                    )}
                </>
            )}
            {(canContinue || showPrivacyLink) && (
                <div className="flex flex-wrap items-center gap-3">
                    {showAlertsLink && (
                        <Link to="/notifications" className={secondary}>
                            <IonIcon
                                icon={notificationsOutline}
                                className="size-4 shrink-0"
                                aria-hidden="true"
                            />
                            {m['developerPortal.guides.referrals.selfTest.openAlerts']()}
                        </Link>
                    )}
                    {showPrivacyLink && (
                        <Link to="/privacy-and-data" className={secondary}>
                            <IonIcon
                                icon={shieldCheckmarkOutline}
                                className="size-4 shrink-0"
                                aria-hidden="true"
                            />
                            {m['developerPortal.guides.referrals.selfTest.openPrivacy']()}
                        </Link>
                    )}
                    {canContinue && (
                        <button
                            type="button"
                            className={secondary}
                            disabled={busy || !test.canAdvance}
                            onClick={() => void test.advance()}
                        >
                            {activity === 'advancing' ? (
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
                                        icon={refreshOutline}
                                        className="size-4 shrink-0"
                                        aria-hidden="true"
                                    />
                                    {m['developerPortal.guides.referrals.selfTest.checkProgress']()}
                                </>
                            )}
                        </button>
                    )}
                </div>
            )}
            {canContinue && !test.partnerSelected && (
                <p className="text-sm leading-6 text-grayscale-700">
                    {m['developerPortal.guides.referrals.selfTest.returnToPartner']()}
                </p>
            )}
            {canContinue && test.partnerSelected && !test.testers && (
                <p className="text-sm leading-6 text-grayscale-700">
                    {m['developerPortal.guides.referrals.selfTest.rollout']()}
                </p>
            )}
            {(phase === 'ended' ||
                phase === 'outcome-unconfirmed' ||
                phase === 'complete' ||
                error === 'setup-changed') && (
                <div className="border-t border-solid border-grayscale-200 pt-4">
                    <button
                        type="button"
                        className={secondary}
                        disabled={busy}
                        onClick={test.reset}
                    >
                        <IonIcon
                            icon={refreshOutline}
                            className="size-4 shrink-0"
                            aria-hidden="true"
                        />
                        {m['developerPortal.guides.referrals.selfTest.reset']()}
                    </button>
                </div>
            )}
            {error && (
                <p
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-solid border-red-100 bg-red-50 p-3 text-sm leading-relaxed text-red-700"
                >
                    <IonIcon
                        icon={alertCircleOutline}
                        className="mt-0.5 size-4 shrink-0"
                        aria-hidden="true"
                    />
                    {errorText[error]}
                </p>
            )}
        </section>
    );
};
