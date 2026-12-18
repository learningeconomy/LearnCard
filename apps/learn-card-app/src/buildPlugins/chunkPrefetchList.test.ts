import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
    chunkPrefetchElementHtml,
    chunkPrefetchFiles,
    devChunkPrefetchList,
    PREFETCH_CHUNKS,
    type BundleChunk,
    type PrefetchChunkList,
} from './chunkPrefetchList';

const chunk = (
    fileName: string,
    imports: string[] = [],
    extra: Partial<BundleChunk> = {}
): [string, BundleChunk] => [fileName, { type: 'chunk', fileName, imports, ...extra }];

const css = (...files: string[]) => ({ viteMetadata: { importedCss: new Set(files) } });

const bundle = Object.fromEntries([
    chunk('assets/index.js', ['assets/vendor-react.js'], css('assets/index.css')),
    chunk('assets/vendor-react.js'),
    chunk('assets/Modal.js', ['assets/vendor-react.js', 'assets/PhoneForm.js'], {
        facadeModuleId: '/app/src/Modal.tsx',
        ...css('assets/index.css', 'assets/Modal.css'),
    }),
    chunk('assets/PhoneForm.js', ['assets/Modal.js'], css('assets/PhoneForm.css')),
]);

describe('chunkPrefetchFiles', () => {
    it("lists the module's chunk, its static imports and their CSS, minus what the entry loads", () => {
        expect(chunkPrefetchFiles(bundle, 'assets/index.js', '/app/src/Modal.tsx')).toEqual([
            'assets/Modal.js',
            'assets/PhoneForm.js',
            'assets/Modal.css',
            'assets/PhoneForm.css',
        ]);
    });

    it('is empty when no chunk is built for the module', () => {
        expect(chunkPrefetchFiles(bundle, 'assets/index.js', '/app/src/Missing.tsx')).toEqual([]);
    });

    it('matches a facadeModuleId with a Vite query string', () => {
        const withQuery = {
            ...bundle,
            'assets/Issue.js': {
                type: 'chunk' as const,
                fileName: 'assets/Issue.js',
                facadeModuleId: '/app/src/pages/issue/IssueCredentialPage.tsx?v=1',
                imports: ['assets/vendor-react.js'],
            },
        };
        expect(
            chunkPrefetchFiles(
                withQuery,
                'assets/index.js',
                '/app/src/pages/issue/IssueCredentialPage.tsx'
            )
        ).toEqual(['assets/Issue.js']);
    });

    it("uses the chunk that contains the module when it isn't the facade", () => {
        const shared = {
            ...bundle,
            'assets/shared.js': {
                type: 'chunk' as const,
                fileName: 'assets/shared.js',
                facadeModuleId: '/app/src/other/Wrapper.tsx',
                imports: ['assets/vendor-react.js'],
                modules: {
                    '/app/src/other/Wrapper.tsx': {},
                    '/app/src/pages/issue/IssueCredentialPage.tsx': {},
                },
            },
        };
        expect(
            chunkPrefetchFiles(
                shared,
                'assets/index.js',
                '/app/src/pages/issue/IssueCredentialPage.tsx'
            )
        ).toEqual(['assets/shared.js']);
    });

    it('is empty when the entry already loaded the module chunk', () => {
        const inEntry = {
            ...bundle,
            'assets/index.js': {
                ...bundle['assets/index.js'],
                imports: ['assets/vendor-react.js', 'assets/Issue.js'],
                modules: {
                    '/app/src/main.tsx': {},
                    '/app/src/pages/issue/IssueCredentialPage.tsx': {},
                },
            },
            'assets/Issue.js': {
                type: 'chunk' as const,
                fileName: 'assets/Issue.js',
                facadeModuleId: '/app/src/pages/issue/IssueCredentialPage.tsx',
                imports: ['assets/vendor-react.js'],
            },
        };
        expect(
            chunkPrefetchFiles(
                inEntry,
                'assets/index.js',
                '/app/src/pages/issue/IssueCredentialPage.tsx'
            )
        ).toEqual([]);
    });

    it('skips files any entry already loads (React Router loads route modules and the client entry)', () => {
        expect(
            chunkPrefetchFiles(
                bundle,
                ['assets/index.js', 'assets/PhoneForm.js'],
                '/app/src/Modal.tsx'
            )
        ).toEqual([]);
    });
});

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SRC_ROOT = join(APP_ROOT, 'src');
const SOURCE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs']);

const isTestOrStory = (file: string): boolean =>
    /\.(test|spec|stories)\./.test(file) || file.split(sep).includes('tests');

