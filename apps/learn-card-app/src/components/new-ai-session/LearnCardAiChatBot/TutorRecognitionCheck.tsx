import React, { useEffect, useId, useRef, useState } from 'react';
import { aiPassportFetch } from 'learn-card-base/helpers/aiPassportAuth';
import { LEARNCARD_AI_URL } from 'learn-card-base/constants/Networks';

import { getTenantBootstrapState } from '../../../config/tenantConfigState';
import { m } from '../../../paraglide/messages.js';

const CHECK_PATH = '/threads/tutor-recognition';
const MAX_ANSWER_LENGTH = 32;
const NUMERIC_ANSWER = /^[0-9]+(?:[.,][0-9]+)?$/;
const CARD_CLASS =
    'mx-4 mb-2 space-y-3 rounded-[20px] border border-grayscale-200 bg-white px-4 py-3 font-poppins text-sm text-grayscale-900 sm:mx-0';
const SECONDARY_BUTTON_CLASS =
    'rounded-[20px] border border-grayscale-300 bg-white px-4 py-2 font-medium text-grayscale-900 hover:bg-grayscale-10';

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
            <p role="status" className={CARD_CLASS}>
                {m['aiSession.skillCheck.checking']()}
            </p>
        ) : null;
    }

    if (check.status === 'load_error') {
        return (
            <div className={CARD_CLASS}>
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
            <div className={CARD_CLASS}>
                <p role="status" className="font-semibold text-emerald-700">
                    {m['aiSession.skillCheck.awaitingReview']()}
                </p>
                <p className="text-grayscale-600">{m['aiSession.skillCheck.notificationHint']()}</p>
            </div>
        );
    }

    if (check.status !== 'ready') return null;

    return (
        <details className={CARD_CLASS}>
            <summary className="cursor-pointer font-semibold">
                {m['aiSession.skillCheck.title']()}
            </summary>
            <form onSubmit={submit} className="space-y-2">
                <label htmlFor={answerId} className="block text-sm font-medium text-grayscale-900">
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
                    className="w-full rounded-xl border border-grayscale-300 bg-white px-3 py-2 text-sm text-grayscale-900 placeholder:text-grayscale-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <p id={descriptionId} className="text-xs text-grayscale-600">
                    {m['aiSession.skillCheck.sharing']()}
                </p>
                {feedback === 'try_again' && (
                    <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-amber-900">
                        {m['aiSession.skillCheck.tryAgain']()}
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
                    className="inline-flex items-center gap-2 rounded-[20px] bg-grayscale-900 px-4 py-2 font-medium text-white disabled:opacity-40"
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
