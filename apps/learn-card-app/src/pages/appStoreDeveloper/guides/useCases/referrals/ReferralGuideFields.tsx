import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { IonIcon } from '@ionic/react';
import {
    addOutline,
    chevronDownOutline,
    lockClosedOutline,
    optionsOutline,
    peopleOutline,
    ribbonOutline,
    trashOutline,
} from 'ionicons/icons';
import { ConsentRequestWalletCategoryValidator } from '@learncard/types';
import { useGetProfile, useGetSearchProfiles } from 'learn-card-base';

import * as m from '../../../../../paraglide/messages.js';
import { localizeCategoryTitle } from '../../../../../i18n/categoryTitle';
import type { ReferralProgramDraft } from './referralProgramDraft';

type Organization = ReferralProgramDraft['partner'];
type Request = ReferralProgramDraft['personalFields'][number];

export const REFERRAL_INPUT =
    'w-full min-h-11 rounded-xl border border-solid border-grayscale-300 bg-white px-3 py-2.5 text-sm text-grayscale-900 placeholder:text-grayscale-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500';

export const REFERRAL_PRIMARY =
    'rounded-[20px] bg-grayscale-900 px-4 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40';

export const REFERRAL_SECONDARY =
    'rounded-[20px] border border-solid border-grayscale-300 px-4 py-2.5 text-sm font-medium text-grayscale-700 transition-colors hover:bg-grayscale-10 disabled:cursor-not-allowed disabled:opacity-40';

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

export const ReferralParticipants = ({
    draft,
    onChange,
    recipientsLocked,
}: FormProps & { recipientsLocked: boolean }) => {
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
                {ownProfile && ownProfile.profileId !== draft.partner.profileId && (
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
                            disabled={referrers.length >= 50}
                            className={`mt-1 inline-flex items-center gap-2 self-start ${REFERRAL_SECONDARY}`}
                        >
                            <IonIcon icon={addOutline} aria-hidden="true" />
                            {m['developerPortal.guides.referrals.form.addReferrer']()}
                        </button>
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
                                {localizeCategoryTitle(category)}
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
                            checked={Boolean(draft.webhookEnv.trim())}
                            className="size-4 accent-emerald-600"
                            onChange={event =>
                                onChange({
                                    ...draft,
                                    webhookEnv: event.target.checked ? 'REFERRAL_WEBHOOK_URL' : '',
                                })
                            }
                        />
                        {m['developerPortal.guides.referrals.readiness.enableWebhook']()}
                    </label>
                    <p className="ps-6 text-xs leading-relaxed text-grayscale-600">
                        {m['developerPortal.guides.referrals.readiness.webhookHint']()}
                    </p>
                </div>
                <details className="rounded-xl border border-solid border-grayscale-200 px-3 py-2.5">
                    <summary
                        id={webhookId}
                        className="cursor-pointer text-xs font-medium text-grayscale-700"
                    >
                        {m['developerPortal.guides.referrals.form.webhookEnv']()}
                    </summary>
                    <input
                        aria-labelledby={webhookId}
                        dir="ltr"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        value={draft.webhookEnv}
                        onChange={event => onChange({ ...draft, webhookEnv: event.target.value })}
                        className={`mt-3 ${REFERRAL_INPUT}`}
                    />
                </details>
            </div>
        </details>
    );
};
