import React, { useEffect, useState } from 'react';
import { Clipboard } from '@capacitor/clipboard';
import { QRCodeSVG } from 'qrcode.react';
import moment from 'moment';

import X from 'learn-card-base/svgs/X';
import { AppGrid } from 'learn-card-base/ui/layout';
import { AppIcon } from 'learn-card-base/ui/icon';
import { alertCircleOutline } from 'learn-card-base/icons/ionicons';
import LeftArrow from 'learn-card-base/svgs/LeftArrow';
import IDSleeve from '../../../assets/images/id-sleeve.png';
import FamilyCrest from '../../familyCMS/FamilyCrest/FamilyCrest';
import CredentialVerificationDisplay from 'learn-card-base/components/CredentialBadge/CredentialVerificationDisplay';

import {
    BoostCategoryOptionsEnum,
    CredentialBadgeNew,
    CredentialCategoryEnum,
    ProfilePicture,
    getBoostMetadata,
    truncateWithEllipsis,
    useGetProfile,
    useShareBoostMutation,
    ToastTypeEnum,
    useToast,
    useTenantBaseUrl,
    useWallet,
} from 'learn-card-base';
import { useAnalytics, AnalyticsEvents } from '@analytics';

import {
    getCredentialName,
    getCredentialSubject,
    getImageUrlFromCredential,
    getIssuerNameNonBoost,
    getUrlFromImage,
    isBoostCredential,
    resolveSharedCredential,
    unwrapBoostCredential,
} from 'learn-card-base/helpers/credentialHelpers';

import { UnsignedVC, VC } from '@learncard/types';
import { getEmojiFromDidString } from 'learn-card-base/helpers/walletHelpers';
import * as m from '../../../paraglide/messages.js';
import {
    createEndorsementShareLinkInfo,
    getEndorsementRequestBaseUrl,
} from '../../boost-endorsements/EndorsementRequestForm/endorsement-request.helpers';
import { buildLinkedInCertificationUrl, buildLinkedInPostUrl } from './linkedInSharing';
import { registerClrEndorsementShare } from '../../clr-renderer/clrChildEndorsementSharing';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';

type ShareBoostLinkProps = {
    handleClose?: () => void;
    boost: VC | UnsignedVC;
    boostUri?: string;
    credentialRecordUri?: string;
    credentialId?: string;
    customClassName?: string;
    categoryType: BoostCategoryOptionsEnum | CredentialCategoryEnum;
    onBackButtonClick?: () => void;
    hideLinkedIn?: boolean;
    isEndorsementRequest?: boolean;
    compact?: boolean;
    onShareWithOtherCredentials?: () => void;
};

