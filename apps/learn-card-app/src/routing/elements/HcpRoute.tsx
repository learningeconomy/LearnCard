import React from 'react';

import HcpConnectPage from '../../pages/hcp/HcpConnectPage';
import HcpPage from '../../pages/hcp/HcpPage';
import YourInfoPage from '../../pages/hcp/your-info/YourInfoPage';
import { useHcpEnabled } from '../../pages/hcp/useHcpEnabled';

/** `/hcp`: only routed in dev or with the enableHcp flag. */
export const HcpRoute: React.FC = () => (useHcpEnabled() ? <HcpPage /> : null);

/** `/hcp/connect`: only routed in dev or with the enableHcp flag. */
export const HcpConnectRoute: React.FC = () => (useHcpEnabled() ? <HcpConnectPage /> : null);

/** `/privacy-and-data/my-info`: only routed in dev or with the enableHcp flag. */
export const YourInfoRoute: React.FC = () => (useHcpEnabled() ? <YourInfoPage /> : null);
