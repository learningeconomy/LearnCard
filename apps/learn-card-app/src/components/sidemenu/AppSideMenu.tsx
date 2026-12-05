import React from 'react';

import { useIsLoggedIn } from 'learn-card-base/stores/currentUserStore';

import { useAuthSettled } from '../../providers/useAuthSettled';
import SideMenu from './SideMenu';

type SideMenuBranding = React.ComponentProps<typeof SideMenu>['branding'];

/**
 * The app shell's side menu. A returning user is "logged in" from the persisted store as soon as
 * the app starts, but public pages (rendersBeforeAuth) render before the wallet has been
 * restored. The menu's links call useWallet (the unread-notifications badge), so mounting it
 * early would start a wallet beside the AuthCoordinator. It waits for auth to settle.
 */
const AppSideMenu: React.FC<{ hidden: boolean; branding: SideMenuBranding }> = ({
    hidden,
    branding,
}) => {
    const isLoggedIn = useIsLoggedIn();
    const authSettled = useAuthSettled();

    if (!isLoggedIn || !authSettled || hidden) return null;

    return <SideMenu branding={branding} />;
};

export default AppSideMenu;
