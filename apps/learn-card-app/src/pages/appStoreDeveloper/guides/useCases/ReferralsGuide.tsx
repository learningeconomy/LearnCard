import { useId, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { IonIcon } from '@ionic/react';
import { chevronForwardOutline, eyeOutline } from 'ionicons/icons';
import { OrgProfileIdValidator } from '@learncard/types';
import { useTenantConfig } from 'learn-card-base/config/TenantConfigProvider';

import * as m from '../../../../paraglide/messages.js';
import {
    REFERRAL_PRIMARY,
    REFERRAL_SECONDARY,
    getReferralPersonalFields,
    ReferralParticipants,
    ReferralSharing,
} from './referrals/ReferralGuideFields';
import { ReferralLaunch } from './referrals/ReferralLaunch';
import { ReferralLearnerPreview } from './referrals/ReferralLearnerPreview';
import {
    createReferralProgramDraft,
    exportReferralProgramYaml,
    importReferralProgramYaml,
    listReferralProgramFields,
    validateReferralProgramDraft,
} from './referrals/referralProgramDraft';
import { useReferralProgramSetup } from './referrals/useReferralProgramSetup';

const displayName = (organization: { displayName: string; profileId: string }): string =>
    organization.displayName.trim() || organization.profileId.trim();

const getSteps = () => [
    {
        title: m['developerPortal.guides.referrals.participants.title'](),
        hint: m['developerPortal.guides.referrals.form.participantsHint'](),
    },
    {
        title: m['developerPortal.guides.referrals.sharing.title'](),
        hint: m['developerPortal.guides.referrals.form.sharingHint'](),
    },
    {
        title: m['developerPortal.guides.referrals.launch.title'](),
        hint: m['developerPortal.guides.referrals.live.intro'](),
    },
];

export const ReferralsGuide = () => {
    const [draft, setDraft] = useState(createReferralProgramDraft);
    const [step, setStep] = useState(0);
    const [showStepError, setShowStepError] = useState(false);
    const [showPreview, setShowPreview] = useState(false);
    const [importing, setImporting] = useState(false);
    const [importError, setImportError] = useState(false);
    const importInput = useRef<HTMLInputElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const previewId = useId();
    const tenant = useTenantConfig();
    const profileFields = listReferralProgramFields(tenant.tenantId, tenant.verifiableDataSchemas);
    const personalFields = getReferralPersonalFields();
    const parsed = validateReferralProgramDraft(draft);
    const spec = parsed.success ? parsed.data : undefined;
    const program = spec?.referralPrograms?.[0];
    const setup = useReferralProgramSetup(program);
    const steps = getSteps();
    const referrerIds = draft.referrers.map(referrer => referrer.profileId.trim());
    const partnerId = draft.partner.profileId.trim();
    const participantsReady =
        Boolean(draft.name.trim()) &&
        OrgProfileIdValidator.safeParse(partnerId).success &&
        referrerIds.length > 0 &&
        referrerIds.every(id => OrgProfileIdValidator.safeParse(id).success && id !== partnerId) &&
        new Set(referrerIds).size === referrerIds.length;
    const stage = steps[step]!;

    const changeStep = (index: number) => {
        setShowStepError(false);
        setStep(index);
        requestAnimationFrame(() => {
            heading.current?.focus({ preventScroll: true });
            heading.current?.scrollIntoView?.({ block: 'nearest' });
        });
    };

    const next = () => {
        if ((step === 0 && !participantsReady) || (step === 1 && !program)) {
            setShowStepError(true);
            return;
        }
        changeStep(step + 1);
    };

    const download = () => {
        if (!spec) return;
        const file = new Blob([exportReferralProgramYaml(spec)], { type: 'application/yaml' });
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'referral.yaml';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const importDraft = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        setImporting(true);
        setImportError(false);
        try {
            if (file.size > 128 * 1024) throw new Error();
            setDraft(importReferralProgramYaml(await file.text()));
            changeStep(0);
        } catch {
            setImportError(true);
        } finally {
            setImporting(false);
        }
    };

    return (
        <article className="mx-auto max-w-6xl space-y-5 px-4 py-6 text-start font-poppins text-sm text-grayscale-700 sm:px-6 sm:py-8">
            <header className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-semibold text-grayscale-900">
                        {m['developerPortal.guides.useCases.referrals.subtitle']()}
                    </h1>
                    <p className="mt-1 text-sm leading-relaxed text-grayscale-600">
                        {m['developerPortal.guides.referrals.form.intro']()}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        disabled={importing || setup.busy}
                        onClick={() => importInput.current?.click()}
                        className={REFERRAL_SECONDARY}
                    >
                        {importing
                            ? m['developerPortal.guides.referrals.form.importing']()
                            : m['developerPortal.guides.referrals.form.import']()}
                    </button>
                    <input
                        ref={importInput}
                        type="file"
                        accept=".yaml,.yml,.json"
                        onChange={event => void importDraft(event)}
                        hidden
                    />
                    <button
                        type="button"
                        aria-expanded={showPreview}
                        aria-controls={previewId}
                        onClick={() => setShowPreview(open => !open)}
                        className={`inline-flex items-center gap-2 min-[1024px]:hidden ${REFERRAL_SECONDARY}`}
                    >
                        <IonIcon icon={eyeOutline} aria-hidden="true" />
                        {showPreview
                            ? m['developerPortal.guides.referrals.form.hidePreview']()
                            : m['developerPortal.guides.referrals.preview.title']()}
                    </button>
                </div>
            </header>
            {importError && (
                <p
                    role="alert"
                    className="rounded-xl border border-red-100 bg-red-50 p-3 text-red-700"
                >
                    {m['developerPortal.guides.referrals.form.importError']()}
                </p>
            )}
            <nav aria-label={m['developerPortal.guides.referrals.form.steps']()}>
                <ol className="grid grid-cols-3 gap-1.5 rounded-[20px] bg-grayscale-100 p-1.5 sm:gap-2">
                    {steps.map(({ title }, index) => (
                        <li key={title} className="min-w-0">
                            <button
                                type="button"
                                aria-current={index === step ? 'step' : undefined}
                                onClick={() => changeStep(index)}
                                className={`flex min-h-10 w-full items-center justify-center gap-2 rounded-[20px] px-2 py-2 text-center text-xs font-medium leading-snug transition-colors sm:text-sm ${index === step ? 'bg-grayscale-900 text-white' : 'text-grayscale-700 hover:bg-grayscale-200'}`}
                            >
                                {title}
                            </button>
                        </li>
                    ))}
                </ol>
            </nav>
            <div className="grid items-start gap-5 min-[1024px]:grid-cols-[minmax(0,1fr)_minmax(0,.83fr)]">
                <section className="min-w-0 rounded-[20px] border border-grayscale-200 bg-white p-4 sm:p-6">
                    <div className="mb-5">
                        <h2
                            ref={heading}
                            tabIndex={-1}
                            className="text-xl font-semibold text-grayscale-900 focus:outline-none"
                        >
                            {stage.title}
                        </h2>
                        <p className="mt-1 leading-relaxed text-grayscale-600">{stage.hint}</p>
                    </div>
                    {step === 0 && <ReferralParticipants draft={draft} onChange={setDraft} />}
                    {step === 1 && (
                        <ReferralSharing
                            draft={draft}
                            onChange={setDraft}
                            profileFields={profileFields}
                        />
                    )}
                    {step === 2 && (
                        <ReferralLaunch
                            draft={draft}
                            onChange={setDraft}
                            stage={tenant.stage}
                            valid={Boolean(program)}
                            setup={setup}
                            download={download}
                        />
                    )}
                    {showStepError && (
                        <p
                            role="alert"
                            className="mt-4 rounded-xl border border-red-100 bg-red-50 p-3 text-red-700"
                        >
                            {step === 0
                                ? m['developerPortal.guides.referrals.form.invalidParticipants']()
                                : m['developerPortal.guides.referrals.form.incomplete']()}
                        </p>
                    )}
                    <div className="mt-6 flex items-center justify-between gap-2 border-t border-grayscale-100 pt-4">
                        {step > 0 && (
                            <button
                                type="button"
                                className={REFERRAL_SECONDARY}
                                onClick={() => changeStep(step - 1)}
                            >
                                {m['common.back']()}
                            </button>
                        )}
                        {step < steps.length - 1 && (
                            <button
                                type="button"
                                className={`ms-auto inline-flex items-center gap-2 ${REFERRAL_PRIMARY}`}
                                onClick={next}
                            >
                                {m['common.continue']()}
                                <IonIcon
                                    icon={chevronForwardOutline}
                                    className="rtl:rotate-180"
                                    aria-hidden="true"
                                />
                            </button>
                        )}
                    </div>
                </section>
                <aside
                    id={previewId}
                    className={`order-first min-w-0 min-[1024px]:sticky min-[1024px]:top-6 min-[1024px]:order-last min-[1024px]:block ${showPreview ? 'block' : 'hidden'}`}
                >
                    <ReferralLearnerPreview
                        programName={draft.name}
                        partner={displayName(draft.partner)}
                        referrers={draft.referrers.map(displayName)}
                        personalFields={draft.personalFields.map(
                            field =>
                                personalFields.find(option => option.key === field.key)?.label ??
                                field.key
                        )}
                        verifiableDataFields={draft.verifiableDataFields.map(
                            field =>
                                profileFields.find(option => option.key === field.key)?.label ??
                                field.key
                        )}
                        outcomeCategory={draft.outcomeCategory}
                        outcomeIssuer={displayName(draft.outcomeIssuer)}
                        readableDelivery={draft.readable}
                        invitationLabel={tenant.branding.contractRequestLabel}
                    />
                </aside>
            </div>
        </article>
    );
};
