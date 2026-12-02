import json from '@rollup/plugin-json';
import esbuild from 'rollup-plugin-esbuild';
import { readFileSync } from 'node:fs';

const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Ink 3 (react-reconciler 0.26) only works with React <= 18, but in the monorepo bun hoists the
// workspace's React 19 to the root, where ink/react-reconciler resolve it. Pin every `react`
// request made by the CLI to the React 18 copy that this package declares. This must live in the
// banner because rollup hoists all external `require()` calls above any module code.
const pinReact18 = `
const Module = require('module');
const reactEntry = require.resolve('react', { paths: [__dirname] });
const reactDir = require('path').dirname(reactEntry);
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
    if (request === 'react' || request.startsWith('react/')) {
        return resolveFilename.call(this, require('path').join(reactDir, request.slice(5) || 'index.js'), ...args);
    }
    return resolveFilename.call(this, request, ...args);
};
`;

export default [
    {
        input: ['cli/index.tsx'],
        output: [
            {
                file: packageJson.bin,
                format: 'cjs',
                banner: `#!/usr/bin/env node${pinReact18}`,
            },
        ],
        plugins: [json(), esbuild()],
    },
];
