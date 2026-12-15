import { useLocation } from 'react-router';

import { AppTabs, AppTabBar, AppTabButton } from 'learn-card-base/ui/app-shell/AppTabs';
import { AppOutlet } from 'learn-card-base/ui/app-shell/AppOutlet';
import { AppMenuToggle } from 'learn-card-base/ui/app-shell/AppMenuToggle';
import CustomSpinner from '../svgs/CustomSpinner';
import BurgerIcon from '../../components/svgs/Burger';
import GenericErrorBoundary from '../generic/GenericErrorBoundary';

import {
    getNavBarColor,
    showNavBar,
    useIsLoggedIn,
    walletStore,
    WalletSyncState,
} from 'learn-card-base';

import useTheme from '../../theme/hooks/useTheme';
import { IconSetEnum, NavbarIcons } from '../../theme/icons';
import { ColorSetEnum } from '../../theme/colors';

import * as m from '../../paraglide/messages.js';
import { getNavBarLinkLabel } from './mobileNavBarI18n';
import { NATIVE_CREDENTIAL_PATH } from '../../native-digital-credentials/types';
import { RoutesOutlet } from './RoutesOutlet';

import { MobileNavBarLinks } from './mobileNavBarLinks';
import { AppLabel } from 'learn-card-base/ui/list';

export { MobileNavBarLinks };

