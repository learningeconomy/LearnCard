import React from 'react';
import { Route, Routes as RouterRoutes } from 'react-router';
import MyAppsLanding from '../../src/pages/myApps/MyAppsLanding';

// Keep the real Ionic tabs/outlet, while excluding unrelated authenticated routes.
export const Routes: React.FC = () => (
    <RouterRoutes>
        <Route path="/launchpad" element={<MyAppsLanding />} />
    </RouterRoutes>
);
