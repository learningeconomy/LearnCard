import { initLearnCard } from '@learncard/init';
import { expect, test } from './fixtures/mocked-test';
import { installNetwork } from './mocks/network';
import { TEST_USER_PROFILE_ID, TEST_USER_SEED } from './constants';
import { waitForAuthenticatedState } from './test.helpers';

const PROFILE_DELAY_MS = 4000;

// Samples the page on every animation frame so a one-frame flash of signed-in UI with an empty
// profile (the "Good evening, Welcome" greeting and `#` avatar) is caught, not just steady states.
const RECORD_FRAMES = `
(() => {
  const frames = [];
  let last = '';
  const snap = () => {
    const root = document.getElementById('app-router') || document.body;
    const text = (root.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 600);
    if (text !== last) { last = text; frames.push(text); }
    window.__frames = frames;
    requestAnimationFrame(snap);
  };
  requestAnimationFrame(snap);
})();
`;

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

test.describe('session restore @mocked', () => {
    test('a returning user sees the loader, never an empty-profile greeting, until the profile is back', async ({
        page,
    }) => {
        const trpc = await installNetwork(page);
        const wallet = await initLearnCard({ seed: TEST_USER_SEED, allowRemoteContexts: false });
        let delayMs = 0;

        trpc.on('profile.getProfile', async () => {
            if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));

            return {
                profileId: TEST_USER_PROFILE_ID,
                did: wallet.id.did(),
                displayName: 'Mocked User',
                shortBio: '',
                bio: '',
                dob: '1990-01-01',
                country: 'US',
            };
        });
        trpc.on('profile.updateProfile', () => true);

        await waitForAuthenticatedState(page, {
            path: '/dashboard',
            profileId: TEST_USER_PROFILE_ID,
        });
        // Let react-query persist the snapshot before we invalidate it.
        await page.waitForTimeout(6000);
        await page.evaluate(discardPersistedQueryCache);

        delayMs = PROFILE_DELAY_MS;
        await page.addInitScript(RECORD_FRAMES);
        await page.reload();

        await expect(page.getByText('Good evening,', { exact: false }).first()).toBeVisible({
            timeout: 30_000,
        });
        await expect(page.getByText('Mocked User').first()).toBeVisible();

        const frames = await page.evaluate(
            () => (window as unknown as { __frames: string[] }).__frames
        );

        const emptyGreeting = frames.filter(text => /Good \w+, Welcome/.test(text));
        expect(emptyGreeting, 'signed-in greeting rendered before the profile loaded').toEqual([]);
        expect(frames.some(text => /Good \w+, Mocked User/.test(text))).toBe(true);
    });

    test('a signed-out visit to /login is not held behind the restore loader', async ({ page }) => {
        await installNetwork(page);
        await page.goto('/login');

        await expect(page.getByRole('button', { name: /sign in with email/i })).toBeVisible({
            timeout: 10_000,
        });
    });
});
