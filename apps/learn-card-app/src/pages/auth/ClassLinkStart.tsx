import React, { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Capacitor } from '@capacitor/core';
import { useToast, ToastTypeEnum } from 'learn-card-base';
import { useClassLinkAuthorizeUrl } from 'learn-card-base/react-query/mutations/firebase';
import { runClassLinkLogin } from '../../auth/classlink/startClassLinkLogin';
import {
    CLASSLINK_CALLBACK_PATH,
    CLASSLINK_LAUNCH_PARAM,
} from '../../auth/classlink/classlinkPkce';
import * as m from '../../paraglide/messages.js';

/**
 * Launch URL for ClassLink's LaunchPad (`/auth/classlink/start?code=…`). The launch code
 * carries no state or PKCE verifier from this app.
 *
 * - Web: start our normal sign-in instead; the browser already holds the student's
 *   ClassLink session, so it completes without another login.
 * - Native: the auth sheet cannot see that session (it lives in the browser that opened
 *   the Universal Link), so a restarted sign-in would show ClassLink's login form. Forward
 *   the launch code to the callback route, which redeems it and asks the student to
 *   confirm the account before signing in.
 */
const ClassLinkStart: React.FC = () => {
    const navigate = useNavigate();
    const { search } = useLocation();
    const { mutateAsync: getAuthorizeUrl } = useClassLinkAuthorizeUrl();
    const { presentToast } = useToast();
    const hasRun = useRef(false);

    useEffect(() => {
        if (hasRun.current) return;
        hasRun.current = true;

        const launchCode = new URLSearchParams(search).get('code');
        if (launchCode && Capacitor.isNativePlatform()) {
            const params = new URLSearchParams({
                code: launchCode,
                [CLASSLINK_LAUNCH_PARAM]: '1',
            });
            navigate(`${CLASSLINK_CALLBACK_PATH}?${params.toString()}`, { replace: true });
            return;
        }

        void runClassLinkLogin(getAuthorizeUrl, path => navigate(path, { replace: true })).then(
            outcome => {
                // 'handled' already navigated to the callback route, which shows the message.
                if (outcome !== 'failed') return;
                presentToast(m['login.classlink.failed'](), {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                });
                navigate('/login', { replace: true });
            }
        );
    }, [getAuthorizeUrl, navigate, presentToast, search]);

    return null;
};

export default ClassLinkStart;
