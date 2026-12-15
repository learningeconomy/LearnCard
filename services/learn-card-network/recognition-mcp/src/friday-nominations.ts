import { createHash } from 'node:crypto';

import {
    RECOGNITION_BATCH_LIMIT,
    RecognitionDraftInputValidator,
    type RecognitionDraftInput,
    type RecognitionDraftReceipt,
} from '@learncard/types';

import type { RecognitionBatchBrain, RecognitionBinding } from './brain';

const MAX_EVIDENCE_PER_NOMINATION = 20;
const MAX_PULL_REQUESTS = 500;
const MINUTE = 60 * 1000;
const WEEK = 7 * 24 * 60 * MINUTE;
const RUN_WINDOW = 30 * MINUTE;

export type FridaySchedule = {
    id: string;
    hourUTC: number;
    repository: string;
    boostId: string;
    nominationLabel: string;
    contributorProfiles: Readonly<Record<string, string>>;
    binding: RecognitionBinding;
};

export type FridayWindow = {
    repository: string;
    mergedFrom: string;
    mergedBefore: string;
};

export type FridayPullRequest = {
    repository: string;
    number: number;
    mergedAt: string;
    authorLogin: string;
    labels: readonly string[];
};

export type FridayBatch = {
    batchId: string;
    draftCount: number;
    expiresAt: string;
    approvedCount?: number;
};

type FridayRunPlan = {
    configurationHash: string;
    nominations: RecognitionDraftInput[];
};

type CompletedFridayRun =
    | { status: 'empty'; window: FridayWindow }
    | { status: 'awaiting_approval' | 'approved'; window: FridayWindow; batch: FridayBatch };

export type FridayRunResult = { status: 'not_due' } | CompletedFridayRun;

export type FridayRunStore = {
    readPlan: (occurrence: string) => Promise<FridayRunPlan | undefined>;
    savePlanIfAbsent: (occurrence: string, plan: FridayRunPlan) => Promise<FridayRunPlan>;
    readResult: (occurrence: string) => Promise<CompletedFridayRun | undefined>;
    saveResultIfAbsent: (
        occurrence: string,
        result: CompletedFridayRun
    ) => Promise<CompletedFridayRun>;
};

export type FridayRunnerOptions = {
    schedule: FridaySchedule;
    source: (window: FridayWindow, signal?: AbortSignal) => Promise<readonly FridayPullRequest[]>;
    store: FridayRunStore;
    brain: {
        draftRecognition: (
            binding: RecognitionBinding,
            input: RecognitionDraftInput,
            signal?: AbortSignal
        ) => Promise<RecognitionDraftReceipt>;
        assembleBatch: RecognitionBatchBrain['assembleBatch'];
    };
};

const digest = (value: unknown): string =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');

const validateSchedule = (schedule: FridaySchedule): void => {
    if (
        !/^[a-zA-Z0-9_-]{1,80}$/.test(schedule.id) ||
        !Number.isInteger(schedule.hourUTC) ||
        schedule.hourUTC < 0 ||
        schedule.hourUTC > 23 ||
        !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(schedule.repository) ||
        schedule.repository.split('/').some(part => part === '.' || part === '..') ||
        !schedule.nominationLabel ||
        !schedule.binding.grantId ||
        !schedule.binding.clientId
    ) {
        throw new Error('Check the Friday Recognition schedule configuration.');
    }
};

const getFridayWindow = (schedule: FridaySchedule, now: Date): FridayWindow | undefined => {
    if (now.getUTCDay() !== 5) return;
    const endsAt = new Date(now);
    endsAt.setUTCHours(schedule.hourUTC, 0, 0, 0);
    const elapsed = now.getTime() - endsAt.getTime();
    if (elapsed < 0 || elapsed >= RUN_WINDOW) return;

    return {
        repository: schedule.repository.toLowerCase(),
        mergedFrom: new Date(endsAt.getTime() - WEEK).toISOString(),
        mergedBefore: endsAt.toISOString(),
    };
};

