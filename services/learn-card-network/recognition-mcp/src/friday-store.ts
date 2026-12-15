import { randomUUID } from 'node:crypto';
import { link, mkdir, open, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import type { FridayRunStore } from './friday-nominations';

const hasCode = (error: unknown, code: string): boolean =>
    error instanceof Error && (error as NodeJS.ErrnoException).code === code;

const read = async <T>(path: string): Promise<T | undefined> => {
    try {
        return JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
        if (!hasCode(error, 'ENOENT')) throw error;
    }
};

/** Store complete immutable records on a private persistent filesystem. */
export const createFridayFileStore = (directory: string): FridayRunStore => {
    const pathFor = (occurrence: string, kind: 'plan' | 'result'): string => {
        if (!/^[0-9a-f]{64}$/.test(occurrence)) throw new Error('Invalid Friday occurrence.');
        return join(directory, `${occurrence}.${kind}.json`);
    };

    const writeIfAbsent = async <T>(path: string, value: T): Promise<T> => {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const temporary = join(directory, `.${randomUUID()}.tmp`);
        const file = await open(temporary, 'wx', 0o600);
        try {
            try {
                await file.writeFile(JSON.stringify(value));
                await file.sync();
            } finally {
                await file.close();
            }
            // Publish only after the complete write. A second writer reads the winner.
            await link(temporary, path);
            return value;
        } catch (error) {
            if (!hasCode(error, 'EEXIST')) throw error;
            const existing = await read<T>(path);
            if (existing === undefined) throw error;
            return existing;
        } finally {
            await unlink(temporary);
        }
    };

    return {
        readPlan: occurrence => read(pathFor(occurrence, 'plan')),
        savePlanIfAbsent: (occurrence, plan) => writeIfAbsent(pathFor(occurrence, 'plan'), plan),
        readResult: occurrence => read(pathFor(occurrence, 'result')),
        saveResultIfAbsent: (occurrence, result) =>
            writeIfAbsent(pathFor(occurrence, 'result'), result),
    };
};
