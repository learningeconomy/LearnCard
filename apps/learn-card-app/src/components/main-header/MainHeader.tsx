import React from 'react';
import { useLocation, useNavigate } from 'react-router';
import * as m from '../../paraglide/messages.js';

import { AppCol, AppGrid, AppRow } from 'learn-card-base/ui/layout';
import { AppMenuToggle } from 'learn-card-base/ui/app-shell/AppMenuToggle';
import HeaderBranding from '../headerBranding/HeaderBranding';

import Burger from '../svgs/Burger';
import LeftArrow from 'learn-card-base/svgs/LeftArrow';
import ProfileAlertsIsland from './ProfileAlertsIsland';
import MainSubHeader from '../main-subheader/MainSubHeader';

import { SubheaderTypeEnum } from '../main-subheader/MainSubHeader.types';
import { resolveShowBackButton } from './headerConfig';
import {
    BrandingEnum,
    getHeaderBrandingColor,
} from 'learn-card-base/components/headerBranding/headerBrandingHelpers';

import { getStatusBarColor } from 'learn-card-base/helpers/statusBarHelpers';

import { CredentialCategoryEnum, useIsLoggedIn } from 'learn-card-base';
import loadingStore from '../../stores/loadingStore';
import { useAuthSettled } from '../../providers/useAuthSettled';

import useTheme from '../../theme/hooks/useTheme';
import { AppHeader, AppToolbar } from 'learn-card-base/ui/chrome';
import { AppProgressBar } from 'learn-card-base/ui/feedback/AppProgressBar';

type MainHeaderProps = {
    category?: CredentialCategoryEnum;
    branding?: BrandingEnum;
    customClassName?: string;
    style?: React.CSSProperties;
    children?: React.ReactNode;
    showBackButton?: boolean;
    subheaderType?: SubheaderTypeEnum;
    customHeaderClass?: string;
    showSideMenuButton?: boolean;
    plusButtonOverride?: React.ReactNode;
    curvedBg?: boolean;
    isBoostsEmpty?: boolean;
    hidePlusBtn?: boolean;
    count?: number;
    countLoading?: boolean;
    notificationColorOverride?: string;
};

export const MainHeader: React.FC<MainHeaderProps> = ({
    category,
    customClassName,
    style,
    children = null,
    subheaderType,
    showBackButton,
    branding = BrandingEnum.learncard,
    customHeaderClass,
    showSideMenuButton = false,
    plusButtonOverride,
    curvedBg = true,
    isBoostsEmpty,
    hidePlusBtn = false,
    count,
    countLoading,
    notificationColorOverride,
}) => {
    const { getThemedCategoryColors } = useTheme();
    const colors = getThemedCategoryColors(category as CredentialCategoryEnum);

    const { backgroundPrimaryColor, statusBarColor: themedStatusBarColor } = colors;

    // Pages that render before auth settles (routing/authGate) see the persisted login flag first.
    // The account controls (alerts, profile, side menu) read the wallet, so they wait until the
    // restored session is known instead of starting wallet init alongside it.
    const authSettled = useAuthSettled();
    const showAccountControls = useIsLoggedIn() && authSettled;
    const location = useLocation();
    const navigate = useNavigate();

    // Back button defaults ON for non-top-level routes (LC-1921); an explicit
    // prop still wins. Keeps deep pages consistent without per-page wiring.
    const resolvedShowBackButton = resolveShowBackButton(location.pathname, showBackButton);

    const isLoading = loadingStore.use.loading();

    let subheader: React.ReactNode | null = null;
    if (subheaderType && subheaderType !== 'default') {
        subheader = (
            <MainSubHeader
                category={category}
                subheaderType={subheaderType}
                plusButtonOverride={plusButtonOverride}
                hidePlusBtn={hidePlusBtn}
                count={count}
                countLoading={countLoading}
            />
        );
    }

    const statusBarColor = themedStatusBarColor ?? getStatusBarColor(location.pathname);
    const headerColors =
        colors?.headerBrandingTextColor || getHeaderBrandingColor(branding, location.pathname);

    // eslint-disable-next-line no-useless-assignment -- existing dead initial value; removing it touches control flow, out of scope here
    let mainHeaderBranding: React.ReactElement | null = null;

    mainHeaderBranding = (
        <HeaderBranding
            category={category}
            branding={branding}
            className={`main-header-branding ${customHeaderClass}`}
        />
    );

    return (
        <AppHeader className="learn-card-header ion-no-border relative">
            <AppProgressBar
                type="indeterminate"
                aria-label={m['common.loading']()}
                aria-hidden={!isLoading}
                className={`absolute top-0 z-9999 transition-opacity ${
                    isLoading ? 'opacity-100' : 'opacity-0'
                }`}
            />
            <AppToolbar
                className="ion-no-border"
                color={statusBarColor}
                // A page can override the toolbar background via a `--background`
                // in its `style` prop (e.g. 'transparent' so content shows through);
                // otherwise the themed status-bar color is used.
                style={
                    style && '--background' in style
                        ? ({
                              '--background': (style as Record<string, string>)['--background'],
                          } as React.CSSProperties)
                        : undefined
                }
            >
                <AppGrid className={`${customClassName} ${backgroundPrimaryColor}`} style={style}>
                    <AppRow>
                        <AppCol size="2" className="flex justify-start items-center">
                            {resolvedShowBackButton && (
                                <button
                                    aria-label="Go back"
                                    className="p-0 mr-[10px] main-header-back-button"
                                    onClick={() => {
                                        navigate(-1);
                                    }}
                                >
                                    <LeftArrow className={`w-7 h-auto ${headerColors}`} />
                                </button>
                            )}
                            {showSideMenuButton && showAccountControls && (
                                <AppMenuToggle menu="appSideMenu">
                                    <Burger className="text-grayscale-900 h-[35px] w-[35px] mr-2 ml-[-10px]" />
                                </AppMenuToggle>
                            )}
                            {mainHeaderBranding}
                        </AppCol>

                        <AppCol size="10" className="flex justify-end items-center gap-2">
                            {showAccountControls ? (
                                <ProfileAlertsIsland
                                    branding={branding}
                                    // Match the alerts icon to the header's icon color; an
                                    // explicit override (e.g. WalletPage) still wins.
                                    notificationColorOverride={
                                        notificationColorOverride ?? headerColors
                                    }
                                />
                            ) : (
                                <div className="w-full pt-[3px] pb-[3px]">&nbsp;</div>
                            )}
                        </AppCol>
                    </AppRow>
                    {subheader}
                    {children}
                </AppGrid>
            </AppToolbar>
            <div
                role="presentation"
                className={`${
                    curvedBg ? 'header-mask' : 'absolute bottom-0 left-0'
                } ${backgroundPrimaryColor} pointer-events-none`}
            ></div>
        </AppHeader>
    );
};

export default MainHeader;
