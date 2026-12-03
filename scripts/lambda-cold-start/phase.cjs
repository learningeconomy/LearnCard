// Preloaded with NODE_OPTIONS=--require=/bench/phase.cjs inside the Lambda container.
// Prints `[cs] {...}` lines (ms since process start) so every cold-start number has a
// phase breakdown: handler module load, native addon load, WASM compile, first socket
// connects (DB/Redis/HTTP) and outbound hosts (to prove nothing leaves the bench).
const Module = require('node:module');
const net = require('node:net');
const { performance } = require('node:perf_hooks');

const now = () => Math.round(performance.now());
const emit = (event, data = {}) =>
    process.stderr.write(`[cs] ${JSON.stringify({ t: now(), event, ...data })}\n`);

emit('preload');

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
    const watched =
        /^\/var\/task\//.test(request) ||
        /didkit|neo4j-driver|mongodb|ioredis|twilio|google|firebase|@aws-sdk/.test(request);
    if (!watched) return originalLoad.apply(this, arguments);
    const start = performance.now();
    try {
        return originalLoad.apply(this, arguments);
    } finally {
        const ms = performance.now() - start;
        if (request.endsWith('.wasm')) emit('wasm.require', { request });
        if (ms >= 5) emit('require', { request, ms: Math.round(ms) });
    }
};

const originalDlopen = process.dlopen;
process.dlopen = function dlopen(module, filename) {
    const start = performance.now();
    try {
        return originalDlopen.apply(this, arguments);
    } finally {
        emit('dlopen', {
            file: filename.split('/').pop(),
            ms: Math.round(performance.now() - start),
        });
    }
};

for (const name of ['compile', 'instantiate']) {
    const original = WebAssembly[name];
    WebAssembly[name] = async function wasm(...args) {
        const start = performance.now();
        const bytes = (args[0]?.byteLength ?? args[0]?.module) ? undefined : undefined;
        const size = args[0] && typeof args[0].byteLength === 'number' ? args[0].byteLength : null;
        const caller = (new Error().stack || '')
            .split('\n')
            .slice(2, 4)
            .map(l => l.trim())
            .join(' | ')
            .slice(0, 200);
        emit(`wasm.${name}.start`, { size, caller });
        try {
            return await original.apply(this, args);
        } finally {
            emit(`wasm.${name}`, { ms: Math.round(performance.now() - start) });
        }
    };
}

const seen = new Set();
const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connect(...args) {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    const opts =
        typeof first === 'object' && first !== null ? first : { port: first, host: args[1] };
    const target = `${opts.host ?? opts.path ?? 'localhost'}:${opts.port ?? ''}`;
    if (!seen.has(target)) {
        seen.add(target);
        const started = now();
        emit('connect.start', { target });
        this.once('connect', () => emit('connect.done', { target, ms: now() - started }));
        this.once('error', error => emit('connect.error', { target, code: error.code }));
    }
    return originalConnect.apply(this, args);
};

// Diagnostic only (never in timed runs): BENCH_CPU_PROFILE_MS=<ms> samples the CPU from
// preload for that long and writes /prof/profile.cpuprofile.
if (process.env.BENCH_CPU_PROFILE_MS) {
    const inspector = require('node:inspector');
    const session = new inspector.Session();
    session.connect();
    session.post('Profiler.enable');
    session.post('Profiler.setSamplingInterval', { interval: 500 });
    session.post('Profiler.start');
    setTimeout(() => {
        session.post('Profiler.stop', (error, result) => {
            if (!error)
                require('node:fs').writeFileSync(
                    '/prof/profile.cpuprofile',
                    JSON.stringify(result.profile)
                );
            emit('profile.written', { error: error?.message });
        });
    }, Number(process.env.BENCH_CPU_PROFILE_MS));
}

// Experiment only: BENCH_FLUSH_COMPILE_CACHE_MS=<ms> flushes NODE_COMPILE_CACHE to disk after
// that long (the Lambda runtime never exits normally, so Node's exit-time flush never runs).
if (process.env.BENCH_FLUSH_COMPILE_CACHE_MS) {
    setTimeout(() => {
        Module.flushCompileCache?.();
        emit('compile-cache.flushed', { status: Module.getCompileCacheDir?.() });
    }, Number(process.env.BENCH_FLUSH_COMPILE_CACHE_MS));
}
