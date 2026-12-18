// esbuild plugin: bundle one copy of each package@version.
//
// Bun's hoisted install leaves many identical copies of the same package version nested under
// different parents (e.g. ~15 copies of @smithy/core@3.38.1 under the @aws-sdk/* packages).
// esbuild bundles every copy it reaches, so a Lambda bundle carried several MB of duplicate
// AWS SDK code that V8 had to parse and run at cold start. This plugin points every import of
// a given name@version at a single installed copy, the way `npm dedupe` would. Different
// versions are left alone.
const fs = require('node:fs');
const path = require('node:path');

const NM = `${path.sep}node_modules${path.sep}`;
const repoRoot = path.resolve(__dirname, '..');

const readPackage = dir => {
    try {
        const { name, version } = JSON.parse(
            fs.readFileSync(path.join(dir, 'package.json'), 'utf8')
        );
        return name && version ? `${name}@${version}` : undefined;
    } catch {
        return undefined;
    }
};

// name@version -> every real directory it's installed in.
const indexInstalledPackages = () => {
    const copies = new Map();
    const seen = new Set();
    const walk = nodeModules => {
        let entries;
        try {
            entries = fs.readdirSync(nodeModules, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            if (entry.name.startsWith('.')) continue;
            const dirs = entry.name.startsWith('@')
                ? fs
                      .readdirSync(path.join(nodeModules, entry.name))
                      .map(child => path.join(nodeModules, entry.name, child))
                : [path.join(nodeModules, entry.name)];
            for (const dir of dirs) {
                let real;
                try {
                    real = fs.realpathSync(dir);
                } catch {
                    continue;
                }
                if (seen.has(real)) continue;
                seen.add(real);
                const key = readPackage(real);
                if (key && real.includes(NM)) {
                    if (!copies.has(key)) copies.set(key, []);
                    copies.get(key).push(real);
                }
                walk(path.join(real, 'node_modules'));
            }
        }
    };
    walk(path.join(repoRoot, 'node_modules'));
    // Pick the shallowest copy (then alphabetical) so the choice doesn't depend on build order.
    const canonical = new Map();
    const names = new Set();
    for (const [key, dirs] of copies) {
        if (dirs.length < 2) continue;
        names.add(key.slice(0, key.lastIndexOf('@')));
        const [first] = dirs.sort(
            (a, b) => a.split(path.sep).length - b.split(path.sep).length || a.localeCompare(b)
        );
        for (const dir of dirs) if (dir !== first) canonical.set(dir, first);
    }
    return { canonical, names };
};

const dedupeNodeModulesPlugin = {
    name: 'dedupe-node-modules',
    setup(build) {
        const { canonical, names } = indexInstalledPackages();
        if (names.size === 0) return;
        // Only intercept packages that actually have duplicate copies; build.resolve round
        // trips for every bare import would add tens of seconds to a service build.
        const escape = name => name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
        const filter = new RegExp(`^(${[...names].map(escape).join('|')})(/|$)`);
        // Cheap Node-style lookup: which installed copy would this import hit?
        const lookupCache = new Map();
        const installedDir = (name, fromDir) => {
            const key = `${name}\0${fromDir}`;
            if (lookupCache.has(key)) return lookupCache.get(key);
            let found;
            for (let dir = fromDir; ; dir = path.dirname(dir)) {
                const candidate = path.join(dir, 'node_modules', name);
                if (fs.existsSync(path.join(candidate, 'package.json'))) {
                    found = fs.realpathSync(candidate);
                    break;
                }
                if (path.dirname(dir) === dir) break;
            }
            lookupCache.set(key, found);
            return found;
        };
        build.onResolve({ filter }, async args => {
            if (args.pluginData?.dedupeNodeModules || !args.resolveDir) return undefined;
            const name = args.path
                .split('/')
                .slice(0, args.path.startsWith('@') ? 2 : 1)
                .join('/');
            const dir = installedDir(name, args.resolveDir);
            const target = dir && canonical.get(dir);
            // Not a duplicate: let esbuild resolve it natively (build.resolve is slow).
            if (!target) return undefined;
            // Resolve from the canonical copy's parent so esbuild picks the same entry
            // (exports conditions, main fields) it would have picked in the duplicate.
            const result = await build.resolve(args.path, {
                kind: args.kind,
                importer: args.importer,
                resolveDir: path.dirname(
                    path.dirname(name.includes('/') ? path.dirname(target) : target)
                ),
                pluginData: { dedupeNodeModules: true },
            });
            if (result.errors.length > 0) return undefined;
            return result;
        });
    },
};

module.exports = { dedupeNodeModulesPlugin };
