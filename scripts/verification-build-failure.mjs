import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

// Docker logs can contain credentials, URLs and application output. Return only these fixed
// signature labels; a match is a diagnostic clue, not proof of the underlying cause.
const signatures = [
    ['daemon-unavailable', /cannot connect to the docker daemon/i],
    ['disk-full', /no space left on device/i],
    ['dns-failure', /\blookup\s+[^\s:]+(?:\s+on\s+[^\s:]+(?::\d+)?)?:\s+no such host\b/i],
    [
        'registry-auth',
        /\b(?:unauthorized: authentication required|denied: requested access to the resource is denied)\b/i,
    ],
    [
        'registry-rate-limit',
        /\b(?:toomanyrequests|too many requests: you have reached your (?:unauthenticated|pull) rate limit)\b/i,
    ],
    [
        'tls-certificate',
        /\bx509: certificate (?:signed by unknown authority|has expired or is not yet valid)\b/i,
    ],
    ['connection-timeout', /\b(?:i\/o timeout|context deadline exceeded)\b/i],
    ['connection-refused', /\bconnect: connection refused\b/i],
];
const maxBytes = 1024 * 1024;

const isFailedBuildStep = line => {
    const processStart = line.search(/\bprocess /i);
    if (processStart < 0) return false;
    const suffix = ' did not complete successfully: exit code: ';
    const suffixStart = line.toLowerCase().indexOf(suffix, processStart + 8);
    return suffixStart > processStart + 8 && /^\d+\b/.test(line.slice(suffixStart + suffix.length));
};

/** Read only the final MiB of the private Docker log and return fixed diagnostic values. */
export const classifyVerificationBuildFailure = async path => {
    let file;
    try {
        // Never follow a substituted symlink or block on a pipe in the private evidence directory.
        file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
        const info = await file.stat();
        if (!info.isFile()) return { status: 'unavailable', categories: [] };
        if (info.size === 0) return { status: 'empty', categories: [] };
        const length = Math.min(info.size, maxBytes);
        const bytes = Buffer.alloc(length);
        let read = 0;
        while (read < length) {
            const result = await file.read(bytes, read, length - read, info.size - length + read);
            if (!result.bytesRead) break;
            read += result.bytesRead;
        }
        if (!read) return { status: 'empty', categories: [] };
        const lines = bytes
            .toString('utf8', 0, read)
            .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
            .split(/[\r\n]+/);
        // A truncated first line can begin in the middle of an unrelated message.
        if (info.size > maxBytes) lines.shift();
        const errors = lines.filter(
            line =>
                /\b(?:error|failed)\b/i.test(line) ||
                /^cannot connect to the docker daemon\b/i.test(line)
        );
        const categories = signatures.flatMap(([category, pattern]) =>
            errors.some(line => pattern.test(line)) ? [category] : []
        );
        if (errors.some(isFailedBuildStep)) categories.push('build-step-failed');
        return { status: categories.length ? 'classified' : 'unknown', categories };
    } catch (error) {
        return { status: error?.code === 'ENOENT' ? 'missing' : 'unavailable', categories: [] };
    } finally {
        await file?.close().catch(() => {});
    }
};
