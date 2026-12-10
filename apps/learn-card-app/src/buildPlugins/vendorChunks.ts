/**
 * Chunk groups for the production build (build.rollupOptions.output.codeSplitting). The vendor
 * groups below are the first group; createCodeSplitting adds the app groups.
 *
 * Vite 8 bundles with Rolldown, which only accepts the function form for manual chunks. The old object form named
 * a few packages per vendor chunk and Rollup pulled in their static dependencies. This keeps the
 * same groups, plus three things the startup bundle needs under Rolldown:
 *
 * - Stylesheets stay out of vendor groups. A CSS module is a side-effect import, so grouping
 *   swiper's CSS with swiper's JS made every importer load all of swiper at startup.
 * - Modules a vendor only loads through import() (Ionic's input shims, swipe-back, status tap)
 *   stay out of the group, as they were under Rollup.
 * - Paraglide's base-locale messages and the dispatchers that call them share one chunk. Split
 *   apart, the dispatcher chunk imports ~8k names from the locale chunk, ~65 KB gzip of
 *   import/export lists on the startup path.
 */

/** The parts of Rolldown's module info this reads. */
export type ChunkModuleInfo = {
    importers: readonly string[];
    dynamicImporters: readonly string[];
};

export type ChunkMeta = {
    getModuleInfo: (id: string) => ChunkModuleInfo | null;
};

const VENDOR_CHUNKS: Record<string, readonly string[]> = {
    'vendor-react': ['react', 'react-dom', 'react-router', 'react-router-dom', 'scheduler'],
    'vendor-ionic': ['@ionic/react', '@ionic/react-router', '@ionic/core'],
    'vendor-firebase': ['firebase', '@firebase'],
    'vendor-sentry': ['@sentry', '@sentry-internal'],
    'vendor-launchdarkly': ['launchdarkly-react-client-sdk', 'launchdarkly-js-client-sdk'],
    'vendor-swiper': ['swiper'],
    'vendor-lottie': ['react-lottie-player'],
    'vendor-tanstack': ['@tanstack/react-query', '@tanstack/query-core'],
};

export const PARAGLIDE_MESSAGES_CHUNK = 'paraglide-messages';

