import { describe, expect, it } from 'vitest';

import {
    APP_BOOT_CHUNK,
    APP_INITIAL_CHUNK,
    APP_INTRO_SHARED_CHUNK,
    APP_LOGIN_CHUNK,
    CAPACITOR_DEVICE_CHUNK,
    createCodeSplitting,
    createManualChunks,
    staticClosure,
    packageOf,
    PARAGLIDE_MESSAGES_CHUNK,
    vendorChunkOf,
    type ChunkMeta,
    type ChunkModuleInfo,
    type GraphMeta,
} from './vendorChunks';

const nm = (path: string) => `/repo/node_modules/${path}`;
const app = (path: string) => `/repo/apps/learn-card-app/src/${path}`;

const metaFrom = (graph: Record<string, Partial<ChunkModuleInfo>>): ChunkMeta => ({
    getModuleInfo: id =>
        id in graph ? { importers: [], dynamicImporters: [], ...graph[id] } : null,
});

describe('packageOf', () => {
    it('reads plain and scoped package names from the innermost node_modules', () => {
        expect(packageOf(nm('swiper/shared/utils.mjs'))).toBe('swiper');
        expect(packageOf(nm('@sentry/react/build/esm/index.js'))).toBe('@sentry/react');
        expect(packageOf(nm('@sentry/react/node_modules/@sentry/core/build/esm/index.js'))).toBe(
            '@sentry/core'
        );
        expect(packageOf(app('index.tsx'))).toBeUndefined();
    });

    it('normalizes Windows separators in scoped names', () => {
        expect(packageOf('C:\\repo\\node_modules\\@sentry\\react\\build\\esm\\index.js')).toBe(
            '@sentry/react'
        );
    });
});

describe('vendorChunkOf', () => {
    it('groups by package name and scope prefix', () => {
        expect(vendorChunkOf(nm('react-dom/client.js'))).toBe('vendor-react');
        expect(vendorChunkOf(nm('@firebase/auth/dist/esm/index.js'))).toBe('vendor-firebase');
        expect(vendorChunkOf(nm('@sentry-internal/replay/build/index.js'))).toBe('vendor-sentry');
    });

    it('does not match a package that only shares a prefix', () => {
        expect(vendorChunkOf(nm('react-lottie/index.js'))).toBeUndefined();
        expect(vendorChunkOf(nm('swiperjs-extra/index.js'))).toBeUndefined();
    });

    it('leaves stylesheets and app code to the default chunking', () => {
        expect(vendorChunkOf(nm('swiper/modules/pagination.css'))).toBeUndefined();
        expect(vendorChunkOf(nm('@firebase/auth/dist/auth.css?inline'))).toBeUndefined();
        expect(vendorChunkOf(app('pages/login/LoginPage.tsx'))).toBeUndefined();
    });
});

