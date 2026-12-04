import React, { useMemo } from 'react';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { useLocation } from 'react-router-dom';

import * as m from '../../paraglide/messages.js';
import { parseOAuthRequest } from './consentLink';
import { HcpHeader } from './HcpPage';
import HcpProfileGate from './HcpProfileGate';
import { HcpBadLink } from './HcpStates';
import OAuthConsent from './OAuthConsent';

/**
 * `/connect-app?oauth_request=<ticket>` (LC-2464): where a production HCP AS
 * (`auth.<tenant>`) sends the browser to approve an MCP host. It only takes an OAuth
 * sign-in ticket, does not depend on the /hcp pages being enabled, and reuses the same
 * consent screen. The brain verifies the ticket on Allow.
 */
const ConnectAppPage: React.FC = () => {
    const location = useLocation();
    const signIn = useMemo(() => {
        const tickets = new URLSearchParams(location.search).getAll('oauth_request');
        return tickets.length === 1 ? parseOAuthRequest(tickets[0]!, new Date()) : null;
    }, [location.search]);

    return (
        <AppPage>
            <AppContent fullscreen>
                <div className="font-poppins mx-auto w-full max-w-[480px] px-5 pt-[max(24px,calc(var(--ion-safe-area-top,0px)+12px))] pb-14">
                    <HcpHeader title={m['hcp.connect.heading']()} />
                    <HcpProfileGate>
                        {signIn ? (
                            <OAuthConsent signIn={signIn} fallbackPath="/" />
                        ) : (
                            <HcpBadLink />
                        )}
                    </HcpProfileGate>
                </div>
            </AppContent>
        </AppPage>
    );
};

export default ConnectAppPage;
