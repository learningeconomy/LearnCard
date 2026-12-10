import React, { Suspense, useEffect, useState } from 'react';
import { lazyWithRetry } from 'learn-card-base';
import type { ClassLinkPage } from '../../auth/classlink/classlinkPkce';
import { ClassLinkProgress } from './ClassLinkProgress';

const handlers = {
    start: lazyWithRetry(() => import('./ClassLinkStart')),
    signIn: lazyWithRetry(() => import('./ClassLinkCallback')),
    connect: lazyWithRetry(() => import('./ClassLinkConnectCallback')),
};

const ClassLinkHandler: React.FC<{
    page: ClassLinkPage;
    initializing: boolean;
    onSignInComplete?: () => void;
}> = ({ page, initializing, onSignInComplete }) => {
    // Wait for the existing session to settle once. Logging out and signing back in
    // can flip the boot gate again while this same callback is still running.
    const [started, setStarted] = useState(!initializing);
    useEffect(() => {
        if (!initializing) setStarted(true);
    }, [initializing]);
    const Handler = handlers[page];

    return started ? (
        <Suspense fallback={null}>
            {page === 'signIn' ? (
                <handlers.signIn onSignInComplete={onSignInComplete} />
            ) : (
                <Handler />
            )}
        </Suspense>
    ) : null;
};

/** Keep the visible progress screen mounted across the callback and destination boot.
 * Only the handler gets a new key when the route changes. */
export const ClassLinkHandoff: React.FC<{
    page: ClassLinkPage | null;
    initializing: boolean;
    onSignInComplete?: () => void;
    handlerKey?: string;
}> = ({ page, initializing, onSignInComplete, handlerKey }) => (
    <>
        <ClassLinkProgress page={page ?? 'signIn'} />
        {page && (
            <ClassLinkHandler
                key={handlerKey ?? page}
                page={page}
                initializing={initializing}
                onSignInComplete={onSignInComplete}
            />
        )}
    </>
);

/** The same gate owns both the callback screen and the destination's wallet boot.
 * An ordinary shell must not be mounted between them. */
export const ClassLinkRouteGate: React.FC<
    React.PropsWithChildren<{
        page: ClassLinkPage | null;
        showDestinationProgress: boolean;
        initializing: boolean;
        onSignInComplete?: () => void;
        handlerKey?: string;
    }>
> = ({ children, showDestinationProgress, page, initializing, onSignInComplete, handlerKey }) =>
    page || showDestinationProgress ? (
        <ClassLinkHandoff
            page={page}
            initializing={initializing}
            onSignInComplete={onSignInComplete}
            handlerKey={handlerKey}
        />
    ) : (
        <>{children}</>
    );
