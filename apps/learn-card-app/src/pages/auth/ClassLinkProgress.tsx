import React, { useEffect, useState } from 'react';
import { AppPage } from 'learn-card-base/ui/chrome';
import { getClassLinkPage, type ClassLinkPage } from '../../auth/classlink/classlinkPkce';
import { useTenantBrandingAssets } from '../../config/brandingAssets';
import * as m from '../../paraglide/messages.js';

export const ClassLinkProgress: React.FC<{ page: ClassLinkPage }> = ({ page }) => {
    const { brandMark } = useTenantBrandingAssets();
    const isSignIn = page !== 'connect';
    const [phase, setPhase] = useState<'initial' | 'waiting' | 'longWait'>('initial');

    useEffect(() => {
        setPhase('initial');
        if (!isSignIn) return;

        const waiting = window.setTimeout(() => setPhase('waiting'), 5_000);
        const longWait = window.setTimeout(() => setPhase('longWait'), 10_000);
        return () => {
            window.clearTimeout(waiting);
            window.clearTimeout(longWait);
        };
    }, [isSignIn]);

    const message = !isSignIn
        ? m['schoolConnect.connecting']()
        : phase === 'longWait'
          ? m['login.classlink.signingInLongWait']()
          : phase === 'waiting'
            ? m['login.classlink.signingInWaiting']()
            : m['login.classlink.signingIn']();

    return (
        <AppPage className="items-center justify-center bg-white px-6 font-poppins">
            <div className="flex flex-col items-center gap-5 text-center" role="status">
                <img src={brandMark} alt="" className="size-16 object-contain" />
                <span className="text-lg font-semibold text-grayscale-900">{message}</span>
                <span
                    aria-hidden="true"
                    className="size-6 rounded-full border-2 border-grayscale-200 border-t-grayscale-700 motion-safe:animate-spin"
                />
            </div>
        </AppPage>
    );
};

/** App's first Suspense fallback renders before the router mounts. */
export const ClassLinkBootFallback: React.FC<React.PropsWithChildren> = ({ children }) => {
    const page = getClassLinkPage(window.location.pathname, window.location.search);
    return page ? <ClassLinkProgress page={page} /> : <>{children}</>;
};