const ShareBoostLink: React.FC<ShareBoostLinkProps> = ({
    boost,
    boostUri,
    credentialRecordUri,
    credentialId,
    customClassName,
    handleClose,
    categoryType,
    onBackButtonClick,
    hideLinkedIn = false,
    isEndorsementRequest = false,
    compact = false,
    onShareWithOtherCredentials,
}) => {
    const sharedCredentialId = credentialId ?? boost.id;
    const { presentToast } = useToast();
    const { initWallet } = useWallet();
    const endorsementRequestBaseUrl = getEndorsementRequestBaseUrl(useTenantBaseUrl());
    const [shareLink, setShareLink] = useState<string | undefined>('');
    const [hasLinkGenerationError, setHasLinkGenerationError] = useState(false);
    const [publishingClrAccess, setPublishingClrAccess] = useState(false);
    const [includePublicPreview, setIncludePublicPreview] = useState(false);
    const [publicPreviewReady, setPublicPreviewReady] = useState(false);
    const previewDisclosureId = React.useId();

    const { track } = useAnalytics();
    const qrTrackedRef = React.useRef(false);

    const {
        mutate: shareEarnedBoost,
        isPending: isShareMutationPending,
        isError: mutationHasShareError,
    } = useShareBoostMutation();
    const isLinkLoading = isShareMutationPending || publishingClrAccess;
    const isShareError = mutationHasShareError || hasLinkGenerationError;

    const boostMetadata = getBoostMetadata(categoryType);
    const { IconComponent, CategoryImage, title: categoryTitle } = boostMetadata ?? {};

    const isBoost = boost && isBoostCredential(boost);
    const cred = boost && unwrapBoostCredential(boost);

    const displayType = cred?.display?.displayType;
    const isID =
        cred?.display?.displayType === 'id' || categoryType === BoostCategoryOptionsEnum.id;
    const isFamily = categoryType === BoostCategoryOptionsEnum.family;
    const title = isBoost ? boost?.boostCredential?.name : getCredentialName(boost);
    const dateValue = cred?.issuanceDate || cred?.validFrom;
    const issueDate = moment(dateValue).format('MM/D/YYYY');
    const subject = getCredentialSubject(cred);
    const credImg = getUrlFromImage(subject?.image ?? '');
    const credentialImage = cred && getImageUrlFromCredential(cred);
    const thumbImage = credentialImage || CategoryImage;
    const badgeThumbnail = credImg && credImg?.trim() !== '' ? credImg : thumbImage;
    const achievement = Array.isArray(subject?.achievement)
        ? subject.achievement[0]
        : subject?.achievement;
    const publicPreviewImage = [
        getUrlFromImage(cred?.image),
        getUrlFromImage(achievement?.image),
        getUrlFromImage(cred?.legacyAssertion?.image),
    ].find(image => {
        if (!image || image.length > 2048) return false;
        try {
            return new URL(image).protocol === 'https:';
        } catch {
            return false;
        }
    });
    const achievementType = cred?.credentialSubject?.achievement?.achievementType;
    const emoji = cred?.display?.emoji;

    let issueeName;
    let profileId;

    const issuerDid = typeof cred?.issuer === 'string' ? cred.issuer : cred?.issuer?.id;
    const isIssueeString =
        typeof cred?.credentialSubject?.id === 'string' ||
        cred?.credentialSubject?.id instanceof String;

    const isLCNetworkUrlIssuer = Boolean(
        issuerDid?.includes('did:web') && issuerDid?.includes(':users:')
    );

    const isLCNetworkUrlIssuee = isIssueeString
        ? cred?.credentialSubject?.id?.includes('did:web')
        : false;
    if (isLCNetworkUrlIssuer) {
        const regex = /(users:)(.*)/;
        profileId = issuerDid?.match(regex)?.[2];
    }

    const { data: profile, isLoading, isError } = useGetProfile(profileId);
    const {
        data: myProfile,
        isLoading: myProfileLoading,
        isError: myProfileError,
    } = useGetProfile();

    const issuerNameValue = isLCNetworkUrlIssuer
        ? profile?.displayName || (typeof cred?.issuer === 'object' ? cred.issuer.name : undefined)
        : getIssuerNameNonBoost(cred);
    const previewIssuerName = typeof issuerNameValue === 'string' ? issuerNameValue.trim() : '';
    const issuerName =
        previewIssuerName ||
        (isLCNetworkUrlIssuer
            ? isLoading
                ? m['common.loading']()
                : m['common.unknown']()
            : undefined);

    if (isLCNetworkUrlIssuee) {
        issueeName = myProfile
            ? myProfile?.displayName
            : myProfileLoading
              ? m['common.loading']()
              : m['common.unknown']();
    } else {
        issueeName = cred?.credentialSubject?.id;
    }

    const subjectProfileImageElement = myProfile ? (
        <ProfilePicture
            customContainerClass="flex justify-center items-center h-[100px] w-[100px] rounded-full overflow-hidden border-white border-solid border-2 text-white font-medium text-xl min-w-[100px] min-h-[100px]"
            customImageClass="flex justify-center items-center h-[100px] w-[100px] rounded-full overflow-hidden object-cover border-white border-solid border-2 min-w-[100px] min-h-[100px]"
        />
    ) : (
        <div className="flex flex-row items-center justify-center h-full w-full overflow-hidden bg-gray-50 text-emerald-700 font-semibold text-xl">
            {getEmojiFromDidString(cred?.credentialSubject?.id)}
        </div>
    );

    const generateShareLink = (publishPreview = includePublicPreview) => {
        if (publishPreview && !previewIssuerName) return;
        const credentialUri = boostUri ?? sharedCredentialId;

        setHasLinkGenerationError(false);
        setShareLink(undefined);
        setPublicPreviewReady(false);

        if (!credentialUri) {
            setHasLinkGenerationError(true);
            return;
        }

        shareEarnedBoost(
            {
                credential: boost,
                credentialUri,
                credentialId: sharedCredentialId,
                ...(publishPreview
                    ? {
                          publicPreview: {
                              name: (title?.trim() || 'Credential').slice(0, 160),
                              issuer: previewIssuerName.slice(0, 160),
                              ...(publicPreviewImage ? { image: publicPreviewImage } : {}),
                          },
                      }
                    : {}),
            },
            {
                async onSuccess(data) {
                    let generatedLink: string;
                    let endorsementsUnavailable = false;

                    try {
                        if (isEndorsementRequest) {
                            const url = new URL(data.link);
                            const uri = url.searchParams.get('uri');
                            const seed = url.searchParams.get('seed');
                            const pin = url.searchParams.get('pin');

                            if (!uri || !seed || !pin) {
                                throw new Error('Generated share link is incomplete');
                            }

                            const endorsementUrl = new URL('/', endorsementRequestBaseUrl);
                            const endorsementParams = new URLSearchParams(
                                createEndorsementShareLinkInfo({
                                    uri,
                                    seed,
                                    pin,
                                    credentialId: sharedCredentialId,
                                })
                            );
                            endorsementParams.set('endorsementRequest', 'true');
                            endorsementUrl.search = endorsementParams.toString();
                            generatedLink = endorsementUrl.toString();
                        } else {
                            generatedLink = data.link;
                            if (cred?.type?.includes('ClrCredential')) {
                                setPublishingClrAccess(true);
                                try {
                                    const address = new URL(generatedLink).searchParams;
                                    const uri = address.get('uri');
                                    const seed = address.get('seed');
                                    const pin = address.get('pin');
                                    if (!uri || !seed || !pin) {
                                        throw new Error('Generated CLR share is incomplete');
                                    }
                                    const wallet = await initWallet();
                                    const profile = await wallet.invoke.getProfile();
                                    if (
                                        !profile ||
                                        !('did' in profile) ||
                                        typeof profile.did !== 'string'
                                    ) {
                                        throw new Error('Unable to identify the CLR learner');
                                    }
                                    // Bind to the signed snapshot the recipient actually opens.
                                    const shared = await resolveSharedCredential(
                                        address.toString()
                                    );
                                    if (!shared) {
                                        throw new Error('Unable to open the generated CLR share');
                                    }
                                    await registerClrEndorsementShare(
                                        wallet,
                                        {
                                            share: { kind: 'legacy', id: uri },
                                            linkSecret: `${seed}${pin}`,
                                        },
                                        [shared],
                                        profile.did
                                    );
                                } catch {
                                    endorsementsUnavailable = true;
                                } finally {
                                    setPublishingClrAccess(false);
                                }
                            }
                        }
                        const previewReady =
                            publishPreview &&
                            Boolean(new URL(generatedLink).searchParams.get('preview'));
                        if (publishPreview && !previewReady) {
                            throw new Error('Generated public share link is incomplete');
                        }
                        setPublicPreviewReady(previewReady);
                    } catch {
                        setShareLink(undefined);
                        setHasLinkGenerationError(true);
                        return;
                    }

                    setShareLink(generatedLink);
                    if (endorsementsUnavailable) {
                        presentToast(m['toasts.boost.clrEndorsementsUnavailable'](), {
                            type: ToastTypeEnum.Error,
                            hasDismissButton: true,
                        });
                    }
                    track(AnalyticsEvents.GENERATE_SHARE_LINK, {
                        category: categoryType,
                        boostType: achievementType,
                        method: 'Earned Boost',
                    });
                },
            }
        );
    };

    useEffect(() => {
        generateShareLink();
    }, []);

    useEffect(() => {
        if (!shareLink || qrTrackedRef.current) return;

        qrTrackedRef.current = true;
        track(AnalyticsEvents.CREDENTIAL_QR_PRESENTED, {
            category: categoryType,
            credential_type: achievementType,
            surface: 'wallet',
        });
    }, [achievementType, categoryType, shareLink, track]);

    const copyBoostLinkToClipBoard = async () => {
        try {
            await Clipboard.write({
                string: shareLink,
            });
            presentToast(m['toasts.boost.shareLinkCopied'](), {
                hasDismissButton: true,
            });
            track(AnalyticsEvents.CREDENTIAL_SHARED, {
                category: categoryType,
                credential_type: achievementType,
                method: 'clipboard_copy',
                surface: 'wallet',
            });
        } catch (err) {
            presentToast(m['toasts.boost.shareLinkCopyFailed'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        }
    };

    const backgroundStyle = {
        backgroundColor: cred?.display?.backgroundColor,
        backgroundImage: cred?.display?.backgroundImage
            ? `linear-gradient(180deg, rgba(0,0,0,0.50) 0%, rgba(24,34,78,0.75) 0%), url(${cred?.display?.backgroundImage})`
            : undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundAttachment: 'fixed',
    };

    const linkedInCertificationUrl = shareLink
        ? buildLinkedInCertificationUrl({
              name: title || '',
              issuer: previewIssuerName,
              organizationId: profileId ? profile?.linkedInOrganizationId : undefined,
              issuedAt: dateValue,
              credentialId: cred?.id,
              credentialRecordUri,
              shareLink,
          })
        : undefined;

    if (compact) {
        return (
            <div className="relative shrink-0 rounded-[16px] border border-grayscale-200 bg-white p-3 pb-8 font-poppins">
                <div className="flex h-[50px] w-[50px] items-center justify-center">
                    {isShareError ? (
                        <div role="alert">
                            <span className="sr-only">
                                {m['toasts.boost.shareLinkGenerationFailed']()}
                            </span>
                            <button
                                type="button"
                                onClick={() => generateShareLink()}
                                title={m['toasts.boost.shareLinkGenerationFailed']()}
                                className="flex h-[50px] w-[50px] flex-col items-center justify-center rounded-[20px] text-red-700 hover:bg-red-50 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                            >
                                <AppIcon icon={alertCircleOutline} aria-hidden="true" />
                                <span className="text-[10px] font-medium leading-tight text-center">
                                    {m['common.tryAgain']()}
                                </span>
                            </button>
                        </div>
                    ) : isLinkLoading || !shareLink ? (
                        <AppSpinner
                            role="status"
                            aria-label={m['passport.resumeBuilder.shareLink.generatingLink']()}
                            name="crescent"
                            className="h-5 w-5 text-grayscale-600"
                        />
                    ) : (
                        <QRCodeSVG
                            role="img"
                            aria-label={`${m['common.share']()} QR code`}
                            value={shareLink}
                            size={50}
                        />
                    )}
                </div>
                <div className="absolute bottom-[5px] left-1/2 -translate-x-1/2">
                    <CredentialVerificationDisplay credential={cred} iconClassName="w-6 h-6" />
                </div>
            </div>
        );
    }

    return (
        <>
            <AppGrid
                className={`w-full max-w-[480px] px-[20px] ${customClassName} overflow-y-scroll pb-[50px] disable-scrollbars`}
            >
                <div
                    className="w-full bg-grayscale-900 flex flex-col items-center justify-center max-w-[600px] mt-4 rounded-[20px] border-solid border-white border-2 overflow-hidden"
                    style={backgroundStyle}
                >
                    <div className="w-full flex items-center justify-end ion-padding">
                        <div className="flex justify-between items-center w-full">
                            <div className="flex items-center">
                                {!isID && !onBackButtonClick && (
                                    <ProfilePicture
                                        customContainerClass="flex justify-center items-center h-[40px] w-[40px] rounded-full overflow-hidden border-white border-solid border-2 text-white font-medium text-xl min-w-[40px] min-h-[40px]"
                                        customImageClass="flex justify-center items-center h-[40px] w-[40px] rounded-full overflow-hidden object-cover border-white border-solid border-2 min-w-[40px] min-h-[40px]"
                                        customSize={120}
                                    />
                                )}
                                {onBackButtonClick && (
                                    <button
                                        type="button"
                                        aria-label={m['common.back']()}
                                        className="text-grayscale-50 p-0"
                                        onClick={onBackButtonClick}
                                    >
                                        <span aria-hidden="true">
                                            <LeftArrow className="h-[30px]" opacity="1" />
                                        </span>
                                    </button>
                                )}
                            </div>
                            <h1 className="font-poppins text-xl text-white">
                                {m['common.share']()}
                            </h1>
                            <button
                                type="button"
                                aria-label={m['common.close']()}
                                onClick={handleClose}
                            >
                                <span aria-hidden="true">
                                    <X className="text-white h-8 w-8" />
                                </span>
                            </button>
                        </div>
                    </div>
                    <div className="w-[85%] flex flex-col justify-center items-center relative mb-5 mt-5 bg-white rounded-[15px] py-4 px-2">
                        <div className="flex flex-col justify-center items-center w-full relative">
                            {isShareError && (
                                <div className="w-full p-4 font-poppins">
                                    <div
                                        role="alert"
                                        className="mb-5 p-3 bg-red-50 border border-red-100 rounded-2xl flex items-start gap-2.5"
                                    >
                                        <AppIcon
                                            icon={alertCircleOutline}
                                            aria-hidden="true"
                                            className="text-red-400 text-lg mt-0.5 shrink-0"
                                        />
                                        <span className="text-sm text-red-700 leading-relaxed">
                                            {m['toasts.boost.shareLinkGenerationFailed']()}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => generateShareLink()}
                                        className="w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                                    >
                                        {m['common.tryAgain']()}
                                    </button>
                                </div>
                            )}
                            {onShareWithOtherCredentials && !isEndorsementRequest && (
                                <button
                                    type="button"
                                    onClick={onShareWithOtherCredentials}
                                    className="w-full rounded-[20px] bg-grayscale-900! text-white! px-5 py-3 text-sm font-medium hover:opacity-90 transition-opacity"
                                >
                                    {m['shareLinks.shareWithOthers']()}
                                </button>
                            )}

                            {!isLinkLoading && shareLink && shareLink?.length > 0 && (
                                <div className="w-full h-full relative py-4 px-4">
                                    <QRCodeSVG
                                        role="img"
                                        aria-label={`${m['common.share']()} QR code`}
                                        className="h-full w-full"
                                        value={shareLink}
                                        bgColor="transparent"
                                    />
                                </div>
                            )}

                            {!isShareError && (isLinkLoading || !shareLink) && (
                                <div className="min-h-[300px] h-full w-full relative flex flex-col gap-3 items-center justify-center">
                                    <AppSpinner
                                        role="status"
                                        aria-label={m[
                                            'passport.resumeBuilder.shareLink.generatingLink'
                                        ]()}
                                        name="crescent"
                                        color="dark"
                                        className="scale-[1]"
                                    />
                                    <span className="font-poppins text-sm text-grayscale-600">
                                        {m['passport.resumeBuilder.shareLink.generatingLink']()}
                                    </span>
                                </div>
                            )}
                        </div>

                        {!isLinkLoading && shareLink && shareLink?.length > 0 && (
                            <div className="w-full min-w-0 flex flex-wrap items-center gap-3 px-4 py-3 rounded-2xl bg-grayscale-100">
                                <p
                                    dir="ltr"
                                    className="min-w-0 flex-1 basis-24 truncate text-left text-grayscale-700 font-medium text-sm rtl:text-right"
                                >
                                    {shareLink}
                                </p>

                                <button
                                    type="button"
                                    onClick={() => copyBoostLinkToClipBoard()}
                                    className="ms-auto flex max-w-full shrink-0 items-center justify-end text-grayscale-700"
                                >
                                    {m['credentialShare.copyLink']()}
                                </button>
                            </div>
                        )}

                        {!isEndorsementRequest && !compact && (
                            <div className="w-full px-4 py-3 font-poppins">
                                <p
                                    id={previewDisclosureId}
                                    className="text-xs text-grayscale-600 leading-relaxed mb-3"
                                >
                                    {publicPreviewReady && !isLinkLoading
                                        ? m['credentialShare.publicPreviewPersistent']()
                                        : m['credentialShare.publicPreviewPrivate']()}
                                </p>
                                {!isLoading && !previewIssuerName && (
                                    <p
                                        role="status"
                                        className="mb-3 text-xs text-grayscale-600 leading-relaxed"
                                    >
                                        {m['credentialShare.issuerUnavailable']()}
                                    </p>
                                )}
                                {!includePublicPreview && (
                                    <button
                                        type="button"
                                        disabled={isLinkLoading || !shareLink || !previewIssuerName}
                                        onClick={() => {
                                            setIncludePublicPreview(true);
                                            generateShareLink(true);
                                        }}
                                        className="w-full py-3 px-4 rounded-[20px] border border-grayscale-300 text-grayscale-700 text-sm font-medium hover:bg-grayscale-10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        {m['credentialShare.enablePreview']()}
                                    </button>
                                )}
                                {includePublicPreview && isLinkLoading && (
                                    <span
                                        role="status"
                                        className="flex items-center justify-center gap-2 text-sm text-grayscale-600"
                                    >
                                        <AppSpinner name="crescent" className="w-4 h-4" />
                                        {m['credentialShare.publishingPreview']()}
                                    </span>
                                )}
                            </div>
                        )}

                        {!isLinkLoading &&
                        shareLink &&
                        shareLink.length > 0 &&
                        !hideLinkedIn &&
                        !(Boolean(profileId) && isLoading) ? (
                            <div className="w-full bg-white px-4 py-3">
                                <a
                                    href={linkedInCertificationUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() =>
                                        track(AnalyticsEvents.CREDENTIAL_SHARED, {
                                            category: categoryType,
                                            credential_type: achievementType,
                                            method: 'linkedin',
                                            surface: 'wallet',
                                        })
                                    }
                                    className="group flex items-center justify-center w-full py-3 px-4 rounded-[20px] border border-grayscale-300 text-grayscale-700 font-medium text-sm hover:bg-grayscale-10 transition-colors"
                                >
                                    <svg
                                        aria-hidden="true"
                                        className="w-5 h-5 mr-2 fill-current"
                                        viewBox="0 0 24 24"
                                        xmlns="http://www.w3.org/2000/svg"
                                    >
                                        <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
                                    </svg>
                                    {m['credentialShare.addToLinkedIn']()}
                                </a>
                                {!isEndorsementRequest &&
                                    (publicPreviewReady ? (
                                        <a
                                            href={buildLinkedInPostUrl(shareLink)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="mt-3 flex items-center justify-center w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity"
                                        >
                                            {m['credentialShare.postToLinkedIn']()}
                                        </a>
                                    ) : (
                                        <button
                                            type="button"
                                            disabled
                                            aria-describedby={previewDisclosureId}
                                            className="mt-3 flex items-center justify-center w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm opacity-40 cursor-not-allowed"
                                        >
                                            {m['credentialShare.postToLinkedIn']()}
                                        </button>
                                    ))}
                            </div>
                        ) : (
                            <div className={hideLinkedIn ? 'hidden' : 'w-full bg-white px-4 py-3'}>
                                <button
                                    type="button"
                                    disabled
                                    className="flex items-center justify-center w-full bg-grayscale-100 text-grayscale-400 font-semibold py-2 px-4 rounded-full border-2 border-grayscale-200 cursor-not-allowed"
                                >
                                    <svg
                                        aria-hidden="true"
                                        className="w-5 h-5 mr-2 fill-grayscale-400"
                                        viewBox="0 0 24 24"
                                        xmlns="http://www.w3.org/2000/svg"
                                    >
                                        <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
                                    </svg>
                                    {m['credentialShare.addToLinkedIn']()}
                                </button>
                            </div>
                        )}
                    </div>

                    <div className="w-full flex items-center justify-center">
                        <p className="text-white font-medium text-lg mb-4 flex items-center justify-center w-full">
                            <span aria-hidden="true">
                                <IconComponent className="mr-1 h-[24px] w-[25px]" />
                            </span>{' '}
                            Verified {categoryTitle ?? 'Achievement'}
                        </p>
                    </div>

                    <div className="w-full relative mb-[-20px]">
                        <img
                            src={IDSleeve}
                            alt=""
                            className="w-full object-cover absolute top-0 left-0 blur-[1px]"
                        />

                        <img src={IDSleeve} alt="" className="w-full object-cover" />

                        <div className="absolute top-0 left-[50%] translate-x-[-50%]">
                            {isID && subjectProfileImageElement}

                            {!isID && !isFamily && (
                                <CredentialBadgeNew
                                    achievementType={achievementType}
                                    fallbackCircleText={title}
                                    boostType={categoryType as BoostCategoryOptionsEnum}
                                    badgeThumbnail={badgeThumbnail}
                                    badgeContainerCustomClass="mt-0 mb-[8px]"
                                    badgeCircleCustomClass="w-[116px] h-[116px] shadow-3xl mt-1"
                                    badgeRibbonContainerCustomClass="left-[38%] bottom-[-20%]"
                                    badgeRibbonCustomClass="w-[26px]"
                                    badgeRibbonIconCustomClass="w-[90%] mt-[4px]"
                                    credential={cred}
                                    displayType={displayType}
                                />
                            )}
                        </div>
                        {isFamily && (
                            <div className="absolute top-[-50px] left-[50%] translate-x-[-50%] w-full">
                                <div className="w-full">
                                    <FamilyCrest
                                        ribbonClassName="bottom-[45px]!"
                                        containerClassName="z-9999"
                                        imageClassName="w-[90px]"
                                        familyName={title}
                                        thumbnail={badgeThumbnail}
                                        showMinified
                                        showSleeve={false}
                                        showEmoji={emoji?.unified}
                                        emoji={emoji}
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="bg-white pt-4 w-full mt-4">
                        <p className="w-full text-grayscale-900 font-normal text-lg px-4 pb-2 text-center">
                            {title}
                        </p>
                        <p className="w-full text-grayscale-900 font-normal text-sm px-4 text-center">
                            Issued to {truncateWithEllipsis(issueeName ?? '', 25)}
                        </p>
                        <p className="w-full text-grayscale-900 font-normal text-sm px-4 text-center">
                            by {truncateWithEllipsis(issuerName ?? '', 25)}{' '}
                            {issueDate && <span>{issueDate}</span>}
                        </p>
                    </div>

                    <div className="bg-white w-full flex items-center justify-center pt-4 pb-2">
                        <div className="bg-grayscale-300 h-[1px] w-[90%]" />
                    </div>

                    <div className="w-full flex items-center justify-center bg-white pb-2">
                        <CredentialVerificationDisplay credential={cred} showText />
                    </div>
                </div>
            </AppGrid>
        </>
    );
};

export default ShareBoostLink;
