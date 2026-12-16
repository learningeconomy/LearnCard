import { useEffect, useEffectEvent, useId, useState, type FormEvent, type ReactNode } from 'react';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';
import { AppIcon } from 'learn-card-base/ui/icon';
import { checkmarkCircleOutline } from 'learn-card-base/icons/ionicons';
import { Link, useSearchParams } from 'react-router';
import { currentUserStore, switchedProfileStore, useWallet } from 'learn-card-base';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import {
    RECOGNITION_AUTOMATIC_WEEKLY_LIMIT,
    RecognitionScheduleApprovalPolicyValidator,
    type RecognitionScheduleApprovalPolicy,
    type RecognitionScheduleApprovalSettings as ApprovalSettings,
} from '@learncard/types';

import { useLocale } from '../../i18n';
import * as m from '../../paraglide/messages.js';

export const recognitionApprovalSettingsPath = '/recognition/approval-settings';

const approvalSettingsPath = (source?: ApprovalSettings['source']) =>
    source === 'session'
        ? `${recognitionApprovalSettingsPath}?source=session`
        : recognitionApprovalSettingsPath;

const approvalSettingsTitle = (source?: ApprovalSettings['source']) =>
    source === 'session'
        ? m['recognition.approvalSettings.sessionTitle']()
        : m['recognition.approvalSettings.title']();

const manualApproval: RecognitionScheduleApprovalPolicy = { mode: 'manual' };
const panelClass = 'rounded-[24px] border border-grayscale-200 bg-white p-5 sm:p-6';
const checkboxClass =
    'mt-0.5 h-4 w-4 shrink-0 accent-emerald-700 focus-visible:outline-emerald-500 focus-visible:outline-offset-2';
const buttonClass =
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-[20px] bg-grayscale-900 px-4 py-3 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2';
const settingsLinkClass =
    'rounded-[20px] px-2 py-1 text-sm font-medium text-grayscale-700 underline underline-offset-4 hover:text-grayscale-900 focus-visible:outline-2 focus-visible:outline-emerald-500';
const secondaryButtonClass =
    'inline-flex min-h-10 items-center justify-center gap-2 rounded-[20px] border border-grayscale-300 bg-white px-3 py-1.5 text-sm font-medium text-grayscale-700 hover:bg-grayscale-10 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-emerald-500';

const updateSelection = (selected: string[], value: string, checked: boolean) =>
    checked ? [...selected, value] : selected.filter(item => item !== value);

const sameSelection = (first: string[], second: string[]) =>
    first.length === second.length && first.every(item => second.includes(item));

const updateReview = (
    previous: ReadonlyMap<string, string>,
    value: string,
    digest: string | null
) => {
    const next = new Map(previous);
    if (digest === null) next.delete(value);
    else next.set(value, digest);
    return next;
};

type ApprovalOption = {
    value: string;
    label: string;
    description?: string;
    criteria?: string;
    review?: {
        digest: string | null;
        instructions: string;
        actionLabel: string;
    };
};

