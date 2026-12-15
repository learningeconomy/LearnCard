type DockerGraphStartupSteps = {
    schemaInitialization: Promise<void>;
    waitForIndexes: () => Promise<void>;
    migrateLegacyContracts: () => Promise<void>;
};

const MAX_ATTEMPTS = 3;

const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

const isSchemaCompilationRace = (error: unknown): boolean => {
    const neo4jError = error as { code?: unknown; message?: unknown } | undefined;

    // Neo4j reports this particular schema-churn failure as non-retriable even
    // though it is temporary during startup. Do not retry other unknown errors.
    return (
        neo4jError?.code === 'Neo.DatabaseError.General.UnknownError' &&
        typeof neo4jError.message === 'string' &&
        neo4jError.message.includes(
            'Could not compile query due to insanely frequent schema changes'
        )
    );
};

/** Finish schema initialization and the idempotent migration before serving requests. */
export const initializeDockerGraph = async ({
    schemaInitialization,
    waitForIndexes,
    migrateLegacyContracts,
}: DockerGraphStartupSteps): Promise<void> => {
    await schemaInitialization;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
            // CREATE INDEX returns while population can still be running.
            await waitForIndexes();
            await migrateLegacyContracts();
            return;
        } catch (error) {
            if (!isSchemaCompilationRace(error) || attempt === MAX_ATTEMPTS) throw error;

            // A peer replica may still be updating schema; retry the idempotent
            // migration only for the observed compilation race, with bounded backoff.
            await wait(250 * attempt);
        }
    }
};
