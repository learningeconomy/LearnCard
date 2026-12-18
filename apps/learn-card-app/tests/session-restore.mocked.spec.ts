import { initLearnCard } from '@learncard/init';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/mocked-test';
import { installNetwork } from './mocks/network';
import { mockLaunchDarkly, type MockFeatureFlags } from './route.helpers';
import { TEST_USER_PROFILE_ID, TEST_USER_SEED } from './constants';
import { waitForAuthenticatedState } from './test.helpers';

const PROFILE_DELAY_MS = 4000;
const GOAL_TITLE = 'Become a data analyst';

// A signed-in user who already set a direction: Pathways keeps the active pathway in a persisted
// store, and the dashboard checklist is dismissed, so the hero is their current goal.
const SEEDED_GOAL = {
    pathwayStore: {
        state: {
            pathways: {
                'seeded-goal': {
                    id: 'seeded-goal',
                    title: GOAL_TITLE,
                    goal: GOAL_TITLE,
                    nodes: [],
                },
            },
            activePathwayId: 'seeded-goal',
        },
        version: 0,
    },
    firstStartup: {
        state: {
            dashboardGetStartedDismissed: true,
            firstStart: false,
            introSlidesCompleted: true,
        },
        version: 0,
    },
};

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

// Records what the dashboard hero and the Skills tab row show on every
// animation frame, with the placeholder that stands in for each.
const RECORD_PAGE_FRAMES = `
(() => {
  const frames = [];
  let last = '';
  const goalTitle = ${JSON.stringify(GOAL_TITLE)};
  const has = selector => !!document.querySelector(selector);
  const snap = () => {
    const text = document.body ? document.body.innerText : '';
    const hero = has('[data-testid="hero-skeleton"]')
      ? 'skeleton'
      : text.includes('Set your direction')
        ? 'empty-goal'
        : text.includes('Make LearnCard yours')
          ? 'checklist'
          : text.includes(goalTitle)
            ? 'goal'
            : null;
    const heading = document.querySelector('h1');
    const frame = {
      t: Math.round(performance.now()),
      nav: has('[aria-label="Primary navigation"]'),
      name: heading ? (heading.innerText || '').trim() : null,
      hero,
      skillsPlus: has('[aria-label="plus-button"]'),
      skillsAdminTab: Array.from(document.querySelectorAll('button')).some(b => /Admin Panel/i.test(b.innerText || '')),
      skillsTabsSkeleton: has('[data-testid="skills-tabs-skeleton"]'),
    };
    const key = JSON.stringify({ ...frame, t: 0 });
    if (key !== last) { last = key; frames.push(frame); }
    window.__pageFrames = frames;
    requestAnimationFrame(snap);
  };
  requestAnimationFrame(snap);
})();
`;

type PageFrame = {
    t: number;
    nav: boolean;
    name: string | null;
    hero: 'skeleton' | 'empty-goal' | 'checklist' | 'goal' | null;
    skillsPlus: boolean;
    skillsAdminTab: boolean;
    skillsTabsSkeleton: boolean;
};

const readPageFrames = (page: Page) =>
    page.evaluate(() => (window as unknown as { __pageFrames: PageFrame[] }).__pageFrames);

// A deploy (or a week idle) leaves the next load with a session (key and stored user) but no
// cached profile. Simulate that by deleting the persisted query cache. The app re-saves that
// cache about a second after anything touches it, so this has to run on a plain text page where
// no app code is running.
const discardPersistedQueryCache = () =>
    new Promise<void>((resolve, reject) => {
        const giveUp = setTimeout(
            () => reject(new Error('timed out clearing the query cache')),
            5000
        );
        const open = indexedDB.open('localforage');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('keyvaluepairs', 'readwrite');
            tx.objectStore('keyvaluepairs').delete('REACT_QUERY_OFFLINE_CACHE');
            tx.oncomplete = () => {
                clearTimeout(giveUp);
                db.close();
                resolve();
            };
        };
    });

type SlowProfileOptions = {
    role?: string;
    flags?: MockFeatureFlags;
    seedStorage?: Record<string, unknown>;
};

