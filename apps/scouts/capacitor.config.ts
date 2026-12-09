import type { CapacitorConfig } from '@capacitor/cli';
import { nativeBrowserCompatibility } from '../../packages/learn-card-base/src/config/nativeBrowserCompatibility';
import { NATIVE_BRIDGE_LOGGING } from '../../packages/learn-card-base/src/config/nativeBridgeLogging';

const config: CapacitorConfig = {
    appId: 'org.scoutpass.app',
    appName: 'ScoutPass',
    webDir: 'build',
    ...nativeBrowserCompatibility({ android: { adjustMarginsForEdgeToEdge: 'force' } }),
    // Never let Capacitor log plugin payloads (SQLite rows include the private key).
    ...NATIVE_BRIDGE_LOGGING,
    plugins: {
        SplashScreen: {
            launchShowDuration: 6000,
            launchAutoHide: true,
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
            appId: 'org.scoutpass.app',
            autoUpdate: true,
            defaultChannel: '1.0.10', // LC-2458: keyboard binary; 1.0.9 belongs to native SQLite encryption.
        },
    },
};

export default config;
