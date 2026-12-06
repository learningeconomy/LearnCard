import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { IonIcon } from '@ionic/react';
import { ribbonOutline } from 'ionicons/icons';
import { BoostGenericCard } from '@learncard/react';

import * as m from '../../../../../paraglide/messages.js';
import { getLocale } from '../../../../../paraglide/runtime.js';
import { localizeCategoryTitle } from '../../../../../i18n/categoryTitle';
import { localizeContractPersonalField } from '../../../../../i18n/contractPersonalField';
import { PrivacyAndDataHeader } from '../../../../consentFlow/PrivacyAndDataHeader';
import { ContractAudienceList } from '../../../../../components/contract-requests/ContractAudience';
import {
    ContractRequestActions,
    ContractRequestDataSummary,
    ContractRequestHeader,
    ContractRequestHeading,
    contractRequestTitle,
} from '../../../../../components/contract-requests/ContractRequestPresentation';

export interface ReferralLearnerPreviewProps {
    programName: string;
    partner: string;
    referrers: readonly string[];
    personalFields: readonly string[];
    verifiableDataFields: readonly string[];
    outcomeCategory: string;
    outcomeIssuer: string;
    readableDelivery?: boolean;
    invitationLabel?: string;
}

const surface =
    'rounded-[20px] border border-solid border-grayscale-200 bg-white text-grayscale-900';

/** Reuses the learner's card presentation with draft data and no submission handlers. */
export const ReferralLearnerPreview = ({
    programName,
    partner,
    referrers,
    personalFields,
    verifiableDataFields,
    outcomeCategory,
    outcomeIssuer,
    readableDelivery,
    invitationLabel,
}: ReferralLearnerPreviewProps) => {
    const id = useId();
    const [active, setActive] = useState(0);
    const tabButtons = useRef<(HTMLButtonElement | null)[]>([]);

    const owner =
        partner.trim() || m['developerPortal.guides.referrals.preview.partnerPlaceholder']();
    const senders = Array.from(new Set(referrers.map(name => name.trim()).filter(Boolean)));
    const referrer =
        senders[0] ?? m['developerPortal.guides.referrals.preview.referrerPlaceholder']();
    const audience = Array.from(new Set([owner, ...(senders.length ? senders : [referrer])]));
    const program = programName.trim();
    const category = localizeCategoryTitle(outcomeCategory.trim());
    const issuer =
        outcomeIssuer.trim() ||
        partner.trim() ||
        m['developerPortal.guides.referrals.preview.issuerPlaceholder']();
    const tabs = [
        {
            label: m['developerPortal.guides.referrals.preview.invite'](),
            content: (
                <article className={`${surface} p-4`}>
                    <ContractRequestHeader label={invitationLabel} />
                    <ContractRequestHeading>
                        {contractRequestTitle(owner, referrer)}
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
                    <PrivacyAndDataHeader name={program || owner} image="" />
                    <div className="space-y-4 p-4">
                        <ContractAudienceList
                            profiles={audience.map(label => ({ id: label, label }))}
                        />
                        <ContractRequestDataSummary
                            requested={[
                                ...personalFields.map(localizeContractPersonalField),
                                ...verifiableDataFields,
                                ...(category ? [category] : []),
                            ]}
                            outcomes={category ? [category] : []}
                        />
                        {readableDelivery && (
                            <p className="text-sm leading-relaxed text-grayscale-600 wrap-break-word">
                                {m['consentFlow.readableDeliveryDisclosure']({
                                    organizations: new Intl.ListFormat(getLocale()).format(
                                        senders.length ? senders : [referrer]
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
                <h2 id={`${id}-heading`} className="text-lg font-semibold text-grayscale-900">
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
