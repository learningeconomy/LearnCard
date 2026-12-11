import { setTimeout as delay } from 'node:timers/promises';
import { neogma } from '@instance';

type Neo4jSchemaError = {
    code?: string;
    retriable?: boolean;
};

const MAX_ATTEMPTS = 5;

const runSchemaQuery = async (query: string): Promise<void> => {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
            await neogma.queryRunner.run(query);
            return;
        } catch (error) {
            const schemaError = error as Neo4jSchemaError | undefined;
            // Concurrent starts can race to create the same rule.
            if (schemaError?.code === 'Neo.ClientError.Schema.EquivalentSchemaRuleAlreadyExists')
                return;
            const retry =
                schemaError?.retriable === true ||
                schemaError?.code === 'Neo.TransientError.Transaction.DeadlockDetected';
            if (!retry || attempt === MAX_ATTEMPTS) throw error;

            await delay(100 * attempt);
        }
    }
};

/** Share a setup attempt across callers. Cache success, but let later callers retry failure. */
export const createSchemaInitializer = (queries: readonly string[]): (() => Promise<void>) => {
    let readiness: Promise<void> | undefined;
    const initialize = async (): Promise<void> => {
        for (const query of queries) await runSchemaQuery(query);
    };
    return () =>
        (readiness ??= initialize().catch(error => {
            readiness = undefined;
            throw error;
        }));
};
