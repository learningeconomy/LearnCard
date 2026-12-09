import React from 'react';
import { IonPage } from '@ionic/react';
import { getClassLinkPage, type ClassLinkPage } from '../../auth/classlink/classlinkPkce';
import { useTenantBrandingAssets } from '../../config/brandingAssets';
import * as m from '../../paraglide/messages.js';

export const ClassLinkProgress: React.FC<{ page: ClassLinkPage }> = ({ page }) => {
    const { brandMark } = useTenantBrandingAssets();

    return (
        <IonPage className="items-center justify-center bg-white px-6 font-poppins">
            <div className="flex flex-col items-center gap-5 text-center" role="status">
                <img src={brandMark} alt="" className="size-16 object-contain" />
                <span className="text-lg font-semibold text-grayscale-900">
                    {page === 'connect'
                        ? m['schoolConnect.connecting']()
                        : m['login.classlink.signingIn']()}
                </span>
                <span
                    aria-hidden="true"
                    className="size-6 rounded-full border-2 border-grayscale-200 border-t-grayscale-700 motion-safe:animate-spin"
                />
            </div>
        </IonPage>
    );
};

/** App's first Suspense fallback renders before the router mounts. */
export const ClassLinkBootFallback: React.FC<React.PropsWithChildren> = ({ children }) => {
    const page = getClassLinkPage(window.location.pathname, window.location.search);
    return page ? <ClassLinkProgress page={page} /> : <>{children}</>;
};
