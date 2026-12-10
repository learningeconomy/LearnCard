import { defineConfig, devices } from '@playwright/test';

// Backend-free production CSS regression; no live sign-in or ScoutPass services.
export default defineConfig({
    testDir: '.',
    testMatch: 'ionic-style-order.browser.ts',
    timeout: 120_000,
    workers: 1,
    use: { ...devices['Desktop Chrome'] },
});
