import React from 'react';
import { act, render } from '@testing-library/react';
import type { SwiperProps } from 'swiper/react';
import type { Swiper } from 'swiper/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    hideSplash: vi.fn().mockResolvedValue(undefined),
    native: false,
    onSwiper: undefined as SwiperProps['onSwiper'],
}));

vi.mock('@capacitor/core', () => ({
    Capacitor: { isNativePlatform: () => mocks.native },
}));

vi.mock('@capacitor/splash-screen', () => ({
    SplashScreen: { hide: mocks.hideSplash },
}));

vi.mock('learn-card-base/stores/firstStartupStore', () => ({
    default: { set: { introSlidesCompleted: vi.fn() } },
}));

vi.mock('swiper/react', () => ({
    Swiper: ({ onSwiper }: SwiperProps) => {
        mocks.onSwiper = onSwiper;
        return null;
    },
    SwiperSlide: () => null,
}));

vi.mock('../../theme/hooks/useTheme', () => ({
    useTheme: () => ({
        getColorSet: () => ({ pagination: { primary: '#000', secondary: '#fff' } }),
    }),
}));

import IntroSlides from './IntroSlides';

function signalSwiperReady() {
    const onSwiper = mocks.onSwiper;
    expect(onSwiper).toBeTypeOf('function');
    act(() => onSwiper?.({ initialized: true } as Swiper));
}

describe('IntroSlides splash handoff', () => {
    beforeEach(() => {
        mocks.hideSplash.mockClear();
        mocks.native = false;
        mocks.onSwiper = undefined;
    });

    it('keeps the native splash until Swiper is ready', () => {
        mocks.native = true;

        render(<IntroSlides />);
        expect(mocks.hideSplash).not.toHaveBeenCalled();

        signalSwiperReady();
        expect(mocks.hideSplash).toHaveBeenCalledExactlyOnceWith({ fadeOutDuration: 200 });
    });

    it('does not call the native splash plugin on the web', () => {
        render(<IntroSlides />);
        signalSwiperReady();

        expect(mocks.hideSplash).not.toHaveBeenCalled();
    });
});
