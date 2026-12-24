// Experiment (not shipped): load /var/task/lambda.js through vm.Script with a V8 code cache
// that was created AFTER a warm-up invocation, so it also holds the functions V8 compiled
// lazily during the first request (Node's NODE_COMPILE_CACHE only stores the top-level compile).
// V8_CACHE_FILE: cache path. V8_CACHE_WRITE_MS: write the cache that long after load.
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const vm = require('node:vm');

const file = path.join(__dirname, 'lambda.js');
const cacheFile = process.env.V8_CACHE_FILE;
let cachedData;
try {
    cachedData =
        cacheFile && !process.env.V8_CACHE_WRITE_MS ? fs.readFileSync(cacheFile) : undefined;
} catch {}
const script = new vm.Script(Module.wrap(fs.readFileSync(file, 'utf8')), {
    filename: file,
    cachedData,
    importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
});
process.stderr.write(
    `[cs] ${JSON.stringify({ event: 'v8cache', had: Boolean(cachedData), rejected: script.cachedDataRejected ?? null })}\n`
);
const target = new Module(file, module);
target.filename = file;
target.paths = Module._nodeModulePaths(path.dirname(file));
script
    .runInThisContext()
    .call(
        target.exports,
        target.exports,
        Module.createRequire(file),
        target,
        file,
        path.dirname(file)
    );
target.loaded = true;
module.exports = target.exports;

if (process.env.V8_CACHE_WRITE_MS) {
    setTimeout(() => {
        fs.writeFileSync(cacheFile, script.createCachedData());
        process.stderr.write(`[cs] ${JSON.stringify({ event: 'v8cache.written' })}\n`);
    }, Number(process.env.V8_CACHE_WRITE_MS));
}
