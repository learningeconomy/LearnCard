import React, { useEffect, useState } from 'react';
import { SwiperDefaults } from 'learn-card-base/swiper/swiperDefaults';
import { Swiper, SwiperSlide } from 'swiper/react';
import type { Swiper as SwiperInterface } from 'swiper/types';
import { Keyboard, Navigation, Pagination, Scrollbar } from 'swiper/modules';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';

import { useTheme } from '../../theme/hooks/useTheme';
import { ColorSetEnum } from '../../theme/colors/index';

import firstStartupStore from 'learn-card-base/stores/firstStartupStore';
import { useBrandingConfig } from 'learn-card-base/config/TenantConfigProvider';
import { useTenantBrandingAssets } from '../../config/brandingAssets';

import SlimCaretRight from '../svgs/SlimCaretRight';
import './IntroSlides.scss';
import 'swiper/css';
import 'swiper/css/keyboard';
import 'swiper/css/pagination';
import 'swiper/css/scrollbar';
import 'learn-card-base/swiper/swiper-defaults.css';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';

const IntroSlides: React.FC = () => {
    const { getColorSet } = useTheme();
    const {
        firstSlideBackground,
        secondSlideBackground,
        thirdSlideBackground,
        pagination: paginationColors,
    } = getColorSet(ColorSetEnum.introSlides);

    // ref storing swiper instance
    const [slidesRef, setSlidesRef] = useState<SwiperInterface>();
    const [activeSlideIndex, setActiveSlideIndex] = useState(0);

    const paginationStyles = `
        .intro-slides-pagination .swiper-pagination-bullet {
            background-color: ${paginationColors.secondary};
            opacity: 0.5;
        }
        .intro-slides-pagination .swiper-pagination-bullet-active {
            background-color: ${
                activeSlideIndex === 0 || activeSlideIndex === 3
                    ? 'white'
                    : paginationColors.primary
            } !important;
            opacity: 1;
        }
        .intro-slides-pagination {
            display: flex;
            justify-content: center;
            align-items: center;
            width: 100%;
        }
    `;

    const pagination = {
        el: '.swiper-pagination',
        clickable: true,
    };

    const slideReachEnd = () => {
        slidesRef?.disable();
        setTimeout(() => {
            firstStartupStore.set.introSlidesCompleted(true);
        }, 1500);
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
    const handleSlideChange = (swiper: any) => {
        setActiveSlideIndex(swiper.activeIndex);
    };

    const handlePrevSlide = () => {
        slidesRef?.slidePrev();
    };

    const handleNextSlide = () => {
        slidesRef?.slideNext();
    };

    const isNativePlatform = Capacitor?.isNativePlatform();

    // The intro renders before AppRouter, which normally dismisses the native splash.
    useEffect(() => {
        if (isNativePlatform && slidesRef) {
            SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => undefined);
        }
    }, [isNativePlatform, slidesRef]);

    //! hot fix - colors are not being applied correctly
    const firstSlideBackgroundClass = `${firstSlideBackground}`;
    const secondSlideBackgroundClass = `${secondSlideBackground}`;
    const thirdSlideBackgroundClass = `${thirdSlideBackground}`;

    return (
        <>
            <style>{paginationStyles}</style>
            <AppPage>
                <AppContent fullscreen>
                    <div style={{ position: 'relative', height: '100%' }}>
                        <Swiper
                            modules={[Keyboard, Pagination, Scrollbar, SwiperDefaults, Navigation]}
                            keyboard={true}
                            pagination={pagination}
                            grabCursor={true}
                            scrollbar={true}
                            className={'h-full'}
                            onReachEnd={() => slideReachEnd()}
                            onSwiper={swiper => setSlidesRef(swiper)}
                            onSlideChange={handleSlideChange}
                        >
                            <SwiperSlide className={firstSlideBackgroundClass}>
                                <LearnCardSlide1
                                    handlePrevSlide={handlePrevSlide}
                                    handleNextSlide={handleNextSlide}
                                    showDesktopNav={!isNativePlatform}
                                />
                            </SwiperSlide>
                            <SwiperSlide className={secondSlideBackgroundClass}>
                                <LearnCardSlide2
                                    handlePrevSlide={handlePrevSlide}
                                    handleNextSlide={handleNextSlide}
                                    showDesktopNav={!isNativePlatform}
                                />
                            </SwiperSlide>
                            <SwiperSlide className={thirdSlideBackgroundClass}>
                                <LearnCardSlide3
                                    handlePrevSlide={handlePrevSlide}
                                    handleNextSlide={handleNextSlide}
                                    showDesktopNav={!isNativePlatform}
                                />
                            </SwiperSlide>
                            <SwiperSlide className={firstSlideBackgroundClass}>
                                <LearnCardSlide4
                                    handlePrevSlide={handlePrevSlide}
                                    handleNextSlide={handleNextSlide}
                                    showDesktopNav={!isNativePlatform}
                                />
                            </SwiperSlide>
                        </Swiper>
                    </div>
                    <div className="swiper-pagination intro-slides-pagination"></div>
                </AppContent>
            </AppPage>
        </>
    );
};

export default IntroSlides;

type LearnCardSlideProps = {
    handlePrevSlide: () => void;
    handleNextSlide: () => void;
    showDesktopNav?: boolean;
};

