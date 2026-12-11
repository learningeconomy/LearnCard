import React, { useEffect, useId, useRef, useState } from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import {
    checkmarkCircleOutline,
    chevronDownOutline,
    clipboardOutline,
    refreshOutline,
} from 'learn-card-base/icons/ionicons';
import { aiPassportFetch } from 'learn-card-base/helpers/aiPassportAuth';
import { LEARNCARD_AI_URL } from 'learn-card-base/constants/Networks';

import { getTenantBootstrapState } from '../../../config/tenantConfigState';
import { m } from '../../../paraglide/messages.js';

const CHECK_PATH = '/threads/tutor-recognition';
const MAX_ANSWER_LENGTH = 32;
const NUMERIC_ANSWER = /^[0-9]+(?:[.,][0-9]+)?$/;
const CARD_CLASS =
    'mx-4 mb-3 rounded-[20px] border border-grayscale-200 bg-white font-poppins text-sm text-grayscale-900 sm:mx-0';
const SECONDARY_BUTTON_CLASS =
    'inline-flex min-h-11 items-center rounded-[20px] border border-grayscale-300 bg-white px-4 py-2 font-medium text-grayscale-900 hover:bg-grayscale-10';

type Check =
    | { status: 'loading' | 'hidden' | 'load_error' | 'awaiting_review' }
    | { status: 'ready'; question: string };

type Props = { did: string; threadId: string; aiServiceUrl: string };