describe('createManualChunks', () => {
    const manualChunks = () => createManualChunks({ paraglideBaseLocale: 'en' });

    it('puts the base locale and the message dispatchers in one chunk, not other locales', () => {
        const chunk = manualChunks();
        const meta = metaFrom({});
        expect(chunk(app('paraglide/messages/_index.js'), meta)).toBe(PARAGLIDE_MESSAGES_CHUNK);
        expect(chunk(app('paraglide/messages/en.js'), meta)).toBe(PARAGLIDE_MESSAGES_CHUNK);
        expect(chunk(app('paraglide/runtime.js'), meta)).toBe(PARAGLIDE_MESSAGES_CHUNK);
        expect(chunk(app('paraglide/messages/es.js'), meta)).toBeUndefined();
        expect(chunk(app('paraglide/messages.js'), meta)).toBeUndefined();
    });

    it('keeps modules a vendor only loads through import() out of its group', () => {
        const core = nm('@firebase/auth/dist/esm/index.js');
        const shims = nm('@firebase/auth/dist/esm/input-shims.js');
        const shimHelper = nm('@firebase/auth/dist/esm/index7.js');
        const shared = nm('@firebase/auth/dist/esm/helpers.js');
        const meta = metaFrom({
            [core]: { importers: [app('App.tsx')] },
            [shims]: { dynamicImporters: [core] },
            [shimHelper]: { importers: [shims] },
            [shared]: { importers: [shims, core] },
        });
        const chunk = manualChunks();
        expect(chunk(core, meta)).toBe('vendor-firebase');
        expect(chunk(shims, meta)).toBeUndefined();
        expect(chunk(shimHelper, meta)).toBeUndefined();
        expect(chunk(shared, meta)).toBe('vendor-firebase');
    });

    it('keeps a vendor module in its group when app code imports it lazily', () => {
        const swiper = nm('swiper/swiper-react.mjs');
        const meta = metaFrom({ [swiper]: { dynamicImporters: [app('pages/Carousel.tsx')] } });
        expect(manualChunks()(swiper, meta)).toBe('vendor-swiper');
    });

    it('survives import cycles inside a vendor', () => {
        const a = nm('@firebase/auth/dist/esm/a.js');
        const b = nm('@firebase/auth/dist/esm/b.js');
        const meta = metaFrom({
            [a]: { importers: [b], dynamicImporters: [nm('@firebase/auth/dist/esm/index.js')] },
            [b]: { importers: [a] },
        });
        const chunk = manualChunks();
        expect(chunk(a, meta)).toBe('vendor-firebase');
        expect(chunk(b, meta)).toBe('vendor-firebase');
    });
});

const graphFrom = (graph: Record<string, string[]>): ChunkMeta & GraphMeta => ({
    getModuleInfo: id =>
        id in graph ? { importers: [], dynamicImporters: [], importedIds: graph[id] } : null,
});

describe('staticClosure', () => {
    it('follows static imports through cycles and stops at excluded modules', () => {
        const meta = graphFrom({
            [app('a.ts')]: [app('b.ts'), app('shared.ts')],
            [app('b.ts')]: [app('a.ts'), app('c.ts')],
            [app('c.ts')]: [],
            [app('shared.ts')]: [app('deep.ts')],
            [app('deep.ts')]: [],
        });
        expect(staticClosure([app('a.ts')], meta, new Set([app('shared.ts')]))).toEqual(
            new Set([app('a.ts'), app('b.ts'), app('c.ts')])
        );
    });

    it('fails the build when a root is missing from the graph', () => {
        expect(() => staticClosure([app('Renamed.tsx')], graphFrom({}))).toThrow(
            /chunk root is not in the module graph/
        );
    });
});

