import React, { Suspense, useEffect, useState } from 'react';
import { lazyWithRetry } from 'learn-card-base';
import type { ClassLinkPage } from '../../auth/classlink/classlinkPkce';
import { ClassLinkProgress } from './ClassLinkProgress';

const handlers = {
    start: lazyWithRetry(() => import('./ClassLinkStart')),
    signIn: lazyWithRetry(() => import('./ClassLinkCallback')),
    connect: lazyWithRetry(() => import('./ClassLinkConnectCallback')),
};

export const ClassLinkHandoff: React.FC<{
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

    return (
        <>
            <ClassLinkProgress page={page} />
            {started && (
                <Suspense fallback={null}>
                    {page === 'signIn' ? (
                        <handlers.signIn onSignInComplete={onSignInComplete} />
                    ) : (
                        <Handler />
                    )}
                </Suspense>
            )}
        </>
    );
};
