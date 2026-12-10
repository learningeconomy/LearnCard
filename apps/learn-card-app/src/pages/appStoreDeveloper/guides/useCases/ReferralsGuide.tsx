import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { IonIcon } from '@ionic/react';
import {
    chevronForwardOutline,
    eyeOutline,
    peopleOutline,
    rocketOutline,
    shieldCheckmarkOutline,
} from 'ionicons/icons';
import { isDirectReferralProgram, OrgProfileIdValidator } from '@learncard/types';
import { useTenantConfig } from 'learn-card-base/config/TenantConfigProvider';
import { currentUserStore } from 'learn-card-base/stores/currentUserStore';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import {
    LEARNCARD_NETWORK_STAGING_URL,
    LEARNCARD_NETWORK_URL,
} from 'learn-card-base/constants/Networks';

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
import { useReferralSelfTest } from './referrals/useReferralSelfTest';
import {
    clearReferralPromotion,
    makeReferralPromotionLink,
    readReferralPromotion,
} from './referrals/referralPromotionLink';

const displayName = (organization: { displayName: string; profileId: string }): string =>
    organization.displayName.trim() || organization.profileId.trim();

const getSteps = () => [
    {
        title: m['developerPortal.guides.referrals.participants.title'](),
        hint: m['developerPortal.guides.referrals.form.participantsHint'](),
        icon: peopleOutline,
    },
    {
        title: m['developerPortal.guides.referrals.sharing.title'](),
        hint: m['developerPortal.guides.referrals.form.sharingHint'](),
        icon: shieldCheckmarkOutline,
    },
    {
        title: m['developerPortal.guides.referrals.launch.title'](),
        hint: m['developerPortal.guides.referrals.live.intro'](),
        icon: rocketOutline,
    },
];

const readSavedDraft = (key: string) => {
    try {
        const item = sessionStorage.getItem(key);
        if (!item) return;
        const { spec, contractUri } = JSON.parse(item);
        if (typeof spec === 'string' && typeof contractUri === 'string')
            return { draft: importReferralProgramYaml(spec), contractUri };
    } catch {
        // A missing or obsolete draft can be rebuilt in the guide.
    }
};

const readPromotionDraft = () => {
    try {
        const link = readReferralPromotion();
        if (link) return { draft: importReferralProgramYaml(link.spec), receipt: link.receipt };
    } catch {
        // The transfer is subject to the same validation as a YAML import.
    }
};

export const ReferralsGuide = () => {
    const tenant = useTenantConfig();
    const network = networkStore.use.networkUrl().replace(/\/$/, '');
    const uid = currentUserStore.use.currentUser()?.uid;
    const draftKey =
        uid && tenant.stage === 'staging' && network === LEARNCARD_NETWORK_STAGING_URL
            ? `learncard.referral-test-draft:${JSON.stringify([tenant.tenantId, uid])}`
            : undefined;
    return (
        <ReferralWizard
            key={JSON.stringify([tenant.tenantId, network, uid])}
            draftKey={draftKey}
            allowProductionReview={
                tenant.stage === 'production' && network === LEARNCARD_NETWORK_URL
            }
        />
    );
};

