import { readFile } from 'node:fs/promises';

import { createRecognitionBrain } from '../src/brain';
import {
    runFridayRecognition,
    type FridayPullRequest,
    type FridaySchedule,
} from '../src/friday-nominations';
import { createFridayFileStore } from '../src/friday-store';

const readJson = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, 'utf8'));

const run = async (): Promise<void> => {
    const [scheduleFile, pullRequestsFile, stateDirectory] = process.argv.slice(2);
    const brainUrl = process.env.RECOGNITION_FRIDAY_BRAIN_URL;
    const token = process.env.RECOGNITION_FRIDAY_DRAFT_TOKEN;
    if (!scheduleFile || !pullRequestsFile || !stateDirectory || !brainUrl || !token) {
        throw new Error(
            'Provide the schedule JSON, merged-PR JSON, state directory, Brain URL, and draft token.'
        );
    }

    const testNow = process.env.RECOGNITION_FRIDAY_TEST_NOW;
    const now = testNow ? new Date(testNow) : new Date();
    if (
        testNow &&
        (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(brainUrl).hostname) ||
            !Number.isFinite(now.getTime()))
    ) {
        throw new Error('A simulated Friday time requires a valid date and loopback Brain URL.');
    }

    const schedule = await readJson<FridaySchedule>(scheduleFile);
    const brain = createRecognitionBrain({
        brainUrl,
        getBrainCredential: async binding =>
            binding.grantId === schedule.binding.grantId &&
            binding.clientId === schedule.binding.clientId
                ? token
                : null,
    });

    const result = await runFridayRecognition(
        {
            schedule,
            source: () => readJson<FridayPullRequest[]>(pullRequestsFile),
            store: createFridayFileStore(stateDirectory),
            brain,
        },
        now,
        AbortSignal.timeout(120_000)
    );
    process.stdout.write(`${JSON.stringify(result)}\n`);
};

void run().catch(error => {
    if (error instanceof Error) {
        process.stderr.write(`Friday Recognition run failed: ${error.message}\n`);
    }
    process.exitCode = 1;
});
