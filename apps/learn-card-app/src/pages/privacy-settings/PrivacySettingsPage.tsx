import React, { useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';

import DataSharingDrawer, { type DataSharingDrawerRoute } from '../data-sharing/DataSharingDrawer';

/**
 * Deep-link host for /privacy-and-data (and ?view=saved).
 * Renders the same DataSharingDrawer experience used inside the sidebar/drawer,
 * with Close returning to the previous route (or / if opened directly).
 */
const PrivacySettingsPage: React.FC = () => {
    const navigate = useNavigate();
    const location = useLocation();

    const initialRoute = useMemo<DataSharingDrawerRoute>(() => {
        const params = new URLSearchParams(location.search);
        if (params.get('view') === 'saved') {
            return { screen: 'privacy', subview: 'shared-links' };
        }
        return { screen: 'home' };
    }, [location.search]);

    const handleClose = useCallback(() => {
        if (window.history.length > 1) navigate(-1);
        else navigate('/');
    }, [navigate]);

    return (
        <AppPage>
            <AppContent>
                <div className="h-full w-full">
                    <DataSharingDrawer initialRoute={initialRoute} onClose={handleClose} />
                </div>
            </AppContent>
        </AppPage>
    );
};

export default PrivacySettingsPage;
