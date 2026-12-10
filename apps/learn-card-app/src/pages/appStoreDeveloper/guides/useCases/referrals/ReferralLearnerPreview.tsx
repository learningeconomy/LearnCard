import { useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { IonIcon } from '@ionic/react';
import { ribbonOutline } from 'ionicons/icons';
import { BoostGenericCard } from '@learncard/react';

import * as m from '../../../../../paraglide/messages.js';
import { getLocale } from '../../../../../paraglide/runtime.js';
import { PrivacyAndDataHeader } from '../../../../consentFlow/PrivacyAndDataHeader';
import { ContractAudienceList } from '../../../../../components/contract-requests/ContractAudience';
import {
    ContractRequestActions,
    ContractRequestDataSummary,
    ContractRequestHeader,
    ContractRequestHeading,
    contractRequestTitle,
} from '../../../../../components/contract-requests/ContractRequestPresentation';
import { localizeReferralCategoryTitle } from './ReferralGuideFields';

type PreviewOrganization = { id: string; label: string };
type PreviewPermission = { label: string; required: boolean };

export interface ReferralLearnerPreviewProps {
    programName: string;
    partner?: PreviewOrganization;
    referrers: readonly PreviewOrganization[];
    personalFields: readonly PreviewPermission[];
    verifiableDataFields: readonly PreviewPermission[];
    outcomeCategory: string;
    outcomeRequired: boolean;
    outcomeIssuer: string;
    readableDelivery?: boolean;
    invitationLabel?: string;
    headingRef?: Ref<HTMLHeadingElement>;
}

const surface =
    'rounded-[20px] border border-solid border-grayscale-200 bg-white text-grayscale-900';

const permissionLabel = ({ label, required }: PreviewPermission): string =>
    required ? `${label} (${m['developerPortal.guides.referrals.form.required']()})` : label;

/** Reuses the learner's card presentation with draft data and no submission handlers. */
export const ReferralLearnerPreview = ({
    programName,
    partner,
    referrers,
    personalFields,
    verifiableDataFields,
    outcomeCategory,
    outcomeRequired,
    outcomeIssuer,
    readableDelivery,
    invitationLabel,
    headingRef,
}: ReferralLearnerPreviewProps) => {
    const id = useId();
    const [active, setActive] = useState(0);
    const tabButtons = useRef<(HTMLButtonElement | null)[]>([]);

    const owner = partner ?? {
        id: 'preview:partner',
        label: m['developerPortal.guides.referrals.preview.partnerPlaceholder'](),
    };
    const senders = referrers.length
        ? referrers
        : [
              {
                  id: 'preview:referrer',
                  label: m['developerPortal.guides.referrals.preview.referrerPlaceholder'](),
              },
          ];
    const audience = [
        ...new Map([owner, ...senders].map(profile => [profile.id, profile])).values(),
    ];
    const program = programName.trim();
    const category = localizeReferralCategoryTitle(outcomeCategory.trim());
    const outcome = category ? permissionLabel({ label: category, required: outcomeRequired }) : '';
    const issuer =
        outcomeIssuer.trim() ||
        partner?.label ||
        m['developerPortal.guides.referrals.preview.issuerPlaceholder']();
    const tabs = [
        {
            label: m['developerPortal.guides.referrals.preview.invite'](),
            content: (
                <article className={`${surface} p-4`}>
                    <ContractRequestHeader label={invitationLabel} />
                    <ContractRequestHeading>
                        {contractRequestTitle(owner.label, senders[0]?.label)}
                    </ContractRequestHeading>
                    <div className="mt-5">
                        <ContractRequestActions />
                    </div>
                </article>
            ),
        },
        {
            label: m['developerPortal.guides.referrals.preview.consent'](),
            content: (
                <section className={`${surface} overflow-hidden`}>
                    <PrivacyAndDataHeader name={program || owner.label} image="" />
                    <div className="space-y-4 p-4">
                        <ContractAudienceList profiles={audience} />
                        <ContractRequestDataSummary
                            requested={[
                                ...personalFields.map(permissionLabel),
                                ...verifiableDataFields.map(permissionLabel),
                                ...(outcome ? [outcome] : []),
                            ]}
                            outcomes={outcome ? [outcome] : []}
                        />
                        {readableDelivery && (
                            <p className="text-sm leading-relaxed text-grayscale-600 wrap-break-word">
                                {m['consentFlow.readableDeliveryDisclosure']({
                                    organizations: new Intl.ListFormat(getLocale()).format(
                                        senders.map(sender => sender.label)
                                    ),
                                })}
                            </p>
                        )}
                    </div>
                </section>
            ),
        },
        {
            label: m['developerPortal.guides.referrals.preview.outcome'](),
            content: (
                <section className={`${surface} p-4`}>
                    <p className="mb-4 text-sm leading-relaxed text-grayscale-600">
                        {m['developerPortal.guides.referrals.preview.outcomeDescription']()}
                    </p>
                    <BoostGenericCard
                        title={
                            category ||
                            m['developerPortal.guides.referrals.preview.outcomePlaceholder']()
                        }
                        issuerName={issuer}
                        openDisabled
                        className="mx-auto w-full! max-w-56 h-auto! min-h-36 border border-grayscale-200"
                        customThumbComponent={
                            <div className="mx-auto my-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                                <IonIcon
                                    icon={ribbonOutline}
                                    aria-hidden="true"
                                    className="text-2xl"
                                />
                            </div>
                        }
                    />
                    {category && outcomeRequired && (
                        <p className="mt-3 text-center text-sm font-medium text-grayscale-700">
                            {m['developerPortal.guides.referrals.form.required']()}
                        </p>
                    )}
                </section>
            ),
        },
    ];

    const handleTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
        const direction = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
        const last = tabs.length - 1;
        let next: number;
        switch (event.key) {
            case 'Home':
                next = 0;
                break;
            case 'End':
                next = last;
                break;
            case 'ArrowLeft':
                next = (active - direction + tabs.length) % tabs.length;
                break;
            case 'ArrowRight':
                next = (active + direction + tabs.length) % tabs.length;
                break;
            default:
                return;
        }

        event.preventDefault();
        setActive(next);
        tabButtons.current[next]?.focus();
    };

    return (
        <aside
            aria-labelledby={`${id}-heading`}
            className="min-w-0 space-y-4 rounded-[20px] border border-grayscale-200 bg-grayscale-10 p-4 font-poppins text-start sm:p-5"
        >
            <header>
                <h2
                    id={`${id}-heading`}
                    ref={headingRef}
                    tabIndex={-1}
                    className="text-lg font-semibold text-grayscale-900 focus:outline-none"
                >
                    {m['developerPortal.guides.referrals.preview.title']()}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-grayscale-600">
                    {m['developerPortal.guides.referrals.preview.hint']()}
                </p>
            </header>
            <div
                role="tablist"
                aria-labelledby={`${id}-heading`}
                className="grid grid-cols-3 gap-1 rounded-[20px] bg-grayscale-100 p-1"
            >
                {tabs.map(({ label }, index) => (
                    <button
                        key={index}
                        ref={button => {
                            tabButtons.current[index] = button;
                        }}
                        type="button"
                        role="tab"
                        id={`${id}-tab-${index}`}
                        aria-selected={active === index}
                        aria-controls={`${id}-panel-${index}`}
                        tabIndex={active === index ? 0 : -1}
                        onClick={() => setActive(index)}
                        onKeyDown={handleTabKey}
                        className={`min-h-11 min-w-0 wrap-break-word rounded-[20px] px-1.5 py-2 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 ${active === index ? 'bg-grayscale-900 text-white' : 'text-grayscale-700 hover:bg-grayscale-200'}`}
                    >
                        {label}
                    </button>
                ))}
            </div>
            {tabs.map(({ content }, index) => (
                <div
                    key={index}
                    id={`${id}-panel-${index}`}
                    role="tabpanel"
                    aria-labelledby={`${id}-tab-${index}`}
                    tabIndex={0}
                    hidden={active !== index}
                >
                    {content}
                </div>
            ))}
        </aside>
    );
};
