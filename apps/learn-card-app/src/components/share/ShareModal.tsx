import React, { useRef, useState } from 'react';
import * as m from '../../paraglide/messages.js';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { v4 as uuidv4 } from 'uuid';

import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';
import LinkChain from 'learn-card-base/svgs/LinkChain';
import Select from 'learn-card-base/components/generic/Select';
import CopyStack from '../svgs/CopyStack';

import { getLogger, useWallet, ToastTypeEnum, useToast } from 'learn-card-base';
import { getAppBaseUrl } from '../../config/bootstrapTenantConfig';

const log = getLogger('share-modal');

type ShareModalProps = {
    contractUri?: string;
    profileId?: string;
    overrideShareLink?: string;
};

const ShareModal: React.FC<ShareModalProps> = ({ contractUri, profileId, overrideShareLink }) => {
    const { initWallet } = useWallet();
    const { presentToast } = useToast();

    const [inviteLink, setInviteLink] = useState<string>('');
    const [loading, setLoading] = useState<boolean>(false);
    const [expiration, setExpiration] = useState<number>(2592000); // Default to 30 days (30 * 24 * 60 * 60)
    const activeGeneration = useRef<symbol | null>(null);

    const changeExpiration = (value: string | number) => {
        const nextExpiration = Number(value);
        if (nextExpiration === expiration) return;

        activeGeneration.current = null;
        setExpiration(nextExpiration);
        setInviteLink('');
        setLoading(false);
    };

    const generateInviteLink = async () => {
        if (activeGeneration.current) return;

        const generation = Symbol();
        activeGeneration.current = generation;
        setLoading(true);

        try {
            const wallet = await initWallet();
            if (activeGeneration.current !== generation) return;

            const invite = await wallet?.invoke?.generateInvite(uuidv4(), expiration);
            if (activeGeneration.current !== generation) return;

            if (!invite?.challenge || !invite.profileId) throw new Error('Missing invite details');

            const url = new URL(`${getAppBaseUrl()}/invite`);
            url.searchParams.set('challenge', invite.challenge);
            url.searchParams.set('profileId', invite.profileId);
            setInviteLink(url.toString());
        } catch {
            if (activeGeneration.current !== generation) return;

            log.info('Invite generation failed');
            presentToast(m['share.generateLinkFailed'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        } finally {
            if (activeGeneration.current === generation) {
                activeGeneration.current = null;
                setLoading(false);
            }
        }
    };

    const copyInviteLinkToClipBoard = async () => {
        try {
            await Clipboard.write({ string: inviteLink });
            presentToast(m['share.inviteLinkCopied'](), {
                hasDismissButton: true,
            });
        } catch (err) {
            presentToast(m['share.inviteLinkCopyFailed'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        }
    };

    const handleShare = async () => {
        const wallet = await initWallet();

        let link = `${getAppBaseUrl()}/connect?connect=true&did=${wallet?.id?.did()}`;

        if (contractUri) {
            link = `${getAppBaseUrl()}/passport?contractUri=${contractUri}&teacherProfileId=${profileId}&insightsConsent=true`;
        }

        if (overrideShareLink) {
            link = overrideShareLink;
        }

        if (Capacitor.isNativePlatform()) {
            await Share.share({
                title: m['share.addContact'](),
                text: '',
                url: link,
                dialogTitle: '',
            });
        } else {
            copyContactLinkToClipBoard(link);
        }
    };

    const copyContactLinkToClipBoard = async (link: string) => {
        try {
            await Clipboard.write({
                string: link,
            });
            presentToast(m['share.profileLinkCopied'](), {
                hasDismissButton: true,
            });
        } catch (err) {
            presentToast(m['share.profileLinkCopyFailed'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        }
    };

    return (
        <section className="text-grayscale-900 pt-[25px] pb-[16px]">
            <div className="flex flex-col w-full items-start justify-start text-left mb-4 px-4">
                <p className="text-grayscale-900 m-0 text-xl font-notoSans normal tracking-wide">
                    {m['common.share']()}
                </p>
                <p className="font-poppins text-[14px] text-grayscale-700 mt-[10px]">
                    {m['arabicFixes.shareProfileHelp']()}
                </p>
            </div>

            <div className="w-full flex items-center justify-center px-4">
                <button
                    onClick={handleShare}
                    className="flex items-center justify-center bg-grayscale-900 rounded-full px-[18px] py-[12px] text-white font-poppins text-xl w-full shadow-lg normal tracking-wide"
                >
                    {m['share.shareProfile']()}{' '}
                    <CopyStack className="h-[30px] w-[30px] ms-2" version="2" />
                </button>
            </div>

            {!contractUri && !overrideShareLink && (
                <>
                    <div className="flex items-center justify-center w-full mt-3">
                        <div className="flex items-center justify-center w-full px-5">
                            <h2 className="divider-with-text">
                                <span>{m['arabicFixes.or']()}</span>
                            </h2>
                        </div>
                    </div>
                    <div className="w-full flex items-center justify-center mt-1 px-4">
                        <p className="text-grayscale-700 font-normal w-full text-left font-poppins">
                            {m['arabicFixes.autoConnectHelp']()}
                        </p>
                    </div>

                    <div className="w-full flex items-center justify-start px-4 mt-4">
                        <p className="me-1 font-poppins text-grayscale-700">
                            {expiration === 0
                                ? m['share.link']()
                                : m['share.linkExpires']({ time: '' })}
                        </p>
                        <Select
                            value={expiration}
                            setValue={changeExpiration}
                            placeholder={m['arabicFixes.selectExpiration']()}
                            className="font-semibold text-grayscale-800"
                            options={[
                                { value: 3600, displayText: m['arabicFixes.oneHour']() },
                                {
                                    value: 86400,
                                    displayText: m['arabicFixes.hours']({ count: 24 }),
                                },
                                {
                                    value: 604800,
                                    displayText: m['arabicFixes.days']({ count: 7 }),
                                },
                                {
                                    value: 2592000,
                                    displayText: m['arabicFixes.days']({ count: 30 }),
                                },
                                {
                                    value: 0,
                                    displayText: m['share.neverExpires'](),
                                    selectedText: m['share.neverExpires'](),
                                },
                            ]}
                        />
                    </div>

                    {inviteLink ? (
                        <div className="mt-4 px-4">
                            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-2xl bg-grayscale-100 px-4 py-3 font-poppins">
                                <div className="min-w-0 flex-1 basis-28" role="status">
                                    <p className="m-0 text-sm font-semibold text-grayscale-900">
                                        {m['share.inviteLinkReady']()}
                                    </p>
                                    <p
                                        dir="ltr"
                                        className="m-0 truncate text-left text-xs text-grayscale-700 rtl:text-right"
                                    >
                                        {inviteLink.split('?')[0].replace(/^https?:\/\//, '')}…
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={copyInviteLinkToClipBoard}
                                    className="inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-full bg-grayscale-900 px-4 py-2 text-sm font-medium text-white"
                                >
                                    {m['share.copyInviteLink']()}
                                    <CopyStack className="h-5 w-5 shrink-0" version="2" />
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="w-full flex items-center justify-center mt-4 px-4">
                            <button
                                type="button"
                                onClick={generateInviteLink}
                                className="flex items-center justify-center bg-grayscale-900 rounded-full px-[18px] py-[12px] text-white font-poppins text-xl w-full shadow-lg normal tracking-wide"
                                disabled={loading}
                            >
                                {loading ? (
                                    <span className="flex items-center gap-2" role="status">
                                        <AppSpinner name="crescent" />
                                        {m['share.generatingInviteLink']()}
                                    </span>
                                ) : (
                                    <>
                                        {m['share.generateInviteLink']()}
                                        <LinkChain className="ms-1" version="thin" stroke="white" />
                                    </>
                                )}
                            </button>
                        </div>
                    )}
                </>
            )}
        </section>
    );
};

export default ShareModal;
