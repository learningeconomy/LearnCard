/**
 * Default Capacitor config — used as the source for `bunx cap sync`.
 *
 * **Workflow order for tenant builds (enforced by `bun run lc native`):**
 *   1. `prepare-native-config.ts <tenant>` — populates public/ with tenant config + assets
 *   2. `vite build`                        — compiles web app with correct tenant data
 *   3. `bunx cap sync`                     — copies fresh build/ into native projects
 *   4. `prepare-native-config.ts <tenant>` — re-patches native files that cap sync
 *                                             overwrites (capacitor.config.json, etc.)
 *
 * ⚠️  All four steps are needed. Step 2 ensures the JS bundle includes the
 *     correct tenant config. Step 4 re-patches capacitor.config.json because
 *     cap sync regenerates it from these LearnCard defaults.
 *
 * The values below are LearnCard defaults. For tenant-specific overrides, see:
 *   environments/<tenant>/assets/config/capacitor.config.json
 */
import type { CapacitorConfig } from '@capacitor/cli';
import { nativeBrowserCompatibility } from '../../packages/learn-card-base/src/config/nativeBrowserCompatibility';
import { NATIVE_BRIDGE_LOGGING } from '../../packages/learn-card-base/src/config/nativeBridgeLogging';

const config: CapacitorConfig = {
    appId: 'com.learncard.app',
    appName: 'LearnCard',
    webDir: 'build',
    ...nativeBrowserCompatibility(),
    // Never let Capacitor log plugin payloads (SQLite rows include the private key).
    ...NATIVE_BRIDGE_LOGGING,
    plugins: {
        SystemBars: {
            // Capacitor injects --safe-area-inset-* and keeps them synchronized
            // as Android switches between gesture and button navigation.
            insetsHandling: 'css',
        },
        SplashScreen: {
            launchShowDuration: 6000,
            launchAutoHide: false,
            backgroundColor: '#00BA88',
            showSpinner: false,
            spinnerColor: '#ffffff',
            splashFullScreen: false,
            splashImmersive: false,
            layoutName: 'launch_screen',
        },
        FirebaseAuthentication: {
            skipNativeAuth: false,
            providers: ['phone', 'apple.com', 'google.com'],
        },
        PushNotifications: {
            presentationOptions: ['badge', 'sound', 'alert'],
        },
        Badge: {
            persist: true,
            autoClear: false,
        },
        SafeArea: {
            enabled: true,
        },
        CapacitorUpdater: {
            appId: 'com.learncard.app',
            autoUpdate: true,
            // SINGLE SOURCE OF TRUTH for the Capgo channel.
            // - CI reads this value via `tools/capgo/getCapgoChannel.js` (regex match) to pick
            //   the channel that OTA bundles are uploaded to in the deploy workflow.
            // - `npx cap sync` propagates this into ios/.../capacitor.config.json and
            //   android/.../capacitor.config.json so installed binaries listen on the same
            //   channel that CI uploads to.
            // Bump this value whenever you bump native binaries; do NOT add a parallel
            // tenant-level override — that's how channels drift and OTA updates land in
            // an empty channel (see PR #1063 incident).
            // LC-2157 remains latent: older binaries skip the optional bridge,
            // and production provider registration stays disabled.
            defaultChannel: '1.0.16', // LC-2458: keyboard binary; 1.0.14/15 belong to other native changes.
        },
    },
};

export default config;
