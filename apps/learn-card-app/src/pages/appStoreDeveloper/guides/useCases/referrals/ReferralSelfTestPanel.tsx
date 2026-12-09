import { useState } from 'react';
import { Link } from 'react-router-dom';

import * as m from '../../../../../paraglide/messages.js';
import { REFERRAL_INPUT, REFERRAL_PRIMARY, REFERRAL_SECONDARY } from './ReferralGuideFields';
import type { useReferralSelfTest } from './useReferralSelfTest';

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
    const canContinue = needsLearner || phase === 'awaiting-webhook';
    const canStart = test.canStart && allowStart;
    const errorText = {
        'not-available': m['developerPortal.guides.referrals.selfTest.unavailable'](),
        'existing-consent': m['developerPortal.guides.referrals.selfTest.existingConsent'](),
        'template-unavailable':
            m['developerPortal.guides.referrals.selfTest.templateUnavailable'](),
        'signer-unavailable': m['developerPortal.guides.referrals.selfTest.signerUnavailable'](),
        'test-failed': m['developerPortal.guides.referrals.selfTest.failed'](),
        'webhook-failed': m['developerPortal.guides.referrals.selfTest.webhookFailed'](),
    };

    return (
        <section className="space-y-3 rounded-xl border border-grayscale-200 p-4">
            <h3 className="font-semibold text-grayscale-900">
                {m['developerPortal.guides.referrals.selfTest.title']()}
            </h3>
            {phase ? (
                <p className="text-sm text-grayscale-700" role="status">
                    {phaseText()[phase]}
                </p>
            ) : (
                <p className="text-sm text-grayscale-700">
                    {m['developerPortal.guides.referrals.selfTest.intro']()}
                </p>
            )}
            {test.webhooksVerified && (
                <p className="text-sm text-emerald-800" role="status">
                    {m['developerPortal.guides.referrals.selfTest.webhooksVerified']()}
                </p>
            )}
            {!state && !canStart && (
                <p className="text-sm text-grayscale-600">
                    {m['developerPortal.guides.referrals.selfTest.unavailable']()}
                </p>
            )}
            {!state && canStart && (
                <>
                    <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                        {m['developerPortal.guides.referrals.selfTest.lockWarning']()}
                    </p>
                    {!templates ? (
                        <button
                            type="button"
                            className={REFERRAL_SECONDARY}
                            disabled={busy}
                            onClick={() => void test.loadTemplates()}
                        >
                            {activity === 'loading-templates'
                                ? m['developerPortal.guides.referrals.selfTest.loadingTemplates']()
                                : m['developerPortal.guides.referrals.selfTest.loadTemplates']()}
                        </button>
                    ) : templates.length ? (
                        <label className="block space-y-1 text-xs font-medium text-grayscale-800">
                            <span>{m['developerPortal.guides.referrals.selfTest.template']()}</span>
                            <select
                                className={REFERRAL_INPUT}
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
                            className={REFERRAL_PRIMARY}
                            disabled={
                                !templates.some(template => template.uri === templateUri) || busy
                            }
                            onClick={() => {
                                onStart();
                                void test.start(templateUri);
                            }}
                        >
                            {activity === 'starting'
                                ? m['developerPortal.guides.referrals.live.sendingTest']()
                                : m['developerPortal.guides.referrals.live.sendTestReferral']()}
                        </button>
                    )}
                </>
            )}
            {canContinue && (
                <div className="flex flex-wrap items-center gap-3">
                    {needsLearner && (
                        <Link to="/privacy-and-data" className={REFERRAL_SECONDARY}>
                            {m['developerPortal.guides.referrals.selfTest.openPrivacy']()}
                        </Link>
                    )}
                    <button
                        type="button"
                        className={REFERRAL_SECONDARY}
                        disabled={busy}
                        onClick={() => void test.advance()}
                    >
                        {activity === 'advancing'
                            ? m['developerPortal.guides.referrals.live.checking']()
                            : m['developerPortal.guides.referrals.selfTest.checkProgress']()}
                    </button>
                </div>
            )}
            {(phase === 'ended' || phase === 'outcome-unconfirmed' || phase === 'complete') && (
                <button
                    type="button"
                    className={REFERRAL_SECONDARY}
                    disabled={busy}
                    onClick={test.reset}
                >
                    {m['developerPortal.guides.referrals.selfTest.reset']()}
                </button>
            )}
            {error && (
                <p role="alert" className="text-sm text-red-700">
                    {errorText[error]}
                </p>
            )}
        </section>
    );
};
