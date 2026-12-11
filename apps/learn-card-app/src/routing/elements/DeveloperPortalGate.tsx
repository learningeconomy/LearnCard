import React from 'react';
import { Navigate, useLocation } from 'react-router';
import { lazyWithRetry } from 'learn-card-base/helpers/lazyWithRetry';
import { useIsLoggedIn } from 'learn-card-base/stores/currentUserStore';

import { isPublishLinkPath } from '../../pages/appStoreDeveloper/developerPortalPaths';
import { REFERRALS_GUIDE_PATH } from '../../pages/appStoreDeveloper/guides/useCases/referrals/referralPromotionLink';

const DeveloperPortalRoutes = lazyWithRetry(
    () => import('../../pages/appStoreDeveloper/DeveloperPortalRoutes')
);
const PublishSignInGate = lazyWithRetry(
    () => import('../../pages/appStoreDeveloper/submit/PublishSignInGate')
);

// Developer portal routes need sign-in, except publish links, which arrive from app builders,
// often before the developer has an account.
export const DeveloperPortalGate: React.FC = () => {
    const isLoggedIn = useIsLoggedIn();
    const location = useLocation();

    if (isLoggedIn) return <DeveloperPortalRoutes />;
    // Same matcher as the submit route, so mixed-case publish links keep their manifest.
    if (isPublishLinkPath(location.pathname)) return <PublishSignInGate />;
    if (location.pathname === REFERRALS_GUIDE_PATH)
        return (
            <Navigate
                replace
                to={`/login?redirectTo=${encodeURIComponent(REFERRALS_GUIDE_PATH)}`}
            />
        );
    return <Navigate replace to="/login" />;
};
