import React, { useEffect, useRef, useState } from 'react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Navigation } from 'swiper/modules';
import type { Swiper as SwiperInstance } from 'swiper';
import { getLogger } from 'learn-card-base';
const log = getLogger('boost-media-preview');

import MediaLoader from './helpers/MediaLoader';
import SpilledCup from 'learn-card-base/svgs/SpilledCup';
import SlimCaretLeft from '../../../svgs/SlimCaretLeft';
import BoostDetailsSideBar from './BoostDetailsSideBar';
import SlimCaretRight from '../../../svgs/SlimCaretRight';
import MediaCollapseButton from './helpers/MediaCollapseButton';
import BoostFooterLayout from '../../../accessibility/AccessibleBoostFooterLayout';

import {
    useModal,
    useDeviceTypeByWidth,
    getVideoMetadata,
    BoostCategoryOptionsEnum,
    DisplayTypeEnum,
} from 'learn-card-base';
import { VC, VerificationItem } from '@learncard/types';
import { VideoMetadata } from 'learn-card-base';
import { canEmbedVideoIframe, ExternalVideoFallback, getExternalVideoUrl } from '@learncard/react';
import {
    getCredentialName,
    getExistingAttachmentsOrEvidence,
} from 'learn-card-base/helpers/credentialHelpers';
import { getAttachmentSource } from 'learn-card-base/helpers/attachment.helpers';
import { getFilestackPreviewUrl } from 'learn-card-base/filestack/images/images.helpers';
import { resolvePdfDocumentResource } from '../../../../pages/ids/view-id/IdDetails/helpers/pdfDocumentResource.helpers';
import * as m from '../../../../paraglide/messages.js';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';

