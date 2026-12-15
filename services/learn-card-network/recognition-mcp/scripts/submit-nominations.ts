import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { createFridayRecognitionBrain } from '../src/brain';
import {
    RecognitionNominationBatchValidator,
    submitRecognitionNominations,
} from '../src/submit-nominations';

const submission = z.strictObject({
    binding: z.strictObject({ grantId: z.string().min(1), clientId: z.string().min(1) }),
    nominations: RecognitionNominationBatchValidator,
});

const run = async (): Promise<void> => {
    const [nominationsFile, ...extraArgs] = process.argv.slice(2);
    const brainUrl = process.env.RECOGNITION_FRIDAY_BRAIN_URL;
    const draftToken = process.env.RECOGNITION_FRIDAY_DRAFT_TOKEN;
    if (!nominationsFile || extraArgs.length || !brainUrl || !draftToken) {
        throw new Error(
            'Provide one nominations JSON file and set RECOGNITION_FRIDAY_BRAIN_URL and RECOGNITION_FRIDAY_DRAFT_TOKEN.'
        );
    }

    const { binding, nominations } = submission.parse(
        JSON.parse(await readFile(nominationsFile, 'utf8'))
    );
    const brain = createFridayRecognitionBrain({
        brainUrl,
        binding,
        draftToken,
        runSecret: process.env.RECOGNITION_FRIDAY_RUN_SECRET,
    });
    const result = await submitRecognitionNominations(
        brain,
        binding,
        nominations,
        AbortSignal.timeout(120_000)
    );
    process.stdout.write(`${JSON.stringify(result)}\n`);
};

void run().catch(error => {
    if (error instanceof Error) {
        process.stderr.write(`Recognition nomination submission failed: ${error.message}\n`);
    }
    process.exitCode = 1;
});
