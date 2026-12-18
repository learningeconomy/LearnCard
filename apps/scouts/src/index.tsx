import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Buffer } from 'buffer';
import { SplashScreen } from '@capacitor/splash-screen';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { asyncWithLDProvider } from 'launchdarkly-react-client-sdk';
import { ANONYMOUS_CONTEXT } from './constants/launchDarkly';
import { TenantConfigProvider, renderConfigurationError } from 'learn-card-base';
import { LocaleProvider } from './i18n';
import { setTenantDefaultLocaleCache, setTenantSupportedLanguagesCache } from './i18n/detectLocale';

import App from './App';
// Registers the Firebase provider initializer before bootstrapTenantConfig() runs it.
import './auth/firebaseProviderInit';
import { bootstrapTenantConfig } from './config/bootstrapTenantConfig';
import { initSentry } from './constants/sentry';

import * as serviceWorkerRegistration from './serviceWorkerRegistration';
import reportWebVitals from './reportWebVitals';
import firstStartupStore from 'learn-card-base/stores/firstStartupStore';
import { installInsetSimulator } from 'learn-card-base/dev/simulateInsets';
import * as Sentry from '@sentry/browser';

const browserGlobals = window as Window & { Buffer: typeof Buffer };
browserGlobals.Buffer = Buffer;

// Dev-only: simulate device safe-area insets via ?insets so band bugs are
// visible on desktop. Must run before React renders (sets CSS vars on <html>).
installInsetSimulator();

(async () => {
    const tenantConfig = await bootstrapTenantConfig();
    initSentry();

    // Seed the locale-detection cache so LocaleProvider's sync initializer can
    // fall through to the tenant default when there's no persisted choice and
    // navigator.language isn't a supported locale. Must run BEFORE React mounts
    // (resolveInitialLocale runs in the LocaleProvider useState initializer).
    const { i18n } = tenantConfig as typeof tenantConfig & {
        i18n?: { defaultLanguage?: string; supportedLanguages?: string[] };
    };

    setTenantDefaultLocaleCache(i18n?.defaultLanguage);
    setTenantSupportedLanguagesCache(i18n?.supportedLanguages);

    // notifyAppReady
    const capGoApp = await CapacitorUpdater.notifyAppReady();
    const capGoBundle = capGoApp.bundle;
    if (capGoBundle.version !== 'builtin' && capGoBundle?.version?.trim?.() !== '') {
        firstStartupStore.set.version(capGoBundle.version);
        Sentry.setTag('packageVersion', capGoBundle.version);
    }

    // notifyAppReady
    CapacitorUpdater.notifyAppReady();

    // initialize & hide splash screen
    SplashScreen.hide();

    const LDProvider = await asyncWithLDProvider({
        clientSideID: tenantConfig.observability.launchDarklyClientId,
        context: ANONYMOUS_CONTEXT,
        options: {
            diagnosticOptOut: true,
        },
    });
    const container = document.getElementById('root');
    if (container) {
        // Created after bootstrap so the router reads the final startup URL.
        // App renders for every path and owns its own route table.
        const router = createBrowserRouter([{ path: '*', element: <App /> }]);
        const root = createRoot(container);
        root.render(
            <TenantConfigProvider config={tenantConfig}>
                <LocaleProvider>
                    <LDProvider>
                        <RouterProvider router={router} />
                    </LDProvider>
                </LocaleProvider>
            </TenantConfigProvider>
        );
    }
    // If you want your app to work offline and load faster, you can change
    // unregister() to register() below. Note this comes with some pitfalls.
    // Learn more about service workers: https://cra.link/PWA
    serviceWorkerRegistration.unregister();

    // If you want to start measuring performance in your app, pass a function
    // to log results (for example: reportWebVitals(console.log))
    // or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
    reportWebVitals();
})().catch(error => {
    renderConfigurationError(error);
    SplashScreen.hide({ fadeOutDuration: 0 }).catch(() => undefined);
});