export const BoostMediaPreview: React.FC<{
    credential: VC;
    endorsementCredential?: VC;
    shareCredentialUri?: string;
    openDetailsSideModal: () => void;
    handleShareBoost: () => void;
    onDotsClick: () => void;
    verifications: VerificationItem[];
    verificationCredential?: VC;
    handleCloseModal?: () => void;
}> = ({
    credential,
    endorsementCredential,
    shareCredentialUri,
    openDetailsSideModal,
    handleShareBoost,
    onDotsClick,
    verifications,
    verificationCredential,
    handleCloseModal,
}) => {
    const { closeModal } = useModal();
    const { isMobile } = useDeviceTypeByWidth();
    const swiperRef = useRef<SwiperInstance | null>(null);
    const [currentSlide, setCurrentSlide] = useState(0);

    const [videoMetaData, setVideoMetaData] = useState<VideoMetadata | null>(null);
    const [documentUrl, setDocumentUrl] = useState<string | null>(null);
    const [isMediaLoading, setIsMediaLoading] = useState<boolean>(false);
    const [isMediaError, setIsMediaError] = useState<boolean>(false);

    const [isFullScreen, setIsFullScreen] = useState<boolean>(false);

    const rawArtifact = (credential as VC & { rawArtifact?: unknown }).rawArtifact;
    const attachments = getExistingAttachmentsOrEvidence(
        credential?.attachments || [],
        credential?.evidence || [],
        rawArtifact
    ).map(item => ({ ...item, url: getAttachmentSource(item) }));
    const attachment = attachments?.[0];

    useEffect(() => {
        const onKeydown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsFullScreen(false);
        };

        window.addEventListener('keydown', onKeydown);
        return () => window.removeEventListener('keydown', onKeydown);
    }, []);

    const handleGetVideoMetadata = async () => {
        try {
            setIsMediaLoading(true);
            const metadata = await getVideoMetadata(attachment?.url || '');
            setVideoMetaData(metadata);
        } catch (error) {
            log.error('Failed to get video metadata:', error);
        } finally {
            setIsMediaLoading(false);
        }
    };

    useEffect(() => {
        if (attachment?.type !== 'video') return;

        handleGetVideoMetadata();
    }, [attachment?.type, attachment?.url]);

    useEffect(() => {
        if (attachment?.type !== 'document') {
            setDocumentUrl(null);
            return;
        }

        const source = attachment.url;
        if (!source) {
            setDocumentUrl(null);
            return;
        }

        let active = true;
        let revokeDocumentUrl: (() => void) | undefined;

        setDocumentUrl(null);
        setIsMediaLoading(true);

        const resolveDocumentUrl = async (): Promise<void> => {
            try {
                const resolvedPdf = await resolvePdfDocumentResource(
                    source,
                    attachment.fileName || attachment.title
                );
                const nextDocumentUrl =
                    resolvedPdf?.resource.previewUrl ?? getFilestackPreviewUrl(source);

                revokeDocumentUrl = resolvedPdf?.resource.revokeUrls;

                if (active) {
                    setDocumentUrl(nextDocumentUrl);
                } else {
                    revokeDocumentUrl?.();
                }
            } catch (error) {
                log.error('Failed to get document metadata:', error);
            } finally {
                if (active) setIsMediaLoading(false);
            }
        };

        void resolveDocumentUrl();

        return () => {
            active = false;
            revokeDocumentUrl?.();
        };
    }, [attachment?.fileName, attachment?.title, attachment?.type, attachment?.url]);

    let mediaContent = null;
    // Video that has to open in an external browser — there is nothing inline to
    // expand, so the full-screen control is suppressed for it below.
    let playsExternally = false;

    if (attachment?.type === 'document') {
        if (isMediaLoading) {
            mediaContent = <MediaLoader text="Document" />;
        } else if (documentUrl) {
            mediaContent = (
                <>
                    <iframe
                        title={attachment.title || attachment.fileName || 'Credential document'}
                        src={documentUrl}
                        style={{
                            width: '100%',
                            height: '100vh',
                            border: 'none',
                            backgroundColor: '#353E64',
                            zIndex: isMobile ? -1 : 0, // ! work around for mobile
                            position: 'relative',
                        }}
                        onError={() => {
                            setIsMediaError(true);
                        }}
                        allowFullScreen
                    />
                </>
            );
        }
    }

    if (attachment?.type === 'video') {
        const embedUrl = videoMetaData?.embedUrl;
        const iframeSrc = embedUrl
            ? `${embedUrl}${embedUrl.includes('?') ? '&' : '?'}autoplay=1`
            : null;

        if (isMediaLoading) {
            mediaContent = <MediaLoader text="Video" />;
        } else if (iframeSrc && !canEmbedVideoIframe(videoMetaData?.type)) {
            playsExternally = true;
            mediaContent = (
                <div style={{ width: '100%', height: '100vh', backgroundColor: '#353E64' }}>
                    <ExternalVideoFallback
                        url={getExternalVideoUrl(videoMetaData, attachment?.url ?? '')}
                        thumbnailUrl={videoMetaData?.thumbnailUrl}
                    />
                </div>
            );
        } else if (iframeSrc) {
            mediaContent = (
                <>
                    <iframe
                        src={iframeSrc}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        title="YouTube video player"
                        onError={() => {
                            setIsMediaError(true);
                        }}
                        style={{
                            width: '100%',
                            height: '100vh',
                            border: 'none',
                            backgroundColor: '#353E64',
                            zIndex: isMobile ? -1 : 0, // ! work around for mobile
                            position: 'relative',
                        }}
                    />
                </>
            );
        }
    }

    if (attachment?.type === 'photo') {
        if (attachments?.length > 0) {
            const totalSlides = attachments.length;
            const isFirstSlide = currentSlide === 0;
            const isLastSlide = currentSlide === totalSlides - 1;

            mediaContent = (
                <>
                    <Swiper
                        modules={[Navigation]}
                        spaceBetween={10}
                        slidesPerView={1}
                        onSwiper={swiper => {
                            swiperRef.current = swiper;
                        }}
                        onSlideChange={swiper => {
                            setCurrentSlide(swiper.activeIndex);
                        }}
                        className="w-full h-screen"
                    >
                        {attachments.map((img, index) => (
                            <SwiperSlide key={index}>
                                <img
                                    src={img.url}
                                    alt={
                                        img.title ||
                                        img.fileName ||
                                        `Credential attachment ${index + 1}`
                                    }
                                    className="object-contain w-full h-full"
                                />
                            </SwiperSlide>
                        ))}
                    </Swiper>

                    {!isFirstSlide && (
                        <button
                            type="button"
                            aria-label="Previous image"
                            onClick={() => swiperRef.current?.slidePrev()}
                            className="absolute top-1/2 left-4 transform -translate-y-1/2 bg-white text-black p-2 rounded-full z-20 shadow-md hover:bg-gray-200 opacity-50"
                        >
                            <span aria-hidden="true">
                                <SlimCaretLeft className="w-5 h-auto" />
                            </span>
                        </button>
                    )}

                    {!isLastSlide && (
                        <button
                            type="button"
                            aria-label="Next image"
                            onClick={() => swiperRef.current?.slideNext()}
                            className="absolute top-1/2 right-4 transform -translate-y-1/2 bg-white text-black p-2 rounded-full z-20 shadow-md hover:bg-gray-200 opacity-50"
                        >
                            <span aria-hidden="true">
                                <SlimCaretRight className="w-5 h-auto" />
                            </span>
                        </button>
                    )}
                </>
            );
        }
    }

    if (isMediaError) {
        mediaContent = (
            <div className="h-full flex flex-col items-center justify-center text-center p-4 bg-white">
                <SpilledCup />
                <h1 className="text-[17px] text-black font-poppins">Something went wrong.</h1>
            </div>
        );
    }

    const footerProps = !isFullScreen
        ? {
              showFullScreen: !playsExternally,
              handleFullScreen: () => setIsFullScreen(true),
              showShareButton: false,
              handleClose: () => {
                  if (handleCloseModal) handleCloseModal();
                  closeModal();
              },
              handleDetails: isMobile ? () => openDetailsSideModal() : undefined,
              handleShare: handleShareBoost,
              handleDotMenu: onDotsClick,
              useFullCloseButton: !isMobile || !handleShareBoost,
          }
        : undefined;

    return (
        <AppPage className="grayscale-800 h-full">
            <h1 className="sr-only">
                {getCredentialName(credential) || m['claim.modal.credentialFallback']()}
            </h1>
            <BoostFooterLayout contentOwnsScroll footerClassName="z-50" footerProps={footerProps}>
                {isMobile ? (
                    <AppContent fullscreen className="h-full">
                        {mediaContent}
                    </AppContent>
                ) : (
                    <section className="grayscale-800 h-full flex flex-row overflow-hidden">
                        <div className="flex-1 h-full overflow-hidden relative">{mediaContent}</div>
                        {!isFullScreen && (
                            <BoostDetailsSideBar
                                credential={credential}
                                endorsementCredential={endorsementCredential}
                                shareCredentialUri={shareCredentialUri}
                                categoryType={BoostCategoryOptionsEnum.accomplishment}
                                verificationItems={verifications}
                                verificationCredential={verificationCredential}
                                renderMethodCredential={credential}
                                displayType={DisplayTypeEnum.Media}
                            />
                        )}
                        {isFullScreen && (
                            <MediaCollapseButton onClick={() => setIsFullScreen(false)} />
                        )}
                    </section>
                )}

                {isMobile && isFullScreen && (
                    <MediaCollapseButton onClick={() => setIsFullScreen(false)} />
                )}
            </BoostFooterLayout>
        </AppPage>
    );
};

export default BoostMediaPreview;