const MobileNavBar: React.FC = () => {
    const { getIconSet, getColorSet, theme } = useTheme();
    const icons = getIconSet(IconSetEnum.navbar);
    const colors = getColorSet(ColorSetEnum.navbar);
    const {
        dashboard: DashboardIcon,
        wallet: WalletIcon,
        launchPad: LaunchPadIcon,
    } = icons as NavbarIcons;

    const location = useLocation();
    const isLoggedIn = useIsLoggedIn();
    const isWalletSyncing = walletStore.useTracked.syncState();

    const navlinks = theme?.navbar ?? [];

    // Active tab icon sits in a themed pill (indigo/blue -200 @ 50% + white
    // border) per the Figma "LearnCard Footer Nav - V3".
    // Strip only the trailing shade (`-500`) so multi-word families survive,
    // e.g. `baltic-blue-500` → `baltic-blue` (not `baltic`). Safelist the
    // resulting `bg-{family}-200/50` in src/tailwind.css's @source inline list.
    const pillFamily = theme?.colors?.defaults?.primaryColor?.replace(/-\d+$/, '') || 'indigo';
    const iconPillClass = (active: boolean): string =>
        `flex items-center justify-center p-[5px] rounded-[40px] ${
            active ? `border border-solid border-white bg-${pillFamily}-200/50` : ''
        }`;

    const activePathname = location.pathname;
    const isWalletTabActive =
        activePathname === '/wallet' || activePathname === '/passport' || activePathname === '/';
    const isLaunchPadTabActive = activePathname === '/launchpad';
    const isDashboardTabActive = activePathname === '/dashboard';

    const isSyncing = isWalletSyncing.status === WalletSyncState.Syncing;
    const isCompleted = isWalletSyncing.status === WalletSyncState.Completed;

    let walletText: string = m['sidemenu.links.passport']();
    if (isSyncing || isCompleted)
        walletText = isWalletSyncing?.text ?? m['sidemenu.links.passport']();

    let walletTextStyles = 'mt-[3px]';
    if (isSyncing) walletTextStyles = `${colors?.syncingColor} mt-[3px] pb-[2px]`;
    if (isCompleted) walletTextStyles = `${colors?.completedColor} mt-[3px] pb-[2px]`;

    return (
        <GenericErrorBoundary>
            <AppTabs className={`${getNavBarColor(activePathname)}`}>
                <AppOutlet>
                    <RoutesOutlet />
                </AppOutlet>
                {isLoggedIn &&
                activePathname !== NATIVE_CREDENTIAL_PATH &&
                !/^\/s(?:\/|$)/.test(activePathname) &&
                showNavBar(activePathname) ? (
                    <AppTabBar
                        className="lc-footer-nav"
                        style={{
                            // Override the bar's padding with the design spacing plus
                            // its live system-bar inset. This updates without a rerender.
                            paddingBottom: 'calc(15px + var(--ion-safe-area-bottom, 0px))',
                        }}
                    >
                        {/*
                            Kept from the IonTabButton version on purpose: tapping this tab
                            pushes "#" (the current pathname, dropping search/hash) exactly as
                            Ionic's tab bar did, alongside the menu toggle.
                        */}
                        <AppTabButton
                            tab="/"
                            href="#"
                            className="mobile-nav-hamburger-button"
                            aria-label={m['sidemenu.openMenu']()}
                        >
                            <AppMenuToggle menu="appSideMenu">
                                <BurgerIcon className="text-grayscale-900 h-[35px] w-[35px] m-[10px]" />
                            </AppMenuToggle>
                        </AppTabButton>

                        {navlinks.map(link => {
                            if (link.id === MobileNavBarLinks.dashboard) {
                                return (
                                    <AppTabButton key={link.id} tab={link.id} href={link.path}>
                                        <div
                                            className={`${iconPillClass(
                                                isDashboardTabActive
                                            )} relative`}
                                        >
                                            {DashboardIcon && (
                                                <DashboardIcon
                                                    className={`h-[35px] w-[35px] ${
                                                        isDashboardTabActive
                                                            ? colors?.activeColor
                                                            : colors?.inactiveColor
                                                    }`}
                                                />
                                            )}
                                            {/* New-items indicator, top-right of the icon (Figma).
                                                Hidden until the unread/new-items logic exists —
                                                was hardcoded to always show. */}
                                            {/* <span className="absolute top-[4px] right-[2px] h-[6px] w-[6px] rounded-full bg-red-500" /> */}
                                        </div>
                                        <AppLabel
                                            className={`font-poppins font-semibold text-[11px] mt-[3px] ${
                                                isDashboardTabActive
                                                    ? colors?.activeColor
                                                    : colors?.inactiveColor
                                            }`}
                                        >
                                            {getNavBarLinkLabel(link)}
                                        </AppLabel>
                                    </AppTabButton>
                                );
                            }

                            if (link.id === MobileNavBarLinks.wallet) {
                                return (
                                    <AppTabButton key={link.id} tab={link.id} href={link.path}>
                                        {(isSyncing || isCompleted) && (
                                            <div className="flex items-center justify-center absolute top-[8px] z-50 h-[30px] w-[30px] rounded-[10px]">
                                                {isSyncing && (
                                                    <CustomSpinner
                                                        className={`h-[18px] w-[18px] ${colors?.syncingColor}`}
                                                    />
                                                )}
                                            </div>
                                        )}
                                        <div className={iconPillClass(isWalletTabActive)}>
                                            {WalletIcon && (
                                                <WalletIcon
                                                    isSyncing={isSyncing}
                                                    isCompleted={isCompleted}
                                                    version={isWalletTabActive ? '2' : '1'}
                                                    className="h-[35px] w-[35px]"
                                                />
                                            )}
                                        </div>
                                        <AppLabel
                                            className={`font-poppins font-semibold text-[11px] ${
                                                isWalletTabActive
                                                    ? colors?.activeColor
                                                    : colors?.inactiveColor
                                            } ${walletTextStyles}`}
                                        >
                                            {walletText ?? link.label}
                                        </AppLabel>
                                    </AppTabButton>
                                );
                            }

                            if (link.id === MobileNavBarLinks.launchpad) {
                                return (
                                    <AppTabButton
                                        key={link.id}
                                        tab={link.id}
                                        href={link.path}
                                        data-iam-anchor="nav.apps"
                                    >
                                        <div className={iconPillClass(isLaunchPadTabActive)}>
                                            {LaunchPadIcon && (
                                                <LaunchPadIcon
                                                    version={isLaunchPadTabActive ? '2' : '1'}
                                                    className="h-[35px] w-[35px]"
                                                />
                                            )}
                                        </div>
                                        <AppLabel
                                            className={`font-poppins font-semibold text-[11px] mt-[3px] ${
                                                isLaunchPadTabActive
                                                    ? colors?.activeColor
                                                    : colors?.inactiveColor
                                            }`}
                                        >
                                            {getNavBarLinkLabel(link)}
                                        </AppLabel>
                                    </AppTabButton>
                                );
                            }

                            return null;
                        })}
                    </AppTabBar>
                ) : null}
            </AppTabs>
        </GenericErrorBoundary>
    );
};

export default MobileNavBar;