const SkillCheck = ({ did, threadId }: Omit<Props, 'aiServiceUrl'>) => {
    const answerId = useId();
    const descriptionId = useId();
    const request = useRef<AbortController | null>(null);
    const submissionInFlight = useRef(false);
    const [check, setCheck] = useState<Check>({ status: 'loading' });
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [answer, setAnswer] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [feedback, setFeedback] = useState<'try_again' | 'error'>();
    const trimmedAnswer = answer.trim();
    const validAnswer =
        trimmedAnswer.length <= MAX_ANSWER_LENGTH && NUMERIC_ANSWER.test(trimmedAnswer);

    useEffect(() => {
        const controller = new AbortController();
        request.current = controller;

        const load = async () => {
            try {
                const response = await aiPassportFetch(
                    `${CHECK_PATH}?${new URLSearchParams({ threadId })}`,
                    { signal: controller.signal },
                    did
                );
                if (controller.signal.aborted) return;
                if (response.status === 404) {
                    setCheck({ status: 'hidden' });
                    return;
                }
                if (!response.ok) throw new Error('Skill check is unavailable.');

                const data: { question?: unknown } = await response.json();
                if (typeof data.question !== 'string' || !data.question.trim())
                    throw new Error('Invalid skill check.');
                if (!controller.signal.aborted)
                    setCheck({ status: 'ready', question: data.question });
            } catch {
                if (!controller.signal.aborted) setCheck({ status: 'load_error' });
            }
        };
        void load();

        return () => controller.abort();
    }, [did, threadId, loadAttempt]);

    const submit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const signal = request.current?.signal;
        if (!signal || signal.aborted || !validAnswer || submissionInFlight.current) return;

        submissionInFlight.current = true;
        setSubmitting(true);
        setFeedback(undefined);

        try {
            const response = await aiPassportFetch(
                CHECK_PATH,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ threadId, answer: trimmedAnswer.replace(',', '.') }),
                    signal,
                },
                did
            );
            if (signal.aborted) return;
            if (response.status === 404) {
                setCheck({ status: 'hidden' });
                return;
            }
            if (!response.ok) throw new Error('Skill check submission failed.');

            const data: { status?: unknown } = await response.json();
            if (signal.aborted) return;
            if (data.status === 'try_again') {
                setFeedback('try_again');
                return;
            }

            if (data.status !== 'awaiting_review') throw new Error('Invalid skill check result.');

            setAnswer('');
            setCheck({ status: 'awaiting_review' });
        } catch {
            if (!signal.aborted) setFeedback('error');
        } finally {
            submissionInFlight.current = false;
            if (!signal.aborted) setSubmitting(false);
        }
    };

    if (check.status === 'hidden') return null;
    if (check.status === 'loading') {
        return loadAttempt > 0 ? (
            <p role="status" className={`${CARD_CLASS} px-4 py-3 text-grayscale-700`}>
                {m['aiSession.skillCheck.checking']()}
            </p>
        ) : null;
    }

    if (check.status === 'load_error') {
        return (
            <div className={`${CARD_CLASS} flex flex-col items-start gap-3 p-4`}>
                <p role="alert" className="text-red-700">
                    {m['aiSession.skillCheck.loadError']()}
                </p>
                <button
                    type="button"
                    className={SECONDARY_BUTTON_CLASS}
                    onClick={() => {
                        setCheck({ status: 'loading' });
                        setLoadAttempt(attempt => attempt + 1);
                    }}
                >
                    {m['common.tryAgain']()}
                </button>
            </div>
        );
    }

    if (check.status === 'awaiting_review') {
        return (
            <div role="status" className={`${CARD_CLASS} flex items-start gap-3 p-4`}>
                <AppIcon
                    icon={checkmarkCircleOutline}
                    className="mt-0.5 shrink-0 text-xl text-emerald-700"
                    aria-hidden="true"
                />
                <div className="space-y-1">
                    <p className="font-semibold text-emerald-800">
                        {m['aiSession.skillCheck.awaitingReview']()}
                    </p>
                    <p className="leading-relaxed text-grayscale-700">
                        {m['aiSession.skillCheck.notificationHint']()}
                    </p>
                </div>
            </div>
        );
    }

    if (check.status !== 'ready') return null;

    return (
        <details className={`group ${CARD_CLASS}`}>
            <summary className="flex cursor-pointer list-none items-center gap-3 rounded-[19px] px-4 py-3 font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600 [&::-webkit-details-marker]:hidden">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <AppIcon icon={clipboardOutline} className="text-lg" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">{m['aiSession.skillCheck.title']()}</span>
                <AppIcon
                    icon={chevronDownOutline}
                    className="shrink-0 text-lg text-grayscale-600 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                    aria-hidden="true"
                />
            </summary>
            <form
                onSubmit={submit}
                className="flex flex-col gap-4 border-t border-grayscale-200 p-4"
            >
                <div className="flex flex-col gap-2.5">
                    <label
                        htmlFor={answerId}
                        className="font-medium leading-relaxed text-grayscale-900"
                    >
                        {check.question}
                    </label>
                    <input
                        id={answerId}
                        type="text"
                        inputMode="decimal"
                        placeholder={m['aiSession.skillCheck.numericAnswer']()}
                        aria-describedby={descriptionId}
                        value={answer}
                        onChange={event => setAnswer(event.target.value)}
                        maxLength={MAX_ANSWER_LENGTH}
                        disabled={submitting}
                        className="min-h-11 w-full rounded-xl border border-grayscale-300 bg-white px-3 py-2.5 text-sm text-grayscale-900 placeholder:text-grayscale-500 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <p id={descriptionId} className="text-xs leading-relaxed text-grayscale-700">
                        {m['aiSession.skillCheck.sharing']()}
                    </p>
                </div>
                {feedback === 'try_again' && (
                    <p
                        role="status"
                        className="flex items-start gap-2.5 rounded-xl bg-grayscale-100 px-3 py-3 leading-relaxed text-grayscale-800"
                    >
                        <AppIcon
                            icon={refreshOutline}
                            className="mt-0.5 shrink-0 text-base text-grayscale-700"
                            aria-hidden="true"
                        />
                        <span>{m['aiSession.skillCheck.tryAgain']()}</span>
                    </p>
                )}
                {feedback === 'error' && (
                    <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-red-700">
                        {m['aiSession.skillCheck.submitError']()}
                    </p>
                )}
                <button
                    type="submit"
                    disabled={submitting || !validAnswer}
                    aria-busy={submitting}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[20px] bg-grayscale-900 px-4 py-3 text-center font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-40"
                >
                    {submitting && (
                        <span
                            aria-hidden="true"
                            className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                        />
                    )}
                    {submitting
                        ? m['aiSession.skillCheck.sending']()
                        : m['aiSession.skillCheck.send']()}
                </button>
            </form>
        </details>
    );
};

export const TutorRecognitionCheck = ({ did, threadId, aiServiceUrl }: Props) => {
    const { resolvedConfig } = getTenantBootstrapState();
    const stage = resolvedConfig?.stage;
    if (stage !== 'staging' && stage !== 'local') return null;

    // Local tenant settings otherwise inherit the production Passport service.
    try {
        if (new URL(aiServiceUrl).origin === LEARNCARD_AI_URL) return null;
    } catch {
        return null;
    }

    return (
        <SkillCheck
            key={JSON.stringify([did, threadId, aiServiceUrl])}
            did={did}
            threadId={threadId}
        />
    );
};
