import { initLearnCard } from '@learncard/init';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/mocked-test';
import { installNetwork } from './mocks/network';
import { TEST_USER_PROFILE_ID, TEST_USER_SEED } from './constants';
import { waitForAuthenticatedState } from './test.helpers';

const PROFILE_DELAY_MS = 4000;

// Samples the page on every animation frame so a one-frame flash of default profile UI (the
// "Good evening, Welcome" greeting, a `#` avatar, the default Learner role) is caught, not just
// steady states.
const RECORD_FRAMES = `
(() => {
  const frames = [];
  let last = '';
  const snap = () => {
    const nav = !!document.querySelector('[aria-label="Primary navigation"]');
    const skeletons = document.querySelectorAll('[data-testid="skeleton-block"]').length;
    const heading = document.querySelector('h1');
    const name = heading ? (heading.innerText || '').trim() : null;
    const rolePill = document.querySelector('[aria-label^="Switch role"], [aria-label^="Role:"]');
    const role = rolePill ? (rolePill.innerText || '').trim() : null;
    const avatar = document.querySelector('[aria-label*="avatar" i]');
    const avatarText = avatar ? (avatar.innerText || '').trim() : null;
    const key = [nav, skeletons, name, role, avatarText].join('|');
    if (key !== last) { last = key; frames.push({ t: Math.round(performance.now()), nav, skeletons, name, role, avatarText }); }
    window.__frames = frames;
    requestAnimationFrame(snap);
  };
  requestAnimationFrame(snap);
})();
`;

type Frame = {
    t: number;
    nav: boolean;
    skeletons: number;
    /** Text of the dashboard header's <h1>, or null before the header exists. */
    name: string | null;
    /** Text of the role pill, or null before it exists. */
    role: string | null;
    avatarText: string | null;
};

// A deploy changes the persisted query-cache buster, so the next load has a session (key and
// stored user) but no cached profile. Simulate that by rewriting the snapshot's buster.
const discardPersistedQueryCache = () =>
    new Promise<void>(resolve => {
        const giveUp = setTimeout(resolve, 5000);
        const open = indexedDB.open('localforage');
        open.onerror = () => resolve();
        open.onsuccess = () => {
            const db = open.result;
            const [storeName] = Array.from(db.objectStoreNames);
            const store = db.transaction(storeName, 'readwrite').objectStore(storeName);
            const cursorReq = store.openCursor();
            cursorReq.onsuccess = () => {
                const cursor = cursorReq.result;
                if (!cursor) return;
                if (typeof cursor.value === 'string' && cursor.value.includes('"buster"')) {
                    cursor.update(
                        JSON.stringify({ ...JSON.parse(cursor.value), buster: 'previous-deploy' })
                    );
                }
                cursor.continue();
            };
            store.transaction.oncomplete = () => {
                clearTimeout(giveUp);
                db.close();
                resolve();
            };
        };
    });

const installSlowProfile = async (page: Page, delayMs: { current: number }) => {
    const trpc = await installNetwork(page);
    const wallet = await initLearnCard({ seed: TEST_USER_SEED, allowRemoteContexts: false });
    const resolved = { current: false };

    trpc.on('profile.getProfile', async () => {
        if (delayMs.current) await new Promise(resolve => setTimeout(resolve, delayMs.current));
        resolved.current = delayMs.current > 0;

        return {
            profileId: TEST_USER_PROFILE_ID,
            did: wallet.id.did(),
            displayName: 'Mocked User',
            role: 'developer',
            shortBio: '',
            bio: '',
            dob: '1990-01-01',
            country: 'US',
        };
    });
    trpc.on('profile.updateProfile', () => true);

    await waitForAuthenticatedState(page, { path: '/dashboard', profileId: TEST_USER_PROFILE_ID });
    // Let react-query persist the snapshot before we invalidate it.
    await page.waitForTimeout(6000);
    await page.evaluate(discardPersistedQueryCache);

    delayMs.current = PROFILE_DELAY_MS;
    return resolved;
};

test.describe('session restore @mocked', () => {
    test('profile pieces are skeletons, never empty or default, until the profile is back', async ({
        page,
    }) => {
        const delayMs = { current: 0 };
        await installSlowProfile(page, delayMs);

        await page.addInitScript(RECORD_FRAMES);
        await page.reload();

        await expect(page.getByText('Mocked User').first()).toBeVisible({ timeout: 30_000 });
        await expect(page.getByText('Developer').first()).toBeVisible();

        const frames = await page.evaluate(
            () => (window as unknown as { __frames: Frame[] }).__frames
        );
        const shellFrames = frames.filter(frame => frame.nav);

        expect(
            shellFrames.filter(frame => frame.name === 'Welcome'),
            'empty-name "Welcome" greeting rendered while the profile loaded'
        ).toEqual([]);
        expect(
            shellFrames.filter(frame => frame.name === '' && frame.skeletons === 0),
            'blank name with no skeleton'
        ).toEqual([]);
        expect(
            shellFrames.filter(frame => frame.role === 'Learner'),
            'default Learner role rendered for a Developer'
        ).toEqual([]);
        expect(
            shellFrames.filter(frame => frame.avatarText === '#' || frame.avatarText === '?'),
            'placeholder avatar rendered while the profile loaded'
        ).toEqual([]);
        expect(
            shellFrames.some(frame => frame.skeletons > 0),
            'expected skeleton placeholders before the profile arrived'
        ).toBe(true);
        expect(shellFrames.at(-1)).toMatchObject({
            name: 'Mocked User',
            role: 'Developer',
            skeletons: 0,
        });
    });

    test('the app is interactive before the profile arrives (no held loader)', async ({ page }) => {
        const delayMs = { current: 0 };
        const resolved = await installSlowProfile(page, delayMs);

        await page.reload();

        const nav = page.getByRole('navigation', { name: 'Primary navigation' });
        await expect(nav).toBeVisible({ timeout: 30_000 });
        expect(resolved.current, 'navigation only appeared after the profile arrived').toBe(false);

        await nav.getByText('Passport', { exact: true }).click();
        await expect(page).toHaveURL(/\/(passport|wallet)/);
        expect(resolved.current, 'navigation only worked after the profile arrived').toBe(false);
    });

    test('a signed-out visit to /login is not affected', async ({ page }) => {
        await installNetwork(page);
        await page.goto('/login');

        await expect(page.getByRole('button', { name: /sign in with email/i })).toBeVisible({
            timeout: 10_000,
        });
        await expect(page.getByTestId('skeleton-block')).toHaveCount(0);
    });
});