const PACKAGE_IN_PATH = /[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/g;
const STYLESHEET = /\.(?:css|scss|sass|less)(?:\?|$)/;

/** npm package that owns a module id (the innermost node_modules), or undefined for app code. */
export const packageOf = (id: string): string | undefined => {
    let name: string | undefined;
    for (const match of id.matchAll(PACKAGE_IN_PATH)) name = match[1].replace(/\\/g, '/');
    return name;
};

/** Vendor group for a module id by package name alone; undefined for app code and stylesheets. */
export const vendorChunkOf = (id: string): string | undefined => {
    if (STYLESHEET.test(id)) return undefined;
    const pkg = packageOf(id);
    if (!pkg) return undefined;
    for (const [chunk, packages] of Object.entries(VENDOR_CHUNKS)) {
        if (packages.some(p => pkg === p || pkg.startsWith(`${p}/`))) return chunk;
    }
    return undefined;
};

/**
 * Creates the manualChunks function. `paraglideBaseLocale` is the locale Paraglide keeps static
 * (project.inlang baseLocale); the other locales load lazily and keep their own chunks.
 */
export const createManualChunks = ({ paraglideBaseLocale }: { paraglideBaseLocale: string }) => {
    const paraglideStartup = new RegExp(
        String.raw`[\\/]paraglide[\\/](?:runtime|registry|messages[\\/](?:_index|${paraglideBaseLocale}))\.js$`
    );
    const lazyOnly = new Map<string, boolean>();

    // True when every way to reach `id` goes through an import() inside the same vendor group.
    const onlyLoadedLazily = (id: string, group: string, meta: ChunkMeta): boolean => {
        const known = lazyOnly.get(id);
        if (known !== undefined) return known;
        lazyOnly.set(id, false); // cycles: assume reachable until shown otherwise
        const info = meta.getModuleInfo(id);
        const result =
            !!info &&
            info.dynamicImporters.length + info.importers.length > 0 &&
            info.importers.every(
                importer =>
                    vendorChunkOf(importer) === group && onlyLoadedLazily(importer, group, meta)
            ) &&
            info.dynamicImporters.every(importer => vendorChunkOf(importer) === group);
        lazyOnly.set(id, result);
        return result;
    };

    return (id: string, meta: ChunkMeta): string | undefined => {
        if (paraglideStartup.test(id)) return PARAGLIDE_MESSAGES_CHUNK;
        const vendor = vendorChunkOf(id);
        if (!vendor || onlyLoadedLazily(id, vendor, meta)) return undefined;
        return vendor;
    };
};

/** The parts of Rolldown's chunking context the boot group reads. */
export type GraphMeta = {
    getModuleInfo: (id: string) => { importedIds: readonly string[] } | null;
};

/** One `output.codeSplitting` group (the subset of Rolldown's options used here). */
export type CodeSplittingGroup = {
    name: string | ((id: string, meta: ChunkMeta & GraphMeta) => string | null);
    test?: RegExp | ((id: string) => boolean);
    tags?: '$initial'[];
    includeDependenciesRecursively?: boolean;
    priority: number;
};

export const APP_INITIAL_CHUNK = 'app-initial';
export const APP_BOOT_CHUNK = 'app-boot';
export const APP_INTRO_SHARED_CHUNK = 'app-intro-shared';
export const APP_LOGIN_CHUNK = 'app-login';
export const CAPACITOR_DEVICE_CHUNK = 'capacitor-device';

// The Capacitor Device plugin and its web implementation. On a fresh native install with no saved
// language, the entry's detectInitialLocale loads it with import() while the intro opens. The
// plugin is also a static import of boot code (versionInfo.helpers), so without its own group it
// lands in app-boot and that one import() pulls all of app-boot and its CSS before the first slide.
const CAPACITOR_DEVICE_MODULE = /[\\/]node_modules[\\/]@capacitor[\\/]device[\\/]/;

// Side-effect-free modules the startup graph imports but only lazy code uses. Under the
// app-initial group, Rolldown would pull them into the entry as dependencies. Their own groups
// keep them out, and they still load with the boot chunk that uses them.
const LAZY_SHARED_CHUNKS: Record<string, RegExp> = {
    'paraglide-dispatch': /[\\/]src[\\/]paraglide[\\/]messages\.js$/,
    'learn-card-types': /[\\/]packages[\\/]learn-card-types[\\/]src[\\/]/,
};

/** Static-import closure of `roots`, minus `exclude`. Throws on a missing root, so renaming one fails the build. */
export const staticClosure = (
    roots: readonly string[],
    meta: GraphMeta,
    exclude: ReadonlySet<string> = new Set()
): Set<string> => {
    const seen = new Set<string>();
    const stack = roots.map(root => {
        if (!meta.getModuleInfo(root)) {
            throw new Error(`[codeSplitting] chunk root is not in the module graph: ${root}`);
        }
        return root;
    });
    while (stack.length > 0) {
        const id = stack.pop()!;
        if (seen.has(id) || exclude.has(id)) continue;
        const info = meta.getModuleInfo(id);
        if (!info) continue;
        seen.add(id);
        stack.push(...info.importedIds);
    }
    return seen;
};

/**
 * Creates build.rollupOptions.output.codeSplitting. Groups, highest priority first:
 *
 * 1. The vendor and Paraglide startup chunks from createManualChunks, unchanged.
 * 2. Side-effect-free modules that only lazy code uses (LAZY_SHARED_CHUNKS).
 * 3. `app-initial`: the rest of the entry's static graph, in one chunk instead of dozens.
 * 4. `app-intro-shared`: modules the native intro slides (`introRoots`) share with the boot graph,
 *    such as `SlimCaretRight`. The first slide renders before `FullApp` loads, so these must not
 *    sit in `app-boot`. The intro chunk and `app-boot` both import this chunk instead.
 * 5. `capacitor-device`: the Capacitor Device plugin and its web implementation, kept out of
 *    `app-boot` so the intro's locale detection can load it without loading boot.
 * 6. `app-boot`: the static graph of `bootRoots`, the lazy modules every launch loads right after
 *    the entry (FullApp, Routes, and the dashboard and wallet pages AppRouter preloads), minus the
 *    static graph of `entryRoots`. Without this group, Rolldown splits that graph by which lazy
 *    entries share each module, and a logged-out page load fetched ~400 chunks, most under 4 KB.
 *    Subtracting the entry's graph also leaves out modules it imports that tree-shaking moved to
 *    lazy chunks.
 * 7. `app-login`: the static graph of `loginRoots` that the groups above didn't take. Only /login
 *    needs it, so a signed-in cold load of /dashboard never fetches the login forms. It stays one
 *    chunk so /login still loads in a handful of requests.
 *
 * Everything else (lazy routes and modals) keeps Rolldown's default chunking.
 */
export const createCodeSplitting = ({
    paraglideBaseLocale,
    entryRoots,
    bootRoots,
    introRoots,
    loginRoots,
}: {
    paraglideBaseLocale: string;
    entryRoots: readonly string[];
    bootRoots: readonly string[];
    introRoots: readonly string[];
    loginRoots: readonly string[];
}): { groups: CodeSplittingGroup[] } => {
    const manualChunks = createManualChunks({ paraglideBaseLocale });
    let entry: Set<string> | undefined;
    let boot: Set<string> | undefined;
    let introShared: Set<string> | undefined;
    let login: Set<string> | undefined;
    const entryGraph = (meta: GraphMeta) => (entry ??= staticClosure(entryRoots, meta));
    const bootGraph = (meta: GraphMeta) =>
        (boot ??= staticClosure(bootRoots, meta, entryGraph(meta)));

    return {
        groups: [
            { name: (id, meta) => manualChunks(id, meta) ?? null, priority: 6 },
            ...Object.entries(LAZY_SHARED_CHUNKS).map(([name, test]) => ({
                name,
                test,
                priority: 5,
            })),
            {
                name: APP_INITIAL_CHUNK,
                tags: ['$initial'],
                test: (id: string) => !STYLESHEET.test(id),
                priority: 4,
            },
            {
                // Stylesheets included: a stylesheet both graphs import (swiper's pagination.css)
                // otherwise falls into app-boot, and the intro chunk would import it for that.
                name: (id, meta) => {
                    introShared ??= new Set(
                        [...staticClosure(introRoots, meta, entryGraph(meta))].filter(module =>
                            bootGraph(meta).has(module)
                        )
                    );
                    return introShared.has(id) ? APP_INTRO_SHARED_CHUNK : null;
                },
                priority: 3,
            },
            {
                name: CAPACITOR_DEVICE_CHUNK,
                test: CAPACITOR_DEVICE_MODULE,
                // Only the plugin's own modules. Its dependency @capacitor/core stays where it is.
                includeDependenciesRecursively: false,
                priority: 3,
            },
            {
                name: (id, meta) => {
                    if (STYLESHEET.test(id)) return null;
                    return bootGraph(meta).has(id) ? APP_BOOT_CHUNK : null;
                },
                priority: 2,
            },
            {
                name: (id, meta) => {
                    if (STYLESHEET.test(id)) return null;
                    login ??= staticClosure(loginRoots, meta, entryGraph(meta));
                    return login.has(id) ? APP_LOGIN_CHUNK : null;
                },
                priority: 1,
            },
        ],
    };
};
