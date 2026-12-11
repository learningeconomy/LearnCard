import React from 'react';
import { Link } from 'react-router';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';

import * as m from '../../../paraglide/messages.js';
import { AppStoreHeader } from '../components/AppStoreHeader';
import { ReferralsGuide } from './useCases/ReferralsGuide';

export const ReferralsGuidePage: React.FC = () => (
    <AppPage>
        <AppStoreHeader
            title={m['developerPortal.guides.useCases.referrals.title']()}
            rightContent={
                <Link
                    to="/app-store/developer/build"
                    className="py-2 px-3 rounded-[20px] text-sm text-grayscale-600 hover:text-grayscale-900 transition-colors"
                >
                    {m['developerPortal.guides.page.backToGuides']()}
                </Link>
            }
        />
        <AppContent>
            <ReferralsGuide />
        </AppContent>
    </AppPage>
);