const installSlowProfile = async (
    page: Page,
    delayMs: { current: number },
    { role = 'developer', flags, seedStorage }: SlowProfileOptions = {}
) => {
    if (flags) await mockLaunchDarkly(page, flags);
    if (seedStorage) {
        await page.addInitScript(entries => {
            for (const [key, value] of Object.entries(entries)) {
                localStorage.setItem(key, JSON.stringify(value));
            }
        }, seedStorage);
    }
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
            role,
            shortBio: '',
            bio: '',
            dob: '1990-01-01',
            country: 'US',
        };
    });
    trpc.on('profile.updateProfile', () => true);
    // An account with no credentials and no saved goals. Without these the count and goals queries
    // would never answer, and the hero would (correctly) keep its skeleton.
    const emptyIndex = await wallet.invoke.createDagJwe({ records: [], hasMore: false });
    trpc.on('utilities.getDid', () => 'did:web:localhost%3A4100');
    trpc.on('customStorage.count', () => 0);
    trpc.on('index.get', () => emptyIndex);
    trpc.on('index.count', () => 0);

    await waitForAuthenticatedState(page, { path: '/dashboard', profileId: TEST_USER_PROFILE_ID });
    // Let react-query persist the snapshot before we invalidate it.
    await page.waitForTimeout(6000);
    await page.goto('/connectivity.txt');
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
        await page.goto('/dashboard');

        await expect(page.getByText('Mocked User').first()).toBeVisible({ timeout: 30_000 });
        await expect(page.getByText('Developer').first()).toBeVisible();
        await expect(page.getByTestId('skeleton-block')).toHaveCount(0, { timeout: 30_000 });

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

        await page.goto('/dashboard');

        const nav = page.getByRole('navigation', { name: 'Primary navigation' });
        await expect(nav).toBeVisible({ timeout: 30_000 });
        expect(resolved.current, 'navigation only appeared after the profile arrived').toBe(false);

        await nav.getByText('Passport', { exact: true }).click();
        await expect(page).toHaveURL(/\/(passport|wallet)/);
        expect(resolved.current, 'navigation only worked after the profile arrived').toBe(false);
    });

    test('the dashboard hero is a skeleton until the profile is back, never the empty goal card', async ({
        page,
    }) => {
        const delayMs = { current: 0 };
        await installSlowProfile(page, delayMs);

        await page.addInitScript(RECORD_PAGE_FRAMES);
        await page.goto('/dashboard');
        await expect(page.getByText('Mocked User').first()).toBeVisible({ timeout: 30_000 });
        // The count and goals queries land after the profile, so wait for the hero to settle rather than
        // for a fixed time. A skeleton that never ends fails here.
        await expect(page.getByTestId('hero-skeleton')).toHaveCount(0, { timeout: 30_000 });
        await page.waitForTimeout(500);

        const frames = (await readPageFrames(page)).filter(frame => frame.nav);
        const beforeProfile = frames.filter(frame => frame.name !== 'Mocked User');

        expect(
            beforeProfile.filter(frame => frame.hero !== null && frame.hero !== 'skeleton'),
            'a real hero card rendered before the profile (and what it depends on) loaded'
        ).toEqual([]);
        expect(
            beforeProfile.some(frame => frame.hero === 'skeleton'),
            'expected the hero skeleton while the profile loaded'
        ).toBe(true);
        expect(frames.at(-1)?.hero, 'the hero never settled on a real card').not.toBe('skeleton');
        expect(frames.at(-1)?.hero).not.toBeNull();
    });

    test('a user who already set a direction never sees the empty goal card', async ({ page }) => {
        const delayMs = { current: 0 };
        await installSlowProfile(page, delayMs, {
            flags: { enableJourneys: { value: true } },
            seedStorage: SEEDED_GOAL,
        });

        await page.addInitScript(RECORD_PAGE_FRAMES);
        await page.goto('/dashboard');
        await expect(page.getByText('Mocked User').first()).toBeVisible({ timeout: 30_000 });
        // The count and goals queries land after the profile, so wait for the hero to settle rather than
        // for a fixed time. A skeleton that never ends fails here.
        await expect(page.getByTestId('hero-skeleton')).toHaveCount(0, { timeout: 30_000 });
        await page.waitForTimeout(500);

        const frames = (await readPageFrames(page)).filter(frame => frame.nav);

        expect(
            frames.filter(frame => frame.hero === 'empty-goal' || frame.hero === 'checklist'),
            'the empty goal card or the checklist rendered for a user who has a goal'
        ).toEqual([]);
        expect(frames.at(-1)?.hero).toBe('goal');
        await expect(page.getByText(GOAL_TITLE).first()).toBeVisible();
    });

    test('the Skills admin tab row is a placeholder until the role is known', async ({ page }) => {
        const delayMs = { current: 0 };
        await installSlowProfile(page, delayMs);

        await page.addInitScript(RECORD_PAGE_FRAMES);
        await page.goto('/skills');
        await expect(page.getByRole('button', { name: /admin panel/i })).toBeVisible({
            timeout: 30_000,
        });

        const frames = (await readPageFrames(page)).filter(frame => frame.skillsPlus);

        expect(
            frames.filter(frame => !frame.skillsAdminTab && !frame.skillsTabsSkeleton),
            'the Skills page showed no admin tab and no placeholder while the role was unknown'
        ).toEqual([]);
        expect(
            frames.some(frame => frame.skillsTabsSkeleton),
            'expected a tab-row placeholder while the profile loaded'
        ).toBe(true);
        expect(frames.at(-1)).toMatchObject({ skillsAdminTab: true, skillsTabsSkeleton: false });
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
