import { afterEach, describe, expect, it, vi } from 'vitest';

import { initializeDockerGraph } from './docker-graph-startup.helpers';

const deferred = (): { promise: Promise<void>; resolve: () => void } => {
    let resolve!: () => void;
    const promise = new Promise<void>(done => {
        resolve = done;
    });
    return { promise, resolve };
};

const schemaCompilationError = (): Error & { code: string; retriable: boolean } =>
    Object.assign(new Error('Could not compile query due to insanely frequent schema changes'), {
        code: 'Neo.DatabaseError.General.UnknownError',
        retriable: false,
    });

afterEach(() => {
    vi.useRealTimers();
});

describe('Docker graph startup', () => {
    it('waits for schema writes and index population before starting the migration', async () => {
        const schema = deferred();
        const indexes = deferred();
        const waitForIndexes = vi.fn(() => indexes.promise);
        const migrateLegacyContracts = vi.fn(async () => undefined);

        const startup = initializeDockerGraph({
            schemaInitialization: schema.promise,
            waitForIndexes,
            migrateLegacyContracts,
        });

        expect(waitForIndexes).not.toHaveBeenCalled();
        expect(migrateLegacyContracts).not.toHaveBeenCalled();

        schema.resolve();
        await vi.waitFor(() => expect(waitForIndexes).toHaveBeenCalledOnce());
        expect(migrateLegacyContracts).not.toHaveBeenCalled();

        indexes.resolve();
        await startup;
        expect(migrateLegacyContracts).toHaveBeenCalledOnce();
    });

    it('rechecks index readiness and retries an idempotent migration on schema churn', async () => {
        vi.useFakeTimers();
        const waitForIndexes = vi.fn(async () => undefined);
        const migrateLegacyContracts = vi
            .fn<() => Promise<void>>()
            .mockRejectedValueOnce(schemaCompilationError())
            .mockResolvedValue(undefined);

        const startup = initializeDockerGraph({
            schemaInitialization: Promise.resolve(),
            waitForIndexes,
            migrateLegacyContracts,
        });

        await vi.runAllTimersAsync();
        await startup;
        expect(waitForIndexes).toHaveBeenCalledTimes(2);
        expect(migrateLegacyContracts).toHaveBeenCalledTimes(2);
    });

    it('retries the index barrier itself if schema compilation is still contended', async () => {
        vi.useFakeTimers();
        const waitForIndexes = vi
            .fn<() => Promise<void>>()
            .mockRejectedValueOnce(schemaCompilationError())
            .mockResolvedValue(undefined);
        const migrateLegacyContracts = vi.fn(async () => undefined);

        const startup = initializeDockerGraph({
            schemaInitialization: Promise.resolve(),
            waitForIndexes,
            migrateLegacyContracts,
        });

        await vi.runAllTimersAsync();
        await startup;
        expect(waitForIndexes).toHaveBeenCalledTimes(2);
        expect(migrateLegacyContracts).toHaveBeenCalledOnce();
    });

    it('does not start the migration when schema initialization rejects', async () => {
        const failure = new Error('Schema initialization failed');
        const waitForIndexes = vi.fn(async () => undefined);
        const migrateLegacyContracts = vi.fn(async () => undefined);

        await expect(
            initializeDockerGraph({
                schemaInitialization: Promise.reject(failure),
                waitForIndexes,
                migrateLegacyContracts,
            })
        ).rejects.toBe(failure);
        expect(waitForIndexes).not.toHaveBeenCalled();
        expect(migrateLegacyContracts).not.toHaveBeenCalled();
    });

    it('fails startup if index readiness fails for another reason', async () => {
        const failure = new Error('Indexes failed to become online');
        const waitForIndexes = vi.fn(async () => {
            throw failure;
        });
        const migrateLegacyContracts = vi.fn(async () => undefined);

        await expect(
            initializeDockerGraph({
                schemaInitialization: Promise.resolve(),
                waitForIndexes,
                migrateLegacyContracts,
            })
        ).rejects.toBe(failure);
        expect(waitForIndexes).toHaveBeenCalledOnce();
        expect(migrateLegacyContracts).not.toHaveBeenCalled();
    });

    it('does not retry unrelated database errors', async () => {
        const failure = Object.assign(new Error('Other database error'), {
            code: 'Neo.DatabaseError.General.UnknownError',
        });
        const waitForIndexes = vi.fn(async () => undefined);
        const migrateLegacyContracts = vi.fn(async () => {
            throw failure;
        });

        await expect(
            initializeDockerGraph({
                schemaInitialization: Promise.resolve(),
                waitForIndexes,
                migrateLegacyContracts,
            })
        ).rejects.toBe(failure);
        expect(migrateLegacyContracts).toHaveBeenCalledOnce();
    });

    it('fails after the bounded retry budget instead of allowing startup', async () => {
        vi.useFakeTimers();
        const failure = schemaCompilationError();
        const waitForIndexes = vi.fn(async () => undefined);
        const migrateLegacyContracts = vi.fn(async () => {
            throw failure;
        });

        const startup = initializeDockerGraph({
            schemaInitialization: Promise.resolve(),
            waitForIndexes,
            migrateLegacyContracts,
        });
        const rejected = expect(startup).rejects.toBe(failure);
        await vi.runAllTimersAsync();
        await rejected;
        expect(waitForIndexes).toHaveBeenCalledTimes(3);
        expect(migrateLegacyContracts).toHaveBeenCalledTimes(3);
    });
});