const walkSource = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const stat = statSync(full);
        if (stat.isDirectory()) {
            if (entry === 'node_modules' || entry === 'dist' || entry === 'build') continue;
            out.push(...walkSource(full));
            continue;
        }
        if (SOURCE_EXTS.has(extname(full)) && !isTestOrStory(full)) out.push(full);
    }
    return out;
};

/** Relative `from` / side-effect import specifiers. Skips `import type` and `import()`. */
const staticImportSpecifiers = (source: string): string[] => {
    const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const specs: string[] = [];
    const re = /(?:^|[\n;])\s*(?:import|export)\s+([\s\S]*?)['"]([^'"]+)['"]/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(stripped))) {
        const mid = match[1] ?? '';
        const specifier = match[2] ?? '';
        if (/^type\b/.test(mid.trim())) continue;
        if (mid.includes('(')) continue;
        specs.push(specifier);
    }
    return specs;
};

const resolveExisting = (fromFile: string, specifier: string): string | undefined => {
    if (!specifier.startsWith('.')) return undefined;
    const base = resolve(dirname(fromFile), specifier);
    const candidates = [
        base,
        `${base}.tsx`,
        `${base}.ts`,
        `${base}.jsx`,
        `${base}.js`,
        join(base, 'index.tsx'),
        join(base, 'index.ts'),
    ];
    return candidates.find(candidate => existsSync(candidate) && statSync(candidate).isFile());
};

const resolvePrefetchTarget = (
    fromFile: string,
    specifier: string,
    prefetchAbs: Map<string, string>
): string | undefined => {
    const resolved = resolveExisting(fromFile, specifier);
    return resolved ? prefetchAbs.get(resolved) : undefined;
};

const dynamicImportSpecifiers = (source: string): string[] => {
    const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    return [...stripped.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)].map(
        match => match[1] ?? ''
    );
};

describe('PREFETCH_CHUNKS split points', () => {
    it('treats a static import as a static specifier and ignores import() / import type', () => {
        expect(
            staticImportSpecifiers(
                "import AiSessionsContainer from '../../ai-sessions/AiSessionsContainer';\n"
            )
        ).toEqual(['../../ai-sessions/AiSessionsContainer']);
        expect(
            staticImportSpecifiers(
                "void import('../../ai-sessions/AiSessionsContainer').then(() => undefined);\n"
            )
        ).toEqual([]);
        expect(
            staticImportSpecifiers("import type { PrefetchChunkKey } from './chunkPrefetchList';\n")
        ).toEqual([]);
    });

    it('are not statically imported from reachable production source files', () => {
        // Unused wrappers (e.g. Tab2/Tab3) can still statically import a page; they
        // are not in the production graph, so Vite still emits a facade chunk.
        const prefetchAbs = new Map(
            Object.entries(PREFETCH_CHUNKS).map(([key, rel]) => [resolve(APP_ROOT, rel), key])
        );
        const files = walkSource(SRC_ROOT).map(file => resolve(file));
        const importedBySomeone = new Set<string>();
        const sources = new Map(files.map(file => [file, readFileSync(file, 'utf8')]));
        for (const [file, source] of sources) {
            for (const specifier of [
                ...staticImportSpecifiers(source),
                ...dynamicImportSpecifiers(source),
            ]) {
                const resolved = resolveExisting(file, specifier);
                if (resolved) importedBySomeone.add(resolve(resolved));
            }
        }

        const violations: string[] = [];
        for (const file of files) {
            if (prefetchAbs.has(file) || !importedBySomeone.has(file)) continue;
            const source = sources.get(file) ?? '';
            for (const specifier of staticImportSpecifiers(source)) {
                const key = resolvePrefetchTarget(file, specifier, prefetchAbs);
                if (key) {
                    violations.push(
                        `${file.slice(APP_ROOT.length + 1)} statically imports PREFETCH_CHUNKS['${key}'] via ${specifier}`
                    );
                }
            }
        }
        expect(violations).toEqual([]);
    });
});

describe('chunk prefetch element', () => {
    it('lists source modules in dev', () => {
        const list = devChunkPrefetchList('/');
        expect(Object.keys(list)).toEqual(Object.keys(PREFETCH_CHUNKS));
        expect(list['my-learncard']).toEqual([
            '/src/components/learncard/MyLearnCardModalContent.tsx',
        ]);
    });

    it('escapes < so the JSON cannot close the script element', () => {
        expect(
            chunkPrefetchElementHtml({ 'my-learncard': ['/a</script>.js'] } as PrefetchChunkList)
        ).toBe(
            '<script type="application/json" id="lc-chunk-prefetch">{"my-learncard":["/a\\u003c/script>.js"]}</script>'
        );
    });
});
