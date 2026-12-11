import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RecognitionDraftReceipt } from '@learncard/types';

import {
    runFridayRecognition,
    type FridayPullRequest,
    type FridayRunnerOptions,
    type FridaySchedule,
} from './friday-nominations';
import { createFridayFileStore } from './friday-store';

const schedule: FridaySchedule = {
    id: 'engineering-recognition',
    hourUTC: 15,
    repository: 'sample/engineering',
    boostId: 'abccba00-6dc8-429f-98ec-5735f85841ff',
    nominationLabel: 'recognition:l4',
    contributorProfiles: { Alex: 'engineer-alex', Jay: 'engineer-jay' },
    binding: { clientId: 'friday-job', grantId: 'exact-org-draft-grant' },
};

const pull = (number: number, attributes?: Partial<FridayPullRequest>): FridayPullRequest => ({
    repository: schedule.repository,
    number,
    mergedAt: '2026-12-03T18:00:00Z',
    authorLogin: 'alex',
    labels: [schedule.nominationLabel],
    ...attributes,
});

const friday = new Date('2026-12-04T15:10:00Z');
let stateDirectory: string;

beforeEach(async () => {
    stateDirectory = await mkdtemp(join(tmpdir(), 'learncard-recognition-friday-'));
});

afterEach(async () => {
    await rm(stateDirectory, { recursive: true, force: true });
});

const createHarness = (fixtures: FridayPullRequest[]) => {
    const drafts = new Map<string, RecognitionDraftReceipt>();
    const batch = { batchId: randomUUID(), expiresAt: '2026-12-05T15:10:00Z', draftCount: 2 };
    const source = vi.fn<FridayRunnerOptions['source']>().mockResolvedValue(fixtures);
    const brain = {
        draftRecognition: vi.fn<FridayRunnerOptions['brain']['draftRecognition']>(
            async (_binding, input) => {
                const key = input.idempotencyKey!;
                const receipt = drafts.get(key) ?? {
                    draftId: randomUUID(),
                    expiresAt: '2026-12-04T16:10:00Z',
                };
                drafts.set(key, receipt);
                return receipt;
            }
        ),
        assembleBatch: vi
            .fn<FridayRunnerOptions['brain']['assembleBatch']>()
            .mockResolvedValue({ ...batch, nominations: [] }),
    };
    const options = (): FridayRunnerOptions => ({
        schedule,
        source,
        brain,
        store: createFridayFileStore(stateDirectory),
    });
    return { drafts, batch, source, brain, options };
};

