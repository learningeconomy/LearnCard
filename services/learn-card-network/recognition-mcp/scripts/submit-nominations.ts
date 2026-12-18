import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { createFridayRecognitionBrain as createScheduledRecognitionBrain } from '../src/brain';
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
    const brainUrl =
        process.env.RECOGNITION_NOMINATION_BRAIN_URL ?? process.env.RECOGNITION_FRIDAY_BRAIN_URL;
    const draftToken =
        process.env.RECOGNITION_NOMINATION_DRAFT_TOKEN ??
        process.env.RECOGNITION_FRIDAY_DRAFT_TOKEN;
    if (!nominationsFile || extraArgs.length || !brainUrl || !draftToken) {
        throw new Error(
            'Provide one nominations JSON file and set RECOGNITION_NOMINATION_BRAIN_URL and RECOGNITION_NOMINATION_DRAFT_TOKEN.'
        );
    }

    let input: unknown;
    try {
        input = JSON.parse(await readFile(nominationsFile, 'utf8'));
    } catch {
        throw new Error('Provide a readable nominations file containing valid JSON.');
    }

    const parsed = submission.safeParse(input);
    if (!parsed.success) {
        throw new Error(
            'Check the grant binding and nomination fields. Each entry needs a distinct key and recipient and badge pair.'
        );
    }

    const { binding, nominations } = parsed.data;
    const brain = createScheduledRecognitionBrain({
        brainUrl,
        binding,
        draftToken,
        runSecret:
            process.env.RECOGNITION_NOMINATION_RUN_SECRET ??
            process.env.RECOGNITION_FRIDAY_RUN_SECRET,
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
    const message = error instanceof Error ? error.message : 'Unknown error.';
    process.stderr.write(`Recognition nomination submission failed: ${message}\n`);
    process.exitCode = 1;
});