type LearnCardDesktopNavProps = {
    handlePrevSlide: () => void;
    handleNextSlide: () => void;
    disablePrev?: boolean;
    disableNext?: boolean;
};

const LearnCardSlideDesktopNav: React.FC<LearnCardDesktopNavProps> = ({
    handlePrevSlide,
    handleNextSlide,
    disablePrev,
    disableNext,
}) => {
    const prevButtonStateClass = disablePrev ? 'opacity-30' : 'opacity-100';
    const nextButtonStateClass = disableNext ? 'opacity-30' : 'opacity-100';

    return (
        <>
            <button
                className="bg-white rounded-l-full px-[10px] py-[5px]"
                onClick={() => handlePrevSlide()}
            >
                <SlimCaretRight className={`${prevButtonStateClass} rotate-180`} />
            </button>
            <button
                className="bg-white rounded-r-full px-[10px] py-[5px]"
                onClick={() => handleNextSlide()}
            >
                <SlimCaretRight className={nextButtonStateClass} />
            </button>
        </>
    );
};

const LearnCardSlide1: React.FC<LearnCardSlideProps> = ({
    handleNextSlide,
    handlePrevSlide,
    showDesktopNav,
}) => {
    const { getColorSet } = useTheme();
    const { textColors } = getColorSet(ColorSetEnum.introSlides);

    return (
        <>
            <section className="base-gradient flex flex-col items-center justify-center">
                <img src={useTenantBrandingAssets().textLogo} alt="Logo" className="mt-4" />
            </section>
            <section className="absolute bottom-[50px]">
                {showDesktopNav && (
                    <LearnCardSlideDesktopNav
                        disablePrev
                        handleNextSlide={handleNextSlide}
                        handlePrevSlide={handlePrevSlide}
                    />
                )}
                {!showDesktopNav && (
                    <p
                        id="intro-swipe-to-continue"
                        className={`font-montserrat px-[15px] py-[8px] text-${textColors.secondary}`}
                    >
                        Swipe to continue
                    </p>
                )}
            </section>
        </>
    );
};

const LearnCardSlide2: React.FC<LearnCardSlideProps> = ({
    handleNextSlide,
    handlePrevSlide,
    showDesktopNav,
}) => {
    const { getColorSet } = useTheme();
    const { textColors } = getColorSet(ColorSetEnum.introSlides);

    return (
        <>
            <section className="font-medium font-rubik flex flex-col items-center justify-center blue-gradient">
                <h1
                    id="intro-boosts-heading"
                    className={`text-3xl font-normal font-poppins mt-[10px] px-[10px] text-${textColors.primary}`}
                >
                    Earn & Send Boosts
                </h1>
                <p
                    className={`text-small font-montserrat mt-[15px] px-[20px] text-${textColors.primary}`}
                >
                    Boosts help to recognize skills, talents, participation and contributions.
                </p>
            </section>
            <section className="absolute bottom-[50px]">
                {showDesktopNav && (
                    <LearnCardSlideDesktopNav
                        handleNextSlide={handleNextSlide}
                        handlePrevSlide={handlePrevSlide}
                    />
                )}
                {!showDesktopNav && (
                    <p className={`font-montserrat px-[15px] py-[8px] text-${textColors.primary}`}>
                        Swipe to continue
                    </p>
                )}
            </section>
        </>
    );
};

const LearnCardSlide3: React.FC<LearnCardSlideProps> = ({
    handleNextSlide,
    handlePrevSlide,
    showDesktopNav,
}) => {
    const { getColorSet } = useTheme();
    const brandingConfig = useBrandingConfig();
    const { textColors } = getColorSet(ColorSetEnum.introSlides);
    const heading = `You Own Your ${brandingConfig.name}`;

    return (
        <>
            <section className="font-medium font-rubik flex flex-col items-center justify-center green-gradient">
                <h1
                    id="intro-ownership-heading"
                    aria-label={heading}
                    className={`text-3xl font-normal font-poppins mt-[10px] text-${textColors.primary}`}
                >
                    {heading}
                </h1>
                <p
                    className={`text-small font-montserrat mt-[15px] px-[20px] text-${textColors.primary}`}
                >
                    {brandingConfig?.name} is your lifelong learning and work portfolio. You own
                    your data and decide how to share it.
                </p>
            </section>
            <section className="absolute bottom-[50px]">
                {showDesktopNav && (
                    <LearnCardSlideDesktopNav
                        handleNextSlide={handleNextSlide}
                        handlePrevSlide={handlePrevSlide}
                    />
                )}
                {!showDesktopNav && (
                    <p className={`font-montserrat px-[15px] py-[8px] text-${textColors.primary}`}>
                        Swipe to continue
                    </p>
                )}
            </section>
        </>
    );
};

const LearnCardSlide4: React.FC<LearnCardSlideProps> = ({ handleNextSlide, handlePrevSlide }) => {
    return (
        <>
            <section className="font-medium font-rubik flex flex-col items-center justify-center base-gradient">
                <img src={useTenantBrandingAssets().textLogo} alt="Logo" className="mt-4" />
                <AppSpinner name="crescent" color="light" className="scale-[1.75] mt-8" />
            </section>
        </>
    );
};
