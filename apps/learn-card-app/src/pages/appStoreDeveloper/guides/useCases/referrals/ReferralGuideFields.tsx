import { useEffect, useId, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { IonIcon, IonSpinner } from '@ionic/react';
import {
    addOutline,
    chevronDownOutline,
    lockClosedOutline,
    optionsOutline,
    peopleOutline,
    ribbonOutline,
    trashOutline,
} from 'ionicons/icons';
import { ConsentRequestWalletCategoryValidator, OrgProfileIdValidator } from '@learncard/types';
import { useGetProfile, useGetSearchProfiles } from 'learn-card-base';

import * as m from '../../../../../paraglide/messages.js';
import type { ReferralProgramDraft } from './referralProgramDraft';

type Organization = ReferralProgramDraft['partner'];
type Request = ReferralProgramDraft['personalFields'][number];

export const REFERRAL_INPUT =
    'w-full min-h-11 rounded-xl border border-solid border-grayscale-300 bg-white px-3 py-2.5 text-sm text-grayscale-900 placeholder:text-grayscale-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500';

export const REFERRAL_PRIMARY =
    'rounded-[20px] bg-grayscale-900 px-4 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40';

export const REFERRAL_SECONDARY =
    'rounded-[20px] border border-solid border-grayscale-300 px-4 py-2.5 text-sm font-medium text-grayscale-700 transition-colors hover:bg-grayscale-10 disabled:cursor-not-allowed disabled:opacity-40';

const categoryLabels = {
    Achievement: m['consentFlow.credentialType.achievement'],
    Skill: m['consentFlow.credentialType.skill'],
    ID: m['wallet.categoriesSingular.ids'],
    'Learning History': m['consentFlow.credentialType.learningHistory'],
    'Work History': m['consentFlow.credentialType.workHistory'],
    'Social Badges': m['consentFlow.credentialType.socialBadgePlural'],
    Membership: m['consentFlow.credentialType.membership'],
    Accomplishment: m['boost.accomplishment'],
    Experiences: m['wallet.categories.experiences'],
    Accommodation:
        m['developerPortal.credentialBuilder.achievement.walletCategories.accommodation'],
    Family: m['wallet.categoriesSingular.families'],
} satisfies Record<(typeof ConsentRequestWalletCategoryValidator.options)[number], () => string>;

export const localizeReferralCategoryTitle = (category: string): string => {
    const canonical = ConsentRequestWalletCategoryValidator.safeParse(category);
    return canonical.success ? categoryLabels[canonical.data]() : category;
};

const Field = ({
    label,
    htmlFor,
    children,
}: {
    label: string;
    htmlFor: string;
    children: ReactNode;
}) => (
    <div className="flex flex-col gap-2">
        <label htmlFor={htmlFor} className="block text-xs font-medium text-grayscale-800">
            {label}
        </label>
        {children}
    </div>
);

const OrganizationField = ({
    label,
    profile,
    onChange,
    placeholder,
    disabled,
}: {
    label: string;
    profile: Organization;
    onChange: (profile: Organization) => void;
    placeholder?: string;
    disabled?: boolean;
}) => {
    const id = useId();
    const [focused, setFocused] = useState(false);
    const [search, setSearch] = useState('');
    const pendingSearch =
        !disabled && focused && !profile.displayName ? profile.profileId.trim() : '';

    useEffect(() => {
        const timer = setTimeout(() => setSearch(pendingSearch), 250);
        return () => clearTimeout(timer);
    }, [pendingSearch]);

    const showResults = search.length >= 2 && search === pendingSearch;
    const { data, isFetching } = useGetSearchProfiles(search, { enabled: showResults });
    const results = showResults ? data?.slice(0, 4) : undefined;

    return (
        <div
            onFocus={() => setFocused(true)}
            onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
            }}
        >
            <Field label={label} htmlFor={id}>
                <input
                    id={id}
                    type="text"
                    value={profile.profileId}
                    disabled={disabled}
                    maxLength={40}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={placeholder ?? m['developerPortal.guides.referrals.form.search']()}
                    onChange={event => onChange({ profileId: event.target.value, displayName: '' })}
                    className={`${REFERRAL_INPUT} disabled:bg-grayscale-100`}
                />
                {profile.displayName && (
                    <p className="text-xs text-grayscale-600">{profile.displayName}</p>
                )}
                {showResults && isFetching && (
                    <p role="status" className="text-xs text-grayscale-600">
                        {m['developerPortal.guides.referrals.form.searching']()}
                    </p>
                )}
                {!!results?.length && (
                    <ul className="divide-y divide-grayscale-100 overflow-hidden rounded-xl border border-grayscale-200 bg-white">
                        {results.map(result => (
                            <li key={result.profileId}>
                                <button
                                    type="button"
                                    onClick={() => {
                                        onChange({
                                            profileId: result.profileId,
                                            displayName: result.displayName || result.profileId,
                                        });
                                        setFocused(false);
                                    }}
                                    className="block w-full px-3 py-2 text-start hover:bg-grayscale-10"
                                >
                                    <span className="block text-sm font-medium">
                                        {result.displayName || result.profileId}
                                    </span>
                                    <span className="block text-xs text-grayscale-600">
                                        {result.profileId}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </Field>
        </div>
    );
};

const LockNote = ({ children }: { children: ReactNode }) => (
    <p className="flex items-start gap-2 rounded-xl bg-grayscale-100 p-3 text-xs leading-relaxed text-grayscale-700">
        <IonIcon icon={lockClosedOutline} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{children}</span>
    </p>
);

type FormProps = {
    draft: ReferralProgramDraft;
    onChange: (next: ReferralProgramDraft) => void;
};

const emptyOrganization: Organization = { profileId: '', displayName: '' };

type CreateReferrer = (profileId: string, displayName: string) => Promise<Organization | undefined>;

const CreateReferrerForm = ({
    createReferrer,
    creating,
    onCreated,
}: {
    createReferrer: CreateReferrer;
    creating: boolean;
    onCreated: (organization: Organization) => void;
}) => {
    const id = useId();
    const [profileId, setProfileId] = useState('');
    const [name, setName] = useState('');
    const [failed, setFailed] = useState(false);
    const canCreate =
        Boolean(name.trim()) && OrgProfileIdValidator.safeParse(profileId.trim()).success;

    return (
        <details className="group rounded-2xl border border-solid border-grayscale-200">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2.5 px-3 py-2.5 text-sm font-medium text-grayscale-900 [&::-webkit-details-marker]:hidden">
                <IonIcon icon={addOutline} className="size-4 shrink-0" aria-hidden="true" />
                {m['developerPortal.guides.referrals.participants.createReferrer']()}
                <IonIcon
                    icon={chevronDownOutline}
                    className="ms-auto size-4 shrink-0 group-open:rotate-180"
                    aria-hidden="true"
                />
            </summary>
            <form
                className="flex min-w-0 flex-col gap-4 border-t border-solid border-grayscale-200 p-3"
                onSubmit={async event => {
                    event.preventDefault();
                    if (creating || !canCreate) return;
                    setFailed(false);
                    const created = await createReferrer(profileId.trim(), name.trim()).catch(
                        () => undefined
                    );
                    if (!created) {
                        setFailed(true);
                        return;
                    }
                    onCreated(created);
                    setName('');
                    setProfileId('');
                }}
            >
                <p className="text-sm leading-relaxed text-grayscale-700">
                    {m['developerPortal.guides.referrals.participants.createReferrerHint']()}
                </p>
                <Field
                    label={m['developerPortal.components.accountSelector.organizationName']()}
                    htmlFor={`${id}-name`}
                >
                    <input
                        id={`${id}-name`}
                        type="text"
                        value={name}
                        maxLength={100}
                        required
                        disabled={creating}
                        onChange={event => setName(event.target.value)}
                        className={REFERRAL_INPUT}
                    />
                </Field>
                <Field
                    label={m['developerPortal.components.accountSelector.profileId']()}
                    htmlFor={`${id}-profile`}
                >
                    <input
                        id={`${id}-profile`}
                        type="text"
                        dir="ltr"
                        value={profileId}
                        maxLength={40}
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        required
                        disabled={creating}
                        onChange={event => setProfileId(event.target.value)}
                        className={REFERRAL_INPUT}
                    />
                </Field>
                {failed && (
                    <p role="alert" className="text-sm text-red-700">
                        {m['developerPortal.guides.referrals.participants.createReferrerFailed']()}
                    </p>
                )}
                <button
                    type="submit"
                    className={`inline-flex items-center gap-2 self-start ${REFERRAL_PRIMARY}`}
                    disabled={creating || !canCreate}
                >
                    {creating && (
                        <IonSpinner
                            name="crescent"
                            className="size-4 shrink-0"
                            aria-hidden="true"
                        />
                    )}
                    {creating
                        ? m['developerPortal.guides.referrals.participants.creatingReferrer']()
                        : m['developerPortal.guides.referrals.participants.createAndAddReferrer']()}
                </button>
            </form>
        </details>
    );
};

export const ReferralParticipants = ({
    draft,
    onChange,
    recipientsLocked,
    isOrganizationOwner,
    createReferrer,
    creatingReferrer = false,
}: {
    draft: ReferralProgramDraft;
    onChange: Dispatch<SetStateAction<ReferralProgramDraft>>;
    recipientsLocked: boolean;
    isOrganizationOwner?: boolean;
    createReferrer?: CreateReferrer;
    creatingReferrer?: boolean;
}) => {
    const nameId = useId();
    const { data: ownProfile } = useGetProfile();
    const referrers = draft.referrers.length ? draft.referrers : [emptyOrganization];

    return (
        <div className="flex flex-col gap-7">
            <Field
                label={m['developerPortal.guides.referrals.form.programName']()}
                htmlFor={nameId}
            >
                <input
                    id={nameId}
                    type="text"
                    value={draft.name}
                    maxLength={100}
                    onChange={event => onChange({ ...draft, name: event.target.value })}
                    className={REFERRAL_INPUT}
                />
            </Field>
            <div className="flex flex-col gap-2.5">
                <OrganizationField
                    label={m['developerPortal.guides.referrals.form.partner']()}
                    profile={draft.partner}
                    onChange={partner => onChange({ ...draft, partner })}
                />
                <p className="text-xs text-grayscale-600">
                    {m['developerPortal.guides.referrals.form.partnerHint']()}
                </p>
                {isOrganizationOwner === false && (
                    <p className="rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                        {m['developerPortal.guides.referrals.participants.ownerRequired']()}
                    </p>
                )}
                {isOrganizationOwner &&
                    ownProfile &&
                    ownProfile.profileId !== draft.partner.profileId && (
                        <button
                            type="button"
                            className="mt-1 self-start text-xs font-medium text-grayscale-900 underline underline-offset-4"
                            onClick={() =>
                                onChange({
                                    ...draft,
                                    partner: {
                                        profileId: ownProfile.profileId,
                                        displayName: ownProfile.displayName || ownProfile.profileId,
                                    },
                                })
                            }
                        >
                            {m['developerPortal.guides.referrals.form.useMyProfile']()}
                        </button>
                    )}
            </div>
            <fieldset className="min-w-0 border-t border-solid border-grayscale-200 pt-4">
                <legend className="pe-3 text-sm font-semibold text-grayscale-900">
                    <span className="inline-flex items-center gap-2">
                        <IonIcon icon={peopleOutline} aria-hidden="true" />
                        {m['developerPortal.guides.referrals.form.referrers']()}
                    </span>
                </legend>
                <div className="flex flex-col gap-4">
                    <p className="text-xs text-grayscale-600">
                        {m['developerPortal.guides.referrals.form.referrersHint']()}
                    </p>
                    <p className="text-xs leading-relaxed text-grayscale-600">
                        {m['developerPortal.guides.referrals.participants.managedReferrerHint']()}
                    </p>
                    <LockNote>
                        {recipientsLocked
                            ? m['developerPortal.guides.referrals.locks.locked']()
                            : m['developerPortal.guides.referrals.locks.afterConsent']()}
                    </LockNote>
                    {referrers.map((profile, index) => (
                        <div key={index} className="flex items-start gap-2">
                            <div className="min-w-0 flex-1">
                                <OrganizationField
                                    label={m['developerPortal.guides.referrals.form.referrer']({
                                        number: index + 1,
                                    })}
                                    profile={profile}
                                    disabled={recipientsLocked}
                                    onChange={value =>
                                        onChange({
                                            ...draft,
                                            referrers: referrers.map((referrer, position) =>
                                                position === index ? value : referrer
                                            ),
                                        })
                                    }
                                />
                            </div>
                            {!recipientsLocked && referrers.length > 1 && (
                                <button
                                    type="button"
                                    aria-label={m[
                                        'developerPortal.guides.referrals.form.removeReferrer'
                                    ]({
                                        number: index + 1,
                                    })}
                                    onClick={() =>
                                        onChange({
                                            ...draft,
                                            referrers: referrers.filter(
                                                (_, position) => position !== index
                                            ),
                                        })
                                    }
                                    disabled={creatingReferrer}
                                    className="mt-5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[20px] text-grayscale-600 hover:bg-grayscale-100"
                                >
                                    <IonIcon icon={trashOutline} aria-hidden="true" />
                                </button>
                            )}
                        </div>
                    ))}
                    {!recipientsLocked && (
                        <button
                            type="button"
                            onClick={() =>
                                onChange({ ...draft, referrers: [...referrers, emptyOrganization] })
                            }
                            disabled={creatingReferrer || referrers.length >= 50}
                            className={`mt-1 inline-flex items-center gap-2 self-start ${REFERRAL_SECONDARY}`}
                        >
                            <IonIcon icon={addOutline} aria-hidden="true" />
                            {m['developerPortal.guides.referrals.form.addReferrer']()}
                        </button>
                    )}
                    {!recipientsLocked &&
                        createReferrer &&
                        (referrers.length < 50 ||
                            referrers.some(profile => !profile.profileId.trim())) && (
                            <CreateReferrerForm
                                createReferrer={createReferrer}
                                creating={creatingReferrer}
                                onCreated={organization =>
                                    onChange(current => {
                                        if (
                                            current.referrers.some(
                                                profile =>
                                                    profile.profileId === organization.profileId
                                            )
                                        )
                                            return current;
                                        const empty = current.referrers.findIndex(
                                            profile => !profile.profileId.trim()
                                        );
                                        const referrers =
                                            empty === -1
                                                ? [...current.referrers, organization]
                                                : current.referrers.map((profile, index) =>
                                                      index === empty ? organization : profile
                                                  );
                                        return referrers.length > 50
                                            ? current
                                            : { ...current, referrers };
                                    })
                                }
                            />
                        )}
                </div>
            </fieldset>
        </div>
    );
};

export const getReferralPersonalFields = () => [
    { key: 'name', label: m['developerPortal.guides.referrals.form.fields.name']() },
    { key: 'email', label: m['developerPortal.guides.referrals.form.fields.email']() },
    { key: 'phone', label: m['developerPortal.guides.referrals.form.fields.phone']() },
    { key: 'birthDate', label: m['developerPortal.guides.referrals.form.fields.birthDate']() },
    { key: 'country', label: m['developerPortal.guides.referrals.form.fields.country']() },
    { key: 'avatar', label: m['developerPortal.guides.referrals.form.fields.avatar']() },
];

type FieldOption = { key: string; label: string; schemaLabel?: string };

const FieldChoices = ({
    title,
    fields,
    selected,
    onChange,
    initiallyOpen,
}: {
    title: string;
    fields: readonly FieldOption[];
    selected: readonly Request[];
    onChange: (values: Request[]) => void;
    initiallyOpen: boolean;
}) => (
    <details
        open={initiallyOpen || undefined}
        className="group rounded-2xl border border-solid border-grayscale-200"
    >
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-grayscale-900 [&::-webkit-details-marker]:hidden">
            {title}
            <span className="flex shrink-0 items-center gap-2">
                {selected.length > 0 && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800">
                        {m['developerPortal.guides.referrals.form.selectedFields']({
                            count: selected.length,
                        })}
                    </span>
                )}
                <IonIcon
                    icon={chevronDownOutline}
                    aria-hidden="true"
                    className="group-open:rotate-180"
                />
            </span>
        </summary>
        <ul
            aria-label={title}
            className="grid gap-2.5 border-t border-solid border-grayscale-100 p-3 sm:grid-cols-2"
        >
            {fields.map(field => {
                const checked = selected.find(value => value.key === field.key);
                return (
                    <li
                        key={field.key}
                        className={`flex min-w-0 flex-col rounded-xl border border-solid ${checked ? 'border-emerald-200 bg-emerald-50' : 'border-grayscale-200 bg-grayscale-10'}`}
                    >
                        <label className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2.5 px-3 py-2 text-sm text-grayscale-900">
                            <input
                                type="checkbox"
                                checked={!!checked}
                                className="size-4 shrink-0 accent-emerald-600"
                                onChange={event =>
                                    onChange(
                                        event.target.checked
                                            ? [...selected, { key: field.key, required: false }]
                                            : selected.filter(value => value.key !== field.key)
                                    )
                                }
                            />
                            <span>
                                {field.label}
                                {field.schemaLabel && (
                                    <span className="block text-xs text-grayscale-500">
                                        {field.schemaLabel}
                                    </span>
                                )}
                            </span>
                        </label>
                        {checked && (
                            <label className="flex min-h-10 cursor-pointer items-center gap-2 border-t border-solid border-emerald-200 px-3 py-2 text-xs text-grayscale-700">
                                <input
                                    type="checkbox"
                                    checked={checked.required}
                                    className="size-3.5 accent-emerald-600"
                                    aria-label={m[
                                        'developerPortal.guides.referrals.form.requiredField'
                                    ]({
                                        field: field.label,
                                    })}
                                    onChange={event =>
                                        onChange(
                                            selected.map(value =>
                                                value.key === field.key
                                                    ? { ...value, required: event.target.checked }
                                                    : value
                                            )
                                        )
                                    }
                                />
                                {m['developerPortal.guides.referrals.form.required']()}
                            </label>
                        )}
                    </li>
                );
            })}
        </ul>
    </details>
);

export const ReferralSharing = ({
    draft,
    onChange,
    profileFields,
    outcomeIssuerLocked,
    existingContract,
}: FormProps & {
    profileFields: readonly FieldOption[];
    outcomeIssuerLocked: boolean;
    existingContract: boolean;
}) => {
    const categoryId = useId();

    return (
        <div className="flex flex-col gap-4">
            {existingContract && (
                <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                    {m['developerPortal.guides.referrals.locks.reconsentHint']()}
                </p>
            )}
            <FieldChoices
                title={m['developerPortal.guides.referrals.form.personalData']()}
                fields={getReferralPersonalFields()}
                selected={draft.personalFields}
                onChange={personalFields => onChange({ ...draft, personalFields })}
                initiallyOpen
            />
            {!!profileFields.length && (
                <FieldChoices
                    title={m['developerPortal.guides.referrals.form.profileData']()}
                    fields={profileFields}
                    selected={draft.verifiableDataFields}
                    onChange={verifiableDataFields => onChange({ ...draft, verifiableDataFields })}
                    initiallyOpen={false}
                />
            )}
            <section className="mt-2 flex flex-col gap-4 rounded-2xl border border-solid border-grayscale-200 p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-grayscale-900">
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-800">
                        <IonIcon icon={ribbonOutline} aria-hidden="true" />
                    </span>
                    {m['developerPortal.guides.referrals.preview.outcome']()}
                </h3>
                <Field
                    label={m['developerPortal.guides.referrals.form.outcomeCategory']()}
                    htmlFor={categoryId}
                >
                    <select
                        id={categoryId}
                        value={draft.outcomeCategory}
                        onChange={event =>
                            onChange({ ...draft, outcomeCategory: event.target.value })
                        }
                        className={REFERRAL_INPUT}
                    >
                        <option value="">
                            {m['developerPortal.guides.referrals.form.chooseCategory']()}
                        </option>
                        {ConsentRequestWalletCategoryValidator.options.map(category => (
                            <option key={category} value={category}>
                                {localizeReferralCategoryTitle(category)}
                            </option>
                        ))}
                    </select>
                </Field>
                <OrganizationField
                    label={m['developerPortal.guides.referrals.form.outcomeIssuer']()}
                    profile={draft.outcomeIssuer}
                    placeholder={m['developerPortal.guides.referrals.form.partnerDefault']()}
                    onChange={outcomeIssuer => onChange({ ...draft, outcomeIssuer })}
                    disabled={outcomeIssuerLocked}
                />
                <LockNote>
                    {outcomeIssuerLocked
                        ? m['developerPortal.guides.referrals.locks.locked']()
                        : m['developerPortal.guides.referrals.locks.afterConsent']()}
                </LockNote>
                <label className="flex min-h-10 cursor-pointer items-center gap-2 border-t border-solid border-grayscale-100 pt-2 text-sm">
                    <input
                        type="checkbox"
                        checked={draft.outcomeRequired}
                        className="size-4 accent-emerald-600"
                        onChange={event =>
                            onChange({ ...draft, outcomeRequired: event.target.checked })
                        }
                    />
                    {m['developerPortal.guides.referrals.form.outcomeRequired']()}
                </label>
            </section>
        </div>
    );
};

export const ReferralDelivery = ({ draft, onChange }: FormProps) => {
    const webhookId = useId();
    return (
        <details className="group/delivery rounded-2xl border border-solid border-grayscale-200">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2.5 px-4 py-3 text-sm font-semibold text-grayscale-900 [&::-webkit-details-marker]:hidden">
                <IonIcon
                    icon={optionsOutline}
                    className="size-5 text-grayscale-600"
                    aria-hidden="true"
                />
                {m['developerPortal.guides.referrals.form.delivery']()}
                <IonIcon
                    icon={chevronDownOutline}
                    className="ms-auto group-open/delivery:rotate-180"
                    aria-hidden="true"
                />
            </summary>
            <div className="flex flex-col gap-3 border-t border-solid border-grayscale-100 p-4">
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl bg-grayscale-100 px-3 py-2 text-sm text-grayscale-900">
                    <input
                        type="checkbox"
                        checked={draft.readable}
                        className="size-4 accent-emerald-600"
                        onChange={event => onChange({ ...draft, readable: event.target.checked })}
                    />
                    {m['developerPortal.guides.referrals.form.readable']()}
                </label>
                <div className="flex flex-col gap-2.5 rounded-xl bg-grayscale-100 p-3">
                    <label className="flex cursor-pointer items-center gap-2.5 text-sm text-grayscale-900">
                        <input
                            type="checkbox"
                            checked={Boolean(draft.webhookEnv.trim() || draft.webhookUrl?.trim())}
                            className="size-4 accent-emerald-600"
                            onChange={event =>
                                onChange({
                                    ...draft,
                                    webhookEnv: event.target.checked ? 'REFERRAL_WEBHOOK_URL' : '',
                                    webhookUrl: undefined,
                                })
                            }
                        />
                        {m['developerPortal.guides.referrals.readiness.enableWebhook']()}
                    </label>
                    <p className="ps-6 text-xs leading-relaxed text-grayscale-600">
                        {m['developerPortal.guides.referrals.readiness.webhookHint']()}
                    </p>
                </div>
                {draft.webhookUrl && (
                    <details className="rounded-xl border border-solid border-grayscale-200 px-3 py-2.5">
                        <summary className="cursor-pointer text-xs font-medium text-grayscale-700">
                            {m['developerPortal.guides.referrals.handoff.webhookUrl']()}
                        </summary>
                        <code
                            dir="ltr"
                            className="ph-no-capture sentry-block mt-3 block text-xs text-grayscale-700 [overflow-wrap:anywhere]"
                            data-sentry-block
                        >
                            {draft.webhookUrl}
                        </code>
                    </details>
                )}
                <details className="rounded-xl border border-solid border-grayscale-200 px-3 py-2.5">
                    <summary
                        id={webhookId}
                        className="cursor-pointer text-xs font-medium text-grayscale-700"
                    >
                        {m['developerPortal.guides.referrals.form.webhookEnv']()}
                    </summary>
                    {draft.webhookUrl && (
                        <p className="mt-2 text-xs leading-relaxed text-grayscale-600">
                            {m['developerPortal.guides.referrals.form.webhookEnvReplacesUrl']()}
                        </p>
                    )}
                    <input
                        aria-labelledby={webhookId}
                        dir="ltr"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        value={draft.webhookEnv}
                        onChange={event =>
                            onChange({
                                ...draft,
                                webhookEnv: event.target.value,
                                webhookUrl: undefined,
                            })
                        }
                        className={`mt-3 ${REFERRAL_INPUT}`}
                    />
                </details>
            </div>
        </details>
    );
};