describe('Friday Recognition nominations', () => {
    it('does nothing outside the configured Friday window', async () => {
        const harness = createHarness([pull(10)]);
        for (const at of [
            '2026-12-03T15:00:00Z',
            '2026-12-04T14:59:59Z',
            '2026-12-04T15:30:00Z',
            '2026-12-05T15:10:00Z',
        ]) {
            await expect(runFridayRecognition(harness.options(), new Date(at))).resolves.toEqual({
                status: 'not_due',
            });
        }
        expect(harness.source).not.toHaveBeenCalled();
        expect(harness.brain.draftRecognition).not.toHaveBeenCalled();
    });

    it('groups eligible evidence with explicit identity mappings and persists one batch', async () => {
        const harness = createHarness([
            pull(33),
            pull(21, { mergedAt: '2026-11-27T15:00:00Z' }),
            pull(33),
            pull(55, { authorLogin: 'JaY' }),
            pull(90, { mergedAt: '2026-12-04T15:00:00Z' }),
            pull(91, { mergedAt: '2026-11-27T14:59:59Z' }),
            pull(92, { repository: 'outside/engineering' }),
            pull(93, { authorLogin: 'unknown-user' }),
            pull(94, { labels: [] }),
        ]);

        const result = await runFridayRecognition(harness.options(), friday);
        expect(result).toEqual({
            status: 'awaiting_approval',
            window: {
                repository: schedule.repository,
                mergedFrom: '2026-11-27T15:00:00.000Z',
                mergedBefore: '2026-12-04T15:00:00.000Z',
            },
            batch: harness.batch,
        });
        expect(harness.brain.draftRecognition.mock.calls).toEqual([
            [
                schedule.binding,
                {
                    boostId: schedule.boostId,
                    recipientProfileId: 'engineer-alex',
                    evidenceRefs: [
                        'https://github.com/sample/engineering/pull/21',
                        'https://github.com/sample/engineering/pull/33',
                    ],
                    idempotencyKey: expect.stringMatching(/^[0-9a-f]{64}$/),
                },
                undefined,
            ],
            [
                schedule.binding,
                {
                    boostId: schedule.boostId,
                    recipientProfileId: 'engineer-jay',
                    evidenceRefs: ['https://github.com/sample/engineering/pull/55'],
                    idempotencyKey: expect.stringMatching(/^[0-9a-f]{64}$/),
                },
                undefined,
            ],
        ]);
        expect(harness.brain.assembleBatch).toHaveBeenCalledWith(
            schedule.binding,
            { draftIds: [...harness.drafts.values()].map(draft => draft.draftId) },
            undefined
        );

        // A new runner process and source view get the same result without writing again.
        harness.source.mockResolvedValue([pull(100)]);
        await expect(runFridayRecognition(harness.options(), friday)).resolves.toEqual(result);
        expect(harness.source).toHaveBeenCalledOnce();
        expect(harness.brain.draftRecognition).toHaveBeenCalledTimes(2);
        expect(harness.brain.assembleBatch).toHaveBeenCalledOnce();
    });

    it.each([
        { status: 'awaiting_approval', statuses: ['approved', 'pending'], approvedCount: 1 },
        { status: 'approved', statuses: ['approved', 'approved'], approvedCount: 2 },
    ] as const)(
        'reports $status after Brain processes the batch',
        async ({ status, statuses, approvedCount }) => {
            const harness = createHarness([pull(10), pull(11, { authorLogin: 'jay' })]);
            harness.brain.assembleBatch.mockImplementation(async (_binding, { draftIds }) => ({
                ...harness.batch,
                nominations: draftIds.map((draftId, index) => ({
                    draftId,
                    recipientProfileId: index === 0 ? 'engineer-alex' : 'engineer-jay',
                    status: statuses[index]!,
                })),
            }));

            await expect(runFridayRecognition(harness.options(), friday)).resolves.toMatchObject({
                status,
                batch: { ...harness.batch, approvedCount },
            });
        }
    );

    it('replays the frozen plan after a draft write succeeded but its response was lost', async () => {
        const harness = createHarness([pull(21), pull(55, { authorLogin: 'jay' })]);
        const createDraft = harness.brain.draftRecognition.getMockImplementation()!;
        harness.brain.draftRecognition.mockImplementationOnce(async (...args) => {
            await createDraft(...args);
            throw new Error('Connection closed during draft');
        });

        await expect(runFridayRecognition(harness.options(), friday)).rejects.toThrow(
            'Connection closed during draft'
        );
        expect(harness.brain.assembleBatch).not.toHaveBeenCalled();

        harness.source.mockRejectedValue(new Error('The next source scan cannot complete'));
        await expect(runFridayRecognition(harness.options(), friday)).resolves.toMatchObject({
            status: 'awaiting_approval',
            batch: harness.batch,
        });
        expect(harness.drafts.size).toBe(2);
        expect(harness.source).toHaveBeenCalledOnce();
        expect(harness.brain.draftRecognition.mock.calls[0]).toEqual(
            harness.brain.draftRecognition.mock.calls[1]
        );
    });

    it('does not transfer a frozen occurrence to another grant', async () => {
        const harness = createHarness([pull(21)]);
        harness.brain.draftRecognition.mockRejectedValueOnce(new Error('Retry later'));
        await expect(runFridayRecognition(harness.options(), friday)).rejects.toThrow(
            'Retry later'
        );

        await expect(
            runFridayRecognition(
                {
                    ...harness.options(),
                    schedule: {
                        ...schedule,
                        binding: { ...schedule.binding, grantId: 'another-org-grant' },
                    },
                },
                friday
            )
        ).rejects.toThrow('already bound');
        expect(harness.brain.draftRecognition).toHaveBeenCalledOnce();
    });

    it('records an empty run without handing anything to approval', async () => {
        const harness = createHarness([pull(22, { authorLogin: 'unmapped' })]);
        await expect(runFridayRecognition(harness.options(), friday)).resolves.toMatchObject({
            status: 'empty',
        });
        expect(harness.brain.draftRecognition).not.toHaveBeenCalled();
        expect(harness.brain.assembleBatch).not.toHaveBeenCalled();
    });
});