const ApprovalChoices = ({
    title,
    options,
    selected,
    onChange,
    reviewed,
    onReview,
    selectionLimit,
    children,
}: {
    title: string;
    options: ApprovalOption[];
    selected: string[];
    onChange: (selected: string[]) => void;
    reviewed: ReadonlyMap<string, string>;
    onReview: (value: string, digest: string | null) => void;
    selectionLimit: number;
    children?: ReactNode;
}) => (
    <fieldset className="min-w-0 rounded-2xl border border-grayscale-200 p-3">
        <legend className="px-1 text-sm font-semibold text-grayscale-900">{title}</legend>
        <div className="max-h-52 space-y-1 overflow-y-auto">
            {options.map(({ value, label, description, criteria, review }) => {
                const checked = selected.includes(value);
                const digest = review?.digest;
                const confirmed = digest != null && reviewed.get(value) === digest;
                return (
                    <div key={value} className="rounded-xl hover:bg-grayscale-10">
                        <label className="flex min-h-10 items-start gap-2.5 px-2 py-2 text-sm text-grayscale-900">
                            <input
                                className={checkboxClass}
                                type="checkbox"
                                checked={checked}
                                disabled={!checked && selected.length >= selectionLimit}
                                onChange={event =>
                                    onChange(updateSelection(selected, value, event.target.checked))
                                }
                            />
                            <bdi className="[overflow-wrap:anywhere]">{label}</bdi>
                        </label>
                        {checked && (
                            <div className="space-y-2 px-2 pb-2 text-xs text-grayscale-700 [overflow-wrap:anywhere]">
                                {description && <p dir="auto">{description}</p>}
                                {criteria && (
                                    <div>
                                        <p className="font-medium">
                                            {m['recognition.approvalSettings.criteria']()}
                                        </p>
                                        <p dir="auto">{criteria}</p>
                                    </div>
                                )}
                                {review && (
                                    <>
                                        <p aria-live="polite">
                                            {confirmed
                                                ? m['recognition.approvalSettings.confirmed']()
                                                : review.instructions}
                                        </p>
                                        {digest && (
                                            <button
                                                type="button"
                                                className={secondaryButtonClass}
                                                aria-pressed={confirmed}
                                                onClick={() =>
                                                    onReview(value, confirmed ? null : digest)
                                                }
                                            >
                                                {review.actionLabel}
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
        {selected.length >= selectionLimit &&
            (selectionLimit > 1 || options.length > selected.length) && (
                <p className="mt-2 text-xs text-grayscale-700">
                    {selectionLimit === 1
                        ? m['recognition.approvalSettings.sessionSelectionLimit']()
                        : m['recognition.approvalSettings.selectionLimit']()}
                </p>
            )}
        {children}
    </fieldset>
);

const ApprovalSettingsForm = ({
    batchId,
    settings,
    onReload,
}: {
    batchId?: string;
    settings: ApprovalSettings;
    onReload: () => void;
}) => {
    const { source } = settings;
    const session = source === 'session';
    const selectionLimit = session ? 1 : RECOGNITION_AUTOMATIC_WEEKLY_LIMIT;
    const { initWallet } = useWallet();
    useLocale();
    const id = useId();
    const initialPolicy = settings.policy ?? manualApproval;
    const initialAutomatic = initialPolicy.mode === 'automatic' ? initialPolicy : undefined;
    const [saved, setSaved] = useState({ policy: initialPolicy, revision: settings.revision });
    const { policy: savedPolicy, revision } = saved;
    const [requireApproval, setRequireApproval] = useState(!initialAutomatic);
    const [templates, setTemplates] = useState(initialAutomatic?.templateUris ?? []);
    const [recipients, setRecipients] = useState(initialAutomatic?.recipientProfileIds ?? []);
    const [weeklyLimit, setWeeklyLimit] = useState(initialAutomatic?.weeklyLimit.toString() ?? '');
    const [templateCatalog, setTemplateCatalog] = useState(settings.eligibleTemplates);
    const [recipientCatalog, setRecipientCatalog] = useState(settings.eligibleRecipients);
    const [nextTemplateCursor, setNextTemplateCursor] = useState(settings.nextTemplateCursor);
    const [reviewedTemplates, setReviewedTemplates] = useState(new Map<string, string>());
    const [reviewedRecipients, setReviewedRecipients] = useState(new Map<string, string>());
    const [loadingMore, setLoadingMore] = useState(false);
    const [catalogError, setCatalogError] = useState(false);
    const [saving, setSaving] = useState(false);
    const [feedback, setFeedback] = useState<'saved' | 'reload'>();
    const needsReload = feedback === 'reload';

    const savedTemplates = savedPolicy.mode === 'automatic' ? savedPolicy.templateUris : [];
    const savedRecipients = savedPolicy.mode === 'automatic' ? savedPolicy.recipientProfileIds : [];
    const eligibleTemplates = new Map(templateCatalog.map(item => [item.uri, item]));
    const eligibleRecipients = new Map(recipientCatalog.map(item => [item.profileId, item]));
    const unavailableTemplates = templates.filter(uri => !eligibleTemplates.has(uri));
    const unavailableRecipients = recipients.filter(
        profileId => !eligibleRecipients.has(profileId)
    );
    const templateOptions: ApprovalOption[] = [
        ...templateCatalog.map(
            ({ uri, name, description, criteria, reviewDigest, needsReview }) => {
                const label = name?.trim() || m['recognition.approvalSettings.untitled']();
                const previouslySelected = savedTemplates.includes(uri);
                return {
                    value: uri,
                    label,
                    description,
                    criteria,
                    ...((needsReview || !previouslySelected) && {
                        review: {
                            digest: reviewDigest,
                            instructions: previouslySelected
                                ? m['recognition.approvalSettings.changedTemplateReview']()
                                : m['recognition.approvalSettings.newTemplateReview'](),
                            actionLabel: m['recognition.approvalSettings.reviewBadge']({
                                badge: label,
                            }),
                        },
                    }),
                };
            }
        ),
        ...unavailableTemplates.map(value => ({
            value,
            label: m['recognition.approvalSettings.removeTemplate'](),
        })),
    ];
    const recipientOptions: ApprovalOption[] = [
        ...recipientCatalog.map(({ profileId, displayName, reviewDigest, needsReview }) => {
            const previouslySelected = savedRecipients.includes(profileId);
            return {
                value: profileId,
                label: displayName?.trim()
                    ? m['recognition.approvalSettings.recipientName']({
                          name: displayName,
                          profileId,
                      })
                    : `@${profileId}`,
                ...((needsReview || !previouslySelected) && {
                    review: {
                        digest: reviewDigest,
                        instructions: !reviewDigest
                            ? m['recognition.approvalSettings.recipientNeedsBatch']()
                            : previouslySelected
                              ? m['recognition.approvalSettings.changedRecipientReview']()
                              : m['recognition.approvalSettings.newRecipientReview'](),
                        actionLabel: m['recognition.approvalSettings.reviewRecipient']({
                            profileId,
                        }),
                    },
                }),
            };
        }),
        ...unavailableRecipients.map(value => ({
            value,
            label: m['recognition.approvalSettings.removeRecipient']({ profileId: value }),
        })),
    ];
    const templateReviews = templates.flatMap(uri => {
        const reviewDigest = reviewedTemplates.get(uri);
        return reviewDigest && reviewDigest === eligibleTemplates.get(uri)?.reviewDigest
            ? [{ uri, reviewDigest }]
            : [];
    });
    const recipientReviews = recipients.flatMap(profileId => {
        const reviewDigest = reviewedRecipients.get(profileId);
        return reviewDigest && reviewDigest === eligibleRecipients.get(profileId)?.reviewDigest
            ? [{ profileId, reviewDigest }]
            : [];
    });
    const allNewChoicesReviewed =
        templates.every(
            uri => savedTemplates.includes(uri) || templateReviews.some(item => item.uri === uri)
        ) &&
        recipients.every(
            profileId =>
                savedRecipients.includes(profileId) ||
                recipientReviews.some(item => item.profileId === profileId)
        );
    const candidate = RecognitionScheduleApprovalPolicyValidator.safeParse(
        requireApproval
            ? manualApproval
            : {
                  mode: 'automatic',
                  templateUris: templates,
                  recipientProfileIds: recipients,
                  weeklyLimit: Number(weeklyLimit),
              }
    );
    const changed =
        savedPolicy.mode !== (requireApproval ? 'manual' : 'automatic') ||
        (savedPolicy.mode === 'automatic' &&
            (!sameSelection(templates, savedPolicy.templateUris) ||
                !sameSelection(recipients, savedPolicy.recipientProfileIds) ||
                Number(weeklyLimit) !== savedPolicy.weeklyLimit ||
                templateReviews.length > 0 ||
                recipientReviews.length > 0));
    const canSave =
        !needsReload &&
        !loadingMore &&
        changed &&
        candidate.success &&
        (requireApproval ||
            (unavailableTemplates.length === 0 &&
                unavailableRecipients.length === 0 &&
                allNewChoicesReviewed));

    const loadMore = async () => {
        if (!nextTemplateCursor || loadingMore || saving) return;
        setLoadingMore(true);
        setCatalogError(false);
        try {
            const wallet = await initWallet();
            const result = await wallet.invoke.getRecognitionScheduleApprovalSettings({
                ...(batchId ? { batchId } : {}),
                ...(source && { source }),
                templateCursor: nextTemplateCursor,
            });
            if (!result.canManage || result.revision !== revision) {
                setFeedback('reload');
                return;
            }
            setTemplateCatalog(current => {
                const earlierUris = new Set(current.map(item => item.uri));
                return [
                    ...current,
                    ...result.eligibleTemplates.filter(item => !earlierUris.has(item.uri)),
                ];
            });
            setNextTemplateCursor(result.nextTemplateCursor);
        } catch {
            setCatalogError(true);
        } finally {
            setLoadingMore(false);
        }
    };

    const save = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!canSave || !candidate.success || saving) return;
        setSaving(true);
        setFeedback(undefined);
        try {
            const wallet = await initWallet();
            const result = await wallet.invoke.setRecognitionScheduleApprovalPolicy({
                ...(batchId ? { batchId } : {}),
                ...(source && { source }),
                policy: candidate.data,
                expectedRevision: revision,
                ...(candidate.data.mode === 'automatic' &&
                    templateReviews.length > 0 && { templateReviews }),
                ...(candidate.data.mode === 'automatic' &&
                    recipientReviews.length > 0 && { recipientReviews }),
            });
            setSaved(result);
            const automatic = result.policy.mode === 'automatic' ? result.policy : undefined;
            setRequireApproval(!automatic);
            setTemplates(automatic?.templateUris ?? []);
            setRecipients(automatic?.recipientProfileIds ?? []);
            setWeeklyLimit(automatic?.weeklyLimit.toString() ?? '');
            if (automatic) {
                setTemplateCatalog(current =>
                    current.map(item =>
                        templateReviews.some(
                            review =>
                                review.uri === item.uri && review.reviewDigest === item.reviewDigest
                        )
                            ? { ...item, needsReview: false }
                            : item
                    )
                );
                setRecipientCatalog(current =>
                    current.map(item =>
                        recipientReviews.some(
                            review =>
                                review.profileId === item.profileId &&
                                review.reviewDigest === item.reviewDigest
                        )
                            ? { ...item, needsReview: false }
                            : item
                    )
                );
            }
            setReviewedTemplates(new Map());
            setReviewedRecipients(new Map());
            setFeedback('saved');
        } catch {
            setFeedback('reload');
        } finally {
            setSaving(false);
        }
    };

    return (
        <section className={panelClass} aria-labelledby={`${id}-heading`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                    <h2 id={`${id}-heading`} className="text-lg font-semibold text-grayscale-900">
                        {approvalSettingsTitle(source)}
                    </h2>
                    <p className="mt-1 text-sm text-grayscale-700">
                        {session
                            ? m['recognition.approvalSettings.appliesToSession']()
                            : m['recognition.approvalSettings.appliesToNew']()}
                    </p>
                </div>
                {batchId && (
                    <Link to={approvalSettingsPath(source)} className={settingsLinkClass}>
                        {m['recognition.approvalSettings.open']()}
                    </Link>
                )}
            </div>

            <form
                className="mt-4 space-y-4"
                onSubmit={save}
                hidden={needsReload}
                onChange={() =>
                    setFeedback(current => (current === 'reload' ? current : undefined))
                }
            >
                <fieldset className="min-w-0 space-y-4" disabled={saving || needsReload}>
                    <label className="flex min-h-11 items-center gap-3 rounded-2xl border border-grayscale-200 bg-grayscale-10 px-3 py-2.5 text-sm font-medium text-grayscale-900">
                        <input
                            className={checkboxClass}
                            type="checkbox"
                            checked={requireApproval}
                            onChange={event => setRequireApproval(event.target.checked)}
                        />
                        {m['recognition.approvalSettings.requireHuman']()}
                    </label>
                    {!requireApproval && (
                        <>
                            <p className="text-sm leading-relaxed text-grayscale-700">
                                {m['recognition.approvalSettings.automaticExplanation']()}
                            </p>
                            <div className="grid gap-3 sm:grid-cols-2">
                                {templateOptions.length > 0 || nextTemplateCursor ? (
                                    <ApprovalChoices
                                        title={m['recognition.approvalSettings.templates']()}
                                        options={templateOptions}
                                        selectionLimit={selectionLimit}
                                        selected={templates}
                                        onChange={setTemplates}
                                        reviewed={reviewedTemplates}
                                        onReview={(value, digest) =>
                                            setReviewedTemplates(current =>
                                                updateReview(current, value, digest)
                                            )
                                        }
                                    >
                                        {nextTemplateCursor && (
                                            <button
                                                type="button"
                                                className={`${secondaryButtonClass} mt-2`}
                                                disabled={loadingMore}
                                                aria-busy={loadingMore}
                                                onClick={() => void loadMore()}
                                            >
                                                {loadingMore && (
                                                    <AppSpinner
                                                        name="crescent"
                                                        className="h-4 w-4"
                                                        aria-hidden="true"
                                                    />
                                                )}
                                                {loadingMore
                                                    ? m[
                                                          'recognition.approvalSettings.loadingMore'
                                                      ]()
                                                    : m['recognition.approvalSettings.loadMore']()}
                                            </button>
                                        )}
                                        {catalogError && (
                                            <p role="alert" className="mt-2 text-xs text-red-700">
                                                {m['recognition.approvalSettings.catalogError']()}
                                            </p>
                                        )}
                                    </ApprovalChoices>
                                ) : (
                                    <p className="rounded-2xl border border-grayscale-200 p-3 text-sm text-grayscale-700">
                                        {m['recognition.approvalSettings.publishTemplate']()}
                                    </p>
                                )}
                                {recipientOptions.length > 0 ? (
                                    <ApprovalChoices
                                        title={m['recognition.approvalSettings.recipients']()}
                                        options={recipientOptions}
                                        selectionLimit={selectionLimit}
                                        selected={recipients}
                                        onChange={setRecipients}
                                        reviewed={reviewedRecipients}
                                        onReview={(value, digest) =>
                                            setReviewedRecipients(current =>
                                                updateReview(current, value, digest)
                                            )
                                        }
                                    />
                                ) : (
                                    <p className="rounded-2xl border border-grayscale-200 p-3 text-sm text-grayscale-700">
                                        {session
                                            ? m['recognition.approvalSettings.openSessionReview']()
                                            : m['recognition.approvalSettings.openFridayReview']()}
                                    </p>
                                )}
                            </div>
                            {recipientOptions.length > 0 && (
                                <p className="text-xs text-grayscale-700">
                                    {session
                                        ? m['recognition.approvalSettings.chooseSessionRecipient']()
                                        : m['recognition.approvalSettings.chooseNewRecipients']()}
                                </p>
                            )}
                            <div className="max-w-xs">
                                <label
                                    htmlFor={`${id}-limit`}
                                    className="mb-1.5 block text-xs font-medium text-grayscale-700"
                                >
                                    {m['recognition.approvalSettings.weeklyLimit']()}
                                </label>
                                <input
                                    id={`${id}-limit`}
                                    aria-describedby={`${id}-limit-hint`}
                                    className="w-full rounded-xl border border-grayscale-300 bg-white px-4 py-2.5 text-sm text-grayscale-900 placeholder:text-grayscale-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    max={RECOGNITION_AUTOMATIC_WEEKLY_LIMIT}
                                    step={1}
                                    value={weeklyLimit}
                                    onChange={event => setWeeklyLimit(event.target.value)}
                                />
                                <p
                                    id={`${id}-limit-hint`}
                                    className="mt-1 text-xs text-grayscale-700"
                                >
                                    {m['recognition.approvalSettings.weeklyLimitHint']({
                                        limit: RECOGNITION_AUTOMATIC_WEEKLY_LIMIT,
                                    })}
                                </p>
                            </div>
                        </>
                    )}
                </fieldset>
                <button
                    type="submit"
                    className={buttonClass}
                    disabled={saving || !canSave}
                    aria-busy={saving}
                >
                    {saving && (
                        <AppSpinner name="crescent" className="h-4 w-4" aria-hidden="true" />
                    )}
                    {saving
                        ? m['recognition.approvalSettings.saving']()
                        : m['recognition.approvalSettings.save']()}
                </button>
                {feedback === 'saved' && (
                    <p
                        role="status"
                        className="flex items-start gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-900"
                    >
                        <AppIcon
                            icon={checkmarkCircleOutline}
                            className="mt-0.5 shrink-0"
                            aria-hidden="true"
                        />
                        {m['recognition.approvalSettings.saved']()}
                    </p>
                )}
            </form>
            {needsReload && (
                <div className="mt-4 space-y-2 rounded-2xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">
                    <p role="alert">{m['recognition.approvalSettings.reloadOutcome']()}</p>
                    <button type="button" className={buttonClass} onClick={onReload}>
                        {m['recognition.approvalSettings.reload']()}
                    </button>
                </div>
            )}
        </section>
    );
};

export const RecognitionScheduleApprovalSettings = ({
    batchId,
    linkOnly = false,
    source,
}: {
    batchId?: string;
    linkOnly?: boolean;
    source?: ApprovalSettings['source'];
}) => {
    const { initWallet } = useWallet();
    useLocale();
    const [settings, setSettings] = useState<ApprovalSettings>();
    const [managedSettingsPath, setManagedSettingsPath] = useState<string>();
    const [loadFailed, setLoadFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    const load = useEffectEvent(async (signal: AbortSignal) => {
        try {
            const wallet = await initWallet();
            if (signal.aborted) return;
            const result = await wallet.invoke.getRecognitionScheduleApprovalSettings(
                { ...(batchId ? { batchId } : {}), ...(source && { source }) },
                signal
            );
            if (!signal.aborted) {
                setSettings(result);
                if (result.canManage) setManagedSettingsPath(approvalSettingsPath(result.source));
            }
        } catch {
            if (!signal.aborted) setLoadFailed(true);
        }
    });

    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [batchId, source, attempt]);

    const reload = () => {
        setSettings(undefined);
        setLoadFailed(false);
        setAttempt(current => current + 1);
    };

    if (linkOnly) {
        return settings?.canManage ? (
            <Link to={approvalSettingsPath(settings.source)} className={settingsLinkClass}>
                {approvalSettingsTitle(settings.source)}
            </Link>
        ) : null;
    }

    if (loadFailed) {
        return (
            <div className={`${panelClass} space-y-3`}>
                <p role="alert" className="text-sm text-red-700">
                    {m['recognition.approvalSettings.loadError']()}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className={buttonClass} onClick={reload}>
                        {m['recognition.approvalSettings.retry']()}
                    </button>
                    {batchId &&
                        (managedSettingsPath ? (
                            <Link to={managedSettingsPath} className={settingsLinkClass}>
                                {m['recognition.approvalSettings.open']()}
                            </Link>
                        ) : (
                            <RecognitionApprovalSettingsLinks />
                        ))}
                </div>
            </div>
        );
    }

    if (settings?.canManage) {
        return <ApprovalSettingsForm batchId={batchId} settings={settings} onReload={reload} />;
    }
    if (settings) {
        if (batchId && managedSettingsPath) {
            return (
                <div
                    className={`${panelClass} flex flex-wrap items-center gap-2 text-sm text-grayscale-700`}
                >
                    <p>{m['recognition.approvalSettings.unavailableFromReview']()}</p>
                    <Link to={managedSettingsPath} className={settingsLinkClass}>
                        {m['recognition.approvalSettings.open']()}
                    </Link>
                </div>
            );
        }
        if (batchId) return null;
        return (
            <p className={`${panelClass} text-sm text-grayscale-700`}>
                {m['recognition.approvalSettings.unavailableAccount']()}
            </p>
        );
    }

    if (batchId && attempt === 0) return null;

    return (
        <p
            className={`${panelClass} flex items-center gap-2 text-sm text-grayscale-700`}
            role="status"
        >
            <AppSpinner name="crescent" className="h-4 w-4" aria-hidden="true" />
            {m['recognition.approvalSettings.loading']()}
        </p>
    );
};

export const RecognitionApprovalSettingsLinks = () => (
    <>
        <RecognitionScheduleApprovalSettings linkOnly />
        <RecognitionScheduleApprovalSettings linkOnly source="session" />
    </>
);

export const RecognitionScheduleApprovalSettingsPage = () => {
    useLocale();
    const [params] = useSearchParams();
    const source = params.get('source') === 'session' ? 'session' : undefined;
    const accountId = currentUserStore.useTracked.currentUser()?.uid;
    const switchedDid = switchedProfileStore.use.switchedDid();
    const networkUrl = networkStore.use.networkUrl();

    return (
        <AppPage>
            <AppContent className="[--background:var(--color-grayscale-10)]">
                <main className="min-h-full bg-grayscale-10 px-4 py-5 font-poppins text-grayscale-900 sm:px-8 sm:py-10">
                    <div className="mx-auto w-full max-w-3xl space-y-5">
                        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                            {m['recognition.approvalSettings.pageTitle']()}
                        </h1>
                        <RecognitionScheduleApprovalSettings
                            key={JSON.stringify([accountId, switchedDid, networkUrl, source])}
                            source={source}
                        />
                    </div>
                </main>
            </AppContent>
        </AppPage>
    );
};
