import React, { useState } from 'react';
import KeyIcon from 'learn-card-base/svgs/KeyIcon';
import { useModal, useCurrentUser } from 'learn-card-base';
import CopyStack from '../svgs/CopyStack';
import { Clipboard } from '@capacitor/clipboard';
import { ToastTypeEnum, useToast } from 'learn-card-base/hooks/useToast';

import * as m from '../../paraglide/messages.js';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- existing empty props type; replacing it changes the accepted props type
const SeedPhraseModal: React.FC<{}> = () => {
    const [revealed, setRevealed] = useState(false);
    const { newModal, closeModal } = useModal();
    const currentUser = useCurrentUser();
    const { presentToast } = useToast();

    const copySeedPhrase = async () => {
        closeModal();
        try {
            await Clipboard.write({ string: currentUser?.privateKey ?? '' });
            presentToast(m['profile.seed.copiedToast'](), {
                hasDismissButton: true,
            });
        } catch (err) {
            presentToast(m['profile.seed.copyFailedToast'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        }
    };

    const handleCopySeedPhrase = () => {
        newModal(
            <div className="p-5 text-start font-poppins sm:p-6">
                <h2 className="text-lg font-semibold text-grayscale-900">
                    {m['profile.seed.copyConfirm']()}
                </h2>
                <div className="mt-5 flex flex-wrap gap-2">
                    <button
                        type="button"
                        className="min-h-11 flex-1 rounded-[20px] border border-grayscale-300 px-3 py-2 text-sm font-medium text-grayscale-700 hover:bg-grayscale-50 focus-visible:ring-2 focus-visible:ring-emerald-500"
                        onClick={closeModal}
                    >
                        {m['profile.export.cancel']()}
                    </button>
                    <button
                        type="button"
                        className="min-h-11 flex-1 rounded-[20px] bg-grayscale-900 px-3 py-2 text-sm font-semibold text-white hover:opacity-90 focus-visible:ring-2 focus-visible:ring-emerald-500"
                        onClick={copySeedPhrase}
                    >
                        {m['profile.export.confirm']()}
                    </button>
                </div>
            </div>,
            { sectionClassName: 'max-w-[450px]!', hideButton: true }
        );
    };

    return (
        <section className="h-full pb-[100px]">
            <div className="flex w-full flex-col rounded-[20px] bg-white p-5 text-start font-poppins sm:p-6">
                <h1 id="seed-phrase-label" className="text-xl font-semibold text-grayscale-900">
                    {m['profile.seed.yourSeedPhrase']()}
                </h1>
                <div className="flex items-center justify-center w-full bg-grayscale-100 mt-4 mb-4 rounded-[15px]">
                    <div className="w-full flex items-center justify-between px-4 py-3 rounded-2xl">
                        <div className="flex min-w-0 flex-1 items-center text-start">
                            <textarea
                                className="flex items-center w-full resize-none bg-grayscale-100 rounded-[10px] px-[10px] text-[15px] text-grayscale-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                                value={
                                    revealed
                                        ? (currentUser?.privateKey ?? '')
                                        : '•'.repeat(currentUser?.privateKey?.length || 0)
                                }
                                readOnly
                                aria-labelledby="seed-phrase-label"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={handleCopySeedPhrase}
                            aria-label={m['recovery.copyToClipboard']()}
                            className="ms-2 flex size-11 shrink-0 items-center justify-center rounded-[20px] focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                            <span aria-hidden="true">
                                <CopyStack className="w-[32px] h-[32px] text-grayscale-900" />
                            </span>
                        </button>
                    </div>
                </div>
                <a
                    className="mt-1 self-start text-sm font-semibold text-grayscale-900 underline underline-offset-2"
                    target="_blank"
                    rel="noreferrer"
                    href="https://docs.learncard.com/core-concepts/identities-and-keys/seed-phrases#the-critical-importance-of-securing-your-seed"
                >
                    {m['profile.seed.howToStore']()}
                </a>
            </div>

            <div className="flex flex-col justify-center items-center mt-[10px]">
                <button
                    type="button"
                    onClick={() => setRevealed(prev => !prev)}
                    className="flex items-center justify-center min-h-11 w-full rounded-[20px] bg-grayscale-900 py-2 text-sm font-semibold text-white focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                    <span aria-hidden="true">
                        <KeyIcon className="w-[20px] mr-[5px]" />
                    </span>
                    {revealed ? m['profile.seed.hide']() : m['profile.seed.reveal']()}
                </button>
                <button
                    type="button"
                    onClick={closeModal}
                    className="mt-2 min-h-11 w-full rounded-[20px] bg-white py-2 text-sm font-semibold text-grayscale-900 shadow-bottom focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                    {m['profile.close']()}
                </button>
            </div>
        </section>
    );
};

export default SeedPhraseModal;
