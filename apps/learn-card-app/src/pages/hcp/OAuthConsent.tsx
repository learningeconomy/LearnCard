import React, { useState } from 'react';
import { useNavigate } from 'react-router';

import { useHcpOAuthApprove, useHcpOAuthDeny } from 'learn-card-base/hcp/useHcp';
import * as m from '../../paraglide/messages.js';
import ConsentScreen from './ConsentScreen';
import {
    OAUTH_DEFAULT_DURATION,
    OAUTH_ONGOING,
    OAUTH_TEMPORARY_DURATIONS,
    oauthApproveInput,
    requestFromOAuth,
    type OAuthSignIn,
    type OAuthTemporaryDuration,
} from './consentLink';

/**
 * An MCP host (e.g. Claude Code) signing in through the HCP OAuth AS. Allow issues a
 * grant to the host's DID for the scopes shown, for the length picked (4h unless the
 * person changes it; ongoing only through its own checkbox). Either answer hands the
 * browser back to the AS (at the URL the brain returns), which tells the host, so it
 * never hangs. Only if the brain cannot answer Don't allow (e.g. a bad ticket) does it
 * go to `fallbackPath`.
 *
 * For a CIMD client the title uses the client_id host: the AS fetched the document
 * from it, while client_name is whatever the document says.
 */
const OAuthConsent: React.FC<{ signIn: OAuthSignIn; fallbackPath: string }> = ({
    signIn,
    fallbackPath,
}) => {
    const navigate = useNavigate();
    const approve = useHcpOAuthApprove();
    const deny = useHcpOAuthDeny();
    const [duration, setDuration] = useState<OAuthTemporaryDuration>(OAUTH_DEFAULT_DURATION);
    const [ongoing, setOngoing] = useState(false);
    const shownName = signIn.clientIdHost ?? signIn.clientName;
    const request = requestFromOAuth(
        { ...signIn, clientName: shownName },
        m['hcp.connect.oauthPurpose']({ app: shownName }),
        ongoing ? OAUTH_ONGOING : duration
    );

    return (
        <ConsentScreen
            request={request}
            oauth={{
                scopes: signIn.scopes,
                clientIdHost: signIn.clientIdHost,
                redirectHost: signIn.redirectHost,
                localhostOnly: signIn.localhostOnly,
            }}
            durationChoice={{
                options: OAUTH_TEMPORARY_DURATIONS,
                value: duration,
                onChange: setDuration,
                ongoing,
                onOngoingChange: setOngoing,
            }}
            pending={approve.isPending || approve.isSuccess || deny.isPending || deny.isSuccess}
            failed={approve.isError}
            onAllow={() =>
                approve.mutate(oauthApproveInput(signIn.ticket, { duration, ongoing }), {
                    onSuccess: ({ completeUrl }) => window.location.assign(completeUrl),
                })
            }
            onDeny={() =>
                deny.mutate(
                    { ticket: signIn.ticket },
                    {
                        onSuccess: ({ completeUrl }) => window.location.assign(completeUrl),
                        onError: () => navigate(fallbackPath, { replace: true }),
                    }
                )
            }
        />
    );
};

export default OAuthConsent;