const ReferralWizard = ({
    draftKey,
    allowProductionReview,
}: {
    draftKey: string | undefined;
    allowProductionReview: boolean;
}) => {
    const [restored, setRestored] = useState(() =>
        draftKey ? readSavedDraft(draftKey) : undefined
    );
    const [promotion, setPromotion] = useState(() =>
        allowProductionReview ? readPromotionDraft() : undefined
    );
    const [draft, setDraft] = useState(
        () => restored?.draft ?? promotion?.draft ?? createReferralProgramDraft()
    );
    const [step, setStep] = useState(restored || promotion ? 2 : 0);
    const [showStepError, setShowStepError] = useState(false);
    const [showPreview, setShowPreview] = useState(false);
    const [importing, setImporting] = useState(false);
    const [importError, setImportError] = useState(false);
    const importInput = useRef<HTMLInputElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const previewPanel = useRef<HTMLDivElement>(null);
    const previewHeading = useRef<HTMLHeadingElement>(null);
    const previewToggle = useRef<HTMLButtonElement>(null);
    const previewId = useId();
    const tenant = useTenantConfig();
    const profileFields = listReferralProgramFields(tenant.tenantId, tenant.verifiableDataSchemas);
    const personalFields = getReferralPersonalFields();
    const parsed = validateReferralProgramDraft(draft);
    const spec = parsed.success ? parsed.data : undefined;
    const validatedProgram = spec?.referralPrograms?.[0];
    const program =
        validatedProgram && isDirectReferralProgram(validatedProgram)
            ? validatedProgram
            : undefined;
    const steps = getSteps();
    const referrerIds = draft.referrers.map(referrer => referrer.profileId.trim());
    const partnerId = draft.partner.profileId.trim();
    const currentSpec = spec && JSON.stringify(spec);
    const savedSpec = restored && validateReferralProgramDraft(restored.draft);
    const promotionSpec = promotion && validateReferralProgramDraft(promotion.draft);
    const matchesLinkedDraft = !!(
        promotionSpec?.success && currentSpec === JSON.stringify(promotionSpec.data)
    );
    const setup = useReferralProgramSetup(
        program,
        OrgProfileIdValidator.safeParse(partnerId).success
            ? { partner: partnerId, programName: draft.name }
            : undefined,
        matchesLinkedDraft ? promotion?.receipt : undefined
    );
    const { locks } = setup;
    const contractUri = setup.preview?.kind === 'unchanged' ? setup.preview.uri : undefined;
    const preflight = useRef(setup.preflight);
    preflight.current = setup.preflight;
    useEffect(() => {
        if (matchesLinkedDraft) void preflight.current();
    }, [matchesLinkedDraft]);

    const resuming = savedSpec?.success && currentSpec === JSON.stringify(savedSpec.data);
    const test = useReferralSelfTest({
        program,
        contractUri: contractUri ?? (resuming ? restored?.contractUri : undefined),
        reviewedContract: setup.preview?.kind === 'unchanged' ? setup.preview.current : undefined,
        enabled: setup.canSendTestReferral || Boolean(resuming),
    });
    const openProductionReview = async () => {
        if (!draftKey || !test.evidence) return;
        const portable = validateReferralProgramDraft({
            ...draft,
            webhookEnv: 'REFERRAL_WEBHOOK_URL',
            webhookUrl: undefined,
        });
        if (!portable.success) return;
        const receipt = await setup.issuePromotionReceipt(test.evidence);
        if (!receipt) return;
        const link = makeReferralPromotionLink(
            tenant.tenantId,
            JSON.stringify(portable.data),
            receipt
        );
        if (link) window.location.assign(link);
    };

    useEffect(() => {
        if (promotion || (!locks?.recipientsFrozen && !locks?.outcomeIssuerFrozen)) return;
        setDraft(current => {
            const existing = new Map(
                current.referrers.map(profile => [profile.profileId, profile])
            );
            const referrers = locks.recipientsFrozen
                ? locks.recipients.map(id => existing.get(id) ?? { profileId: id, displayName: '' })
                : current.referrers;
            const issuerId = locks.outcomeIssuerFrozen ? locks.currentOutcomeIssuer : undefined;
            const outcomeIssuer =
                issuerId && issuerId !== current.outcomeIssuer.profileId
                    ? { profileId: issuerId === partnerId ? '' : issuerId, displayName: '' }
                    : current.outcomeIssuer;
            if (
                outcomeIssuer.profileId === current.outcomeIssuer.profileId &&
                referrers.length === current.referrers.length &&
                referrers.every((profile, index) => profile === current.referrers[index])
            )
                return current;
            return { ...current, referrers, outcomeIssuer };
        });
    }, [locks, partnerId, promotion]);

    const rememberTestDraft = () => {
        if (!draftKey || !currentSpec || !contractUri) return;
        setRestored({ draft, contractUri });
        try {
            sessionStorage.setItem(draftKey, JSON.stringify({ spec: currentSpec, contractUri }));
        } catch {
            // The current wizard can still run the staging test.
        }
    };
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
            clearReferralPromotion();
            setPromotion(undefined);
            changeStep(0);
        } catch {
            setImportError(true);
        } finally {
            setImporting(false);
        }
    };

    const changePreview = useCallback((open: boolean) => {
        setShowPreview(open);
        requestAnimationFrame(() => {
            const target = open ? previewHeading.current : previewToggle.current;
            target?.focus();
        });
    }, []);

    useEffect(() => {
        const panel = previewPanel.current;
        if (!showPreview || !panel) return;

        const dismissOnEscape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            changePreview(false);
        };
        panel.addEventListener('keydown', dismissOnEscape);
        return () => panel.removeEventListener('keydown', dismissOnEscape);
    }, [changePreview, showPreview]);

    return (
        <article className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 text-start font-poppins text-sm text-grayscale-700 sm:gap-7 sm:px-6 sm:py-8">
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
                        ref={previewToggle}
                        type="button"
                        aria-expanded={showPreview}
                        aria-controls={previewId}
                        onClick={() => changePreview(!showPreview)}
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
                <ol className="grid grid-cols-3 gap-1 rounded-[20px] bg-grayscale-100 p-1.5 sm:gap-2">
                    {steps.map(({ title, icon }, index) => (
                        <li key={title} className="min-w-0">
                            <button
                                type="button"
                                aria-current={index === step ? 'step' : undefined}
                                onClick={() => changeStep(index)}
                                className={`flex h-full min-h-11 w-full flex-col items-center justify-center gap-1.5 rounded-[20px] px-2 py-2.5 text-center text-xs font-medium leading-snug transition-colors sm:flex-row sm:gap-2 sm:text-sm ${index === step ? 'bg-grayscale-900 text-white' : 'text-grayscale-700 hover:bg-grayscale-200'}`}
                            >
                                <IonIcon
                                    icon={icon}
                                    aria-hidden="true"
                                    className="size-4 shrink-0"
                                />
                                {title}
                            </button>
                        </li>
                    ))}
                </ol>
            </nav>
            <div className="grid items-start gap-5 min-[1024px]:grid-cols-[minmax(0,1fr)_minmax(0,.83fr)]">
                <div
                    ref={previewPanel}
                    id={previewId}
                    className={`min-w-0 min-[1024px]:sticky min-[1024px]:top-6 min-[1024px]:order-last min-[1024px]:block ${showPreview ? 'block' : 'hidden'}`}
                >
                    <ReferralLearnerPreview
                        programName={draft.name}
                        partner={
                            partnerId
                                ? { id: partnerId, label: displayName(draft.partner) }
                                : undefined
                        }
                        referrers={draft.referrers.flatMap(referrer => {
                            const id = referrer.profileId.trim();
                            return id ? [{ id, label: displayName(referrer) }] : [];
                        })}
                        personalFields={draft.personalFields.map(field => ({
                            label:
                                personalFields.find(option => option.key === field.key)?.label ??
                                field.key,
                            required: field.required,
                        }))}
                        verifiableDataFields={draft.verifiableDataFields.map(field => ({
                            label:
                                profileFields.find(option => option.key === field.key)?.label ??
                                field.key,
                            required: field.required,
                        }))}
                        outcomeCategory={draft.outcomeCategory}
                        outcomeRequired={draft.outcomeRequired}
                        outcomeIssuer={displayName(draft.outcomeIssuer)}
                        readableDelivery={draft.readable}
                        invitationLabel={tenant.branding.contractRequestLabel}
                        headingRef={previewHeading}
                    />
                </div>
                <section className="min-w-0 rounded-[20px] border border-solid border-grayscale-200 bg-white p-4 sm:p-6">
                    <div className="mb-6 flex flex-col gap-2">
                        <h2
                            ref={heading}
                            tabIndex={-1}
                            className="text-xl font-semibold text-grayscale-900 focus:outline-none"
                        >
                            {stage.title}
                        </h2>
                        <p className="leading-relaxed text-grayscale-600">{stage.hint}</p>
                    </div>
                    {step === 0 && (
                        <ReferralParticipants
                            draft={draft}
                            onChange={setDraft}
                            recipientsLocked={Boolean(locks?.recipientsFrozen)}
                            isOrganizationOwner={setup.isOrganizationOwner}
                            createReferrer={setup.createReferrer}
                            creatingReferrer={setup.creatingReferrer}
                        />
                    )}
                    {step === 1 && (
                        <ReferralSharing
                            draft={draft}
                            onChange={setDraft}
                            profileFields={profileFields}
                            outcomeIssuerLocked={Boolean(locks?.outcomeIssuerFrozen)}
                            existingContract={Boolean(locks?.uri)}
                        />
                    )}
                    {step === 2 && (
                        <ReferralLaunch
                            draft={draft}
                            onChange={setDraft}
                            stage={tenant.stage}
                            program={program}
                            setup={setup}
                            download={download}
                            test={test}
                            onStartTest={rememberTestDraft}
                            onReviewProduction={
                                draftKey && test.evidence ? openProductionReview : undefined
                            }
                            productionReview={matchesLinkedDraft}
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
                    <div className="mt-8 flex items-center justify-between gap-3 border-t border-solid border-grayscale-200 pt-5">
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
            </div>
        </article>
    );
};
