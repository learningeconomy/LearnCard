// Attribute CPU self-time in a .cpuprofile to original packages using the bundle source map.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { SourceMapConsumer } = require('source-map');
const [profilePath, mapPath] = process.argv.slice(2);
const profile = JSON.parse(readFileSync(profilePath, 'utf8'));
const map = await new SourceMapConsumer(JSON.parse(readFileSync(mapPath, 'utf8')));
const dt = new Map();
for (let i = 0; i < profile.samples.length; i++) {
    const id = profile.samples[i];
    dt.set(id, (dt.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000);
}
const buckets = new Map();
const keyFor = node => {
    const { url, lineNumber, columnNumber, functionName } = node.callFrame;
    if (!url) return `(${functionName || 'native'})`;
    if (!url.includes('/var/task/lambda.js'))
        return (
            url
                .replace(/^.*node_modules\//, 'opt:')
                .split('/')
                .slice(0, 3)
                .join('/') || url
        );
    const pos = map.originalPositionFor({ line: lineNumber + 1, column: columnNumber });
    const src = pos.source ?? '?';
    const nm = src.lastIndexOf('node_modules/');
    if (nm >= 0) {
        const rest = src.slice(nm + 13).split('/');
        return rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
    }
    const m = src.match(
        /(packages\/[^/]+(?:\/[^/]+)?|services\/learn-card-network\/[^/]+\/(?:src\/[^/]+|[^/]+))/
    );
    return m ? m[1] : src;
};
for (const node of profile.nodes) {
    const ms = dt.get(node.id);
    if (!ms) continue;
    const key = keyFor(node);
    buckets.set(key, (buckets.get(key) ?? 0) + ms);
}
const total = [...buckets.values()].reduce((a, b) => a + b, 0);
console.log(`total sampled ms: ${total.toFixed(0)}`);
for (const [key, ms] of [...buckets].sort((a, b) => b[1] - a[1]).slice(0, 40))
    console.log(`${ms.toFixed(0).padStart(6)}  ${key}`);
