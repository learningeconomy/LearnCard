import React, { useId, useState } from 'react';

import WarningIcon from '../svgs/WarningIcon';
import SeedPhraseModal from './SeedPhraseModal';
import {
    useCurrentUser,
    useModal,
    ModalTypes,
    getContactEmail,
    useSignInAdapter,
} from 'learn-card-base';
import { useBrandingConfig } from 'learn-card-base/config/TenantConfigProvider';
import * as m from '../../paraglide/messages.js';
import { TransP } from '../../i18n/TransP';

const secondaryButton =
    'min-h-12 min-w-0 rounded-full border border-grayscale-300 px-3 py-3 text-sm font-bold text-grayscale-900 ring-1 ring-grayscale-200 ring-inset wrap-anywhere transition-colors hover:bg-grayscale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-grayscale-900 sm:text-base';
const primaryButton =
    'min-h-12 min-w-0 rounded-full bg-grayscale-900 px-3 py-3 text-sm font-bold text-white wrap-anywhere transition-colors enabled:hover:bg-grayscale-800 disabled:cursor-not-allowed disabled:bg-grayscale-300 disabled:text-grayscale-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-grayscale-900 sm:text-base';

const ExportWarning: React.FC<{ title: string; description: string }> = ({
    title,
    description,
}) => (
    <div>
        <span
            aria-hidden="true"
            className="mb-3 inline-flex size-14 items-center justify-center rounded-full bg-amber-50 text-amber-700"
        >
            <WarningIcon className="size-8" />
        </span>
        <h2 className="text-[26px] leading-tight font-bold text-grayscale-900">{title}</h2>
        <p className="mt-2 text-base leading-relaxed text-grayscale-900">{description}</p>
    </div>
);

const ExportSeedPhraseModal: React.FC = () => {
    const { newModal, closeModal } = useModal({
        desktop: ModalTypes.Cancel,
        mobile: ModalTypes.Cancel,
    });
    const adapter = useSignInAdapter();
    const currentFirebaseUser = adapter.getCurrentUser();
    const currentUser = useCurrentUser();
    const branding = useBrandingConfig();

    // Synthetic ClassLink placeholder emails are never shown; accounts with no real
    // email or phone confirm by typing a fixed word instead of an empty string.
    const [phrase] = useState<string>(
        () =>
            getContactEmail(currentFirebaseUser?.email) ||
            currentFirebaseUser?.phone ||
            getContactEmail(currentUser?.email) ||
            m['profile.export.fallbackPhrase']()
    );
    const [confirmationPhrase, setConfirmationPhrase] = useState<string>();
    const placeholderSource = currentFirebaseUser?.phone
        ? m['profile.export.phonePlaceholder']()
        : getContactEmail(currentFirebaseUser?.email) || getContactEmail(currentUser?.email)
          ? m['profile.export.emailPlaceholder']()
          : phrase;
    const fieldId = useId();
    const descriptionId = `${fieldId}-description`;
    const canExportPhrase = phrase === confirmationPhrase;

    const handleExportSeed = () => {
        closeModal();
        newModal(<SeedPhraseModal />, {
            sectionClassName: 'max-w-[450px]! bg-transparent! shadow-none!',
            hideButton: true,
        });
    };

    const confirmExport = () => {
        closeModal();
        newModal(
            <section className="mx-auto flex w-full max-w-lg flex-col justify-between gap-6 p-5 text-start font-poppins sm:min-h-[484px] sm:p-8">
                <ExportWarning
                    title={m['profile.export.revealPrompt']()}
                    description={m['profile.export.revealPrivacy']()}
                />
                <div className="grid auto-cols-fr grid-flow-col gap-2.5">
                    <button type="button" className={secondaryButton} onClick={closeModal}>
                        {m['profile.export.cancel']()}
                    </button>
                    <button type="button" className={primaryButton} onClick={handleExportSeed}>
                        {m['profile.export.button']()}
                    </button>
                </div>
            </section>,
            { sectionClassName: 'max-w-lg!', hideButton: true }
        );
    };

    return (
        <section className="mx-auto flex w-full max-w-lg flex-col gap-6 p-5 text-start font-poppins sm:min-h-[484px] sm:p-8">
            <ExportWarning
                title={m['profile.export.title']()}
                description={m['profile.export.masterKeyWarning']({ brand: branding?.name })}
            />
            <div>
                <label
                    htmlFor={fieldId}
                    className="block text-base font-semibold text-grayscale-900"
                >
                    {m['profile.export.confirmAccount']()}
                </label>
                <p
                    id={descriptionId}
                    className="mt-1 mb-3 text-sm leading-relaxed text-grayscale-700 wrap-anywhere"
                >
                    <TransP
                        m={m['profile.export.typeToContinue']}
                        values={{ phrase }}
                        components={[<bdi key="phrase" />]}
                    />
                </p>
                <input
                    id={fieldId}
                    autoCapitalize="on"
                    className="w-full min-w-0 min-h-12 rounded-xl border border-grayscale-200 bg-white px-4 py-3 text-base text-grayscale-900 ring-1 ring-grayscale-200 ring-inset placeholder:text-grayscale-500 placeholder-shown:bg-grayscale-100 focus-visible:outline-2 focus-visible:outline-emerald-701"
                    placeholder={placeholderSource}
                    onChange={event => setConfirmationPhrase(event.target.value)}
                    value={confirmationPhrase ?? ''}
                    type="text"
                    autoComplete="off"
                    aria-describedby={descriptionId}
                />
            </div>
            <div className="mt-auto grid auto-cols-fr grid-flow-col gap-2.5">
                <button type="button" className={secondaryButton} onClick={closeModal}>
                    {m['profile.export.cancel']()}
                </button>
                <button
                    type="button"
                    disabled={!canExportPhrase}
                    className={primaryButton}
                    onClick={confirmExport}
                >
                    {m['profile.export.button']()}
                </button>
            </div>
        </section>
    );
};

export default ExportSeedPhraseModal;