const buildPlan = (
    schedule: FridaySchedule,
    occurrence: string,
    window: FridayWindow,
    profiles: ReadonlyMap<string, string>,
    pulls: readonly FridayPullRequest[]
): RecognitionDraftInput[] => {
    if (pulls.length > MAX_PULL_REQUESTS) {
        throw new Error('The Friday Recognition source exceeded its pull request limit.');
    }

    const start = Date.parse(window.mergedFrom);
    const end = Date.parse(window.mergedBefore);
    const recipientsByPull = new Map<number, string>();
    for (const pull of pulls) {
        const mergedAt = Date.parse(pull.mergedAt);
        const recipient = profiles.get(pull.authorLogin.toLowerCase());
        if (
            pull.repository.toLowerCase() !== window.repository ||
            !Number.isSafeInteger(pull.number) ||
            pull.number < 1 ||
            !Number.isFinite(mergedAt) ||
            mergedAt < start ||
            mergedAt >= end ||
            !pull.labels.includes(schedule.nominationLabel) ||
            !recipient
        ) {
            continue;
        }

        const priorRecipient = recipientsByPull.get(pull.number);
        if (priorRecipient && priorRecipient !== recipient) {
            throw new Error('A pull request has conflicting Friday Recognition recipients.');
        }
        recipientsByPull.set(pull.number, recipient);
    }

    const evidenceByRecipient = new Map<string, string[]>();
    for (const [number, recipient] of [...recipientsByPull].sort(([a], [b]) => a - b)) {
        const refs = evidenceByRecipient.get(recipient) ?? [];
        if (refs.length < MAX_EVIDENCE_PER_NOMINATION) {
            refs.push(`https://github.com/${window.repository}/pull/${number}`);
            evidenceByRecipient.set(recipient, refs);
        }
    }

    if (evidenceByRecipient.size > RECOGNITION_BATCH_LIMIT) {
        throw new Error(
            `The Friday Recognition batch exceeds ${RECOGNITION_BATCH_LIMIT} recipients.`
        );
    }

    return [...evidenceByRecipient].map(([recipientProfileId, evidenceRefs]) =>
        RecognitionDraftInputValidator.parse({
            boostId: schedule.boostId,
            recipientProfileId,
            evidenceRefs,
            idempotencyKey: digest(['recognition-friday-v1', occurrence, recipientProfileId]),
        })
    );
};

export const runFridayRecognition = async (
    { schedule, source, store, brain }: FridayRunnerOptions,
    now = new Date(),
    signal?: AbortSignal
): Promise<FridayRunResult> => {
    validateSchedule(schedule);
    const window = getFridayWindow(schedule, now);
    if (!window) return { status: 'not_due' };

    signal?.throwIfAborted();
    const occurrence = digest([schedule.id, window.mergedBefore]);
    const profileEntries = Object.entries(schedule.contributorProfiles)
        .map(([login, profile]) => [login.toLowerCase(), profile] as const)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const profiles = new Map(profileEntries);
    if (profiles.size !== profileEntries.length) {
        throw new Error('A contributor has more than one Friday Recognition profile mapping.');
    }
    const configurationHash = digest([
        window.repository,
        schedule.boostId,
        schedule.nominationLabel,
        schedule.binding.grantId,
        schedule.binding.clientId,
        profileEntries,
    ]);

    // Freeze the nominations before a write. Retries use the same payload even if labels
    // or source availability change, and concurrent jobs adopt the same persisted plan.
    const plan =
        (await store.readPlan(occurrence)) ??
        (await store.savePlanIfAbsent(occurrence, {
            configurationHash,
            nominations: buildPlan(
                schedule,
                occurrence,
                window,
                profiles,
                await source(window, signal)
            ),
        }));
    if (plan.configurationHash !== configurationHash) {
        throw new Error('This Friday run is already bound to a different configuration.');
    }

    const completed = await store.readResult(occurrence);
    if (completed) return completed;
    if (!plan.nominations.length) {
        return store.saveResultIfAbsent(occurrence, { status: 'empty', window });
    }

    const draftIds: string[] = [];
    for (const input of plan.nominations) {
        signal?.throwIfAborted();
        const draft = await brain.draftRecognition(schedule.binding, input, signal);
        draftIds.push(draft.draftId);
    }

    signal?.throwIfAborted();
    const { batchId, draftCount, expiresAt, nominations } = await brain.assembleBatch(
        schedule.binding,
        { draftIds },
        signal
    );
    const approvedCount = nominations.filter(nomination => nomination.status === 'approved').length;
    return store.saveResultIfAbsent(occurrence, {
        status: approvedCount === draftCount ? 'approved' : 'awaiting_approval',
        window,
        batch: {
            batchId,
            draftCount,
            expiresAt,
            ...(approvedCount > 0 ? { approvedCount } : {}),
        },
    });
};