describe('createCodeSplitting', () => {
    const entry = app('index.tsx');
    const routes = app('Routes.tsx');
    const intro = app('intro/IntroSlides.tsx');
    const login = app('pages/login/LoginPage.tsx');
    const meta = graphFrom({
        [entry]: [app('config.ts'), nm('react/index.js')],
        [app('config.ts')]: [],
        [routes]: [
            app('config.ts'),
            app('pages/Wallet.tsx'),
            app('svgs/Caret.tsx'),
            app('Routes.scss'),
            nm('react/index.js'),
        ],
        [app('pages/Wallet.tsx')]: [],
        [app('svgs/Caret.tsx')]: [],
        [app('Routes.scss')]: [],
        [intro]: [
            app('config.ts'),
            app('svgs/Caret.tsx'),
            app('intro/Slide.tsx'),
            app('Routes.scss'),
        ],
        [app('intro/Slide.tsx')]: [],
        [login]: [
            app('config.ts'),
            app('svgs/Caret.tsx'),
            app('pages/Wallet.tsx'),
            app('login/EmailForm.tsx'),
        ],
        [app('login/EmailForm.tsx')]: [],
        [nm('react/index.js')]: [],
        [app('pages/Lazy.tsx')]: [],
    });
    const { groups } = createCodeSplitting({
        paraglideBaseLocale: 'en',
        entryRoots: [entry],
        bootRoots: [routes],
        introRoots: [intro],
        loginRoots: [login],
    });
    const nameOf = (group: (typeof groups)[number], id: string) =>
        typeof group.name === 'string' ? group.name : group.name(id, meta);
    const initialGroup = groups.find(group => group.name === APP_INITIAL_CHUNK)!;
    const introGroup = groups[4];
    const deviceGroup = groups[5];
    const bootGroup = groups[6];
    const loginGroup = groups[7];

    it('lists vendors first, then lazy shared modules, the initial chunk, intro, device, boot, and login', () => {
        expect(groups.map(group => group.priority)).toEqual([6, 5, 5, 4, 3, 3, 2, 1]);
        expect(deviceGroup.name).toBe(CAPACITOR_DEVICE_CHUNK);
        expect(nameOf(groups[0], nm('react/index.js'))).toBe('vendor-react');
        expect(nameOf(groups[0], app('pages/Wallet.tsx'))).toBeNull();
        expect(initialGroup).toMatchObject({ tags: ['$initial'], priority: 4 });
        expect(groups[3]).toBe(initialGroup);
    });

    it('keeps the Paraglide dispatcher and learn-card-types out of the startup chunks', () => {
        const [dispatch, types] = [groups[1], groups[2]];
        expect((dispatch.test as RegExp).test(app('paraglide/messages.js'))).toBe(true);
        expect((dispatch.test as RegExp).test(app('paraglide/messages/en.js'))).toBe(false);
        expect((types.test as RegExp).test('/repo/packages/learn-card-types/src/lcn.ts')).toBe(
            true
        );
    });

    it('puts the boot graph minus the entry graph in the boot chunk', () => {
        expect(nameOf(bootGroup, routes)).toBe(APP_BOOT_CHUNK);
        expect(nameOf(bootGroup, app('pages/Wallet.tsx'))).toBe(APP_BOOT_CHUNK);
        expect(nameOf(bootGroup, app('config.ts'))).toBeNull();
        expect(nameOf(bootGroup, app('pages/Lazy.tsx'))).toBeNull();
        expect(nameOf(bootGroup, app('Routes.scss'))).toBeNull();
    });

    it('gives what the intro and the boot graph share their own chunk', () => {
        expect(nameOf(introGroup, app('svgs/Caret.tsx'))).toBe(APP_INTRO_SHARED_CHUNK);
        expect(nameOf(introGroup, app('Routes.scss'))).toBe(APP_INTRO_SHARED_CHUNK);
        // Intro-only code, boot-only code, and the entry's code stay out.
        expect(nameOf(introGroup, app('intro/Slide.tsx'))).toBeNull();
        expect(nameOf(introGroup, app('pages/Wallet.tsx'))).toBeNull();
        expect(nameOf(introGroup, routes)).toBeNull();
        expect(nameOf(introGroup, app('config.ts'))).toBeNull();
    });

    it('keeps login-only code out of the boot chunk and in its own chunk', () => {
        expect(nameOf(bootGroup, login)).toBeNull();
        expect(nameOf(bootGroup, app('login/EmailForm.tsx'))).toBeNull();
        expect(nameOf(loginGroup, login)).toBe(APP_LOGIN_CHUNK);
        expect(nameOf(loginGroup, app('login/EmailForm.tsx'))).toBe(APP_LOGIN_CHUNK);
        expect(nameOf(loginGroup, app('config.ts'))).toBeNull();
    });

    it('gives the Capacitor Device plugin its own chunk, above the boot group', () => {
        const test = deviceGroup.test as RegExp;
        expect(test.test(nm('@capacitor/device/dist/esm/index.js'))).toBe(true);
        expect(test.test(nm('@capacitor/device/dist/esm/web.js'))).toBe(true);
        expect(test.test(nm('@capacitor/device-extra/dist/esm/index.js'))).toBe(false);
        expect(test.test(nm('@capacitor/core/dist/index.js'))).toBe(false);
        expect(deviceGroup.includeDependenciesRecursively).toBe(false);
        expect(deviceGroup.priority).toBeGreaterThan(bootGroup.priority);
    });

    it('leaves stylesheets out of the initial chunk', () => {
        const test = initialGroup.test as (id: string) => boolean;
        expect(test(app('index.scss'))).toBe(false);
        expect(test(app('index.tsx'))).toBe(true);
    });
});
