import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useHcpChange, type HcpEntry } from 'learn-card-base/hcp/useHcp';

import {
    AREA_CATEGORY,
    AREA_FILL_THRESHOLD,
    AREA_IDS,
    normalizeEntryText,
    type AreaId,
    type Suggestion,
    type YourInfoModel,
} from '../hcp/your-info/areas';
import { entryText } from '../hcp/hcpModel';
import { addEntryChange } from '../hcp/MyInfoSection';
import {
    MAX_MEMORY_LENGTH,
    MEMORY_AREAS,
    hasDuplicateInArea,
    memoryAreaMeta,
    memoryProgressSegments,
} from './dataSharingModel';

type BuildMemoryDialogProps = {
    model: YourInfoModel;
    onClose: () => void;
};

type QueueStep = { areaId: AreaId; promptIndex: number };

const buildQueue = (model: YourInfoModel): QueueStep[] => {
    const steps: QueueStep[] = [];
    // Prioritize areas that have fewer than 2 saved memories first.
    const sorted = [...model.areas].sort((a, b) => {
        const aUnfilled = a.entries.length < AREA_FILL_THRESHOLD ? 0 : 1;
        const bUnfilled = b.entries.length < AREA_FILL_THRESHOLD ? 0 : 1;
        return aUnfilled - bUnfilled;
    });
    for (let p = 0; p < 3; p++) {
        for (const area of sorted) {
            steps.push({ areaId: area.id, promptIndex: p });
        }
    }
    return steps;
};

export const BuildMemoryDialog: React.FC<BuildMemoryDialogProps> = ({ model, onClose }) => {
    const change = useHcpChange();
    const [queue] = useState<QueueStep[]>(() => buildQueue(model));
    const [stepIndex, setStepIndex] = useState(0);
    const [text, setText] = useState('');
    const [savedInSession, setSavedInSession] = useState(0);
    const [feedback, setFeedback] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const current = queue[stepIndex % queue.length];
    const meta = memoryAreaMeta(current.areaId);
    const prompt = meta.prompts[current.promptIndex % meta.prompts.length];
    const areaView = model.areas.find(a => a.id === current.areaId);
    const existingEntries: readonly HcpEntry[] = areaView?.entries ?? [];
    const areaSuggestions: readonly Suggestion[] = useMemo(
        () => model.suggestions.filter(s => s.area === current.areaId),
        [model.suggestions, current.areaId]
    );

    const progress = useMemo(
        () => memoryProgressSegments(model.areas.map(a => a.entries.length)),
        [model.areas]
    );

    const parsedLines = useMemo(() => {
        const seen = new Set<string>();
        const lines: string[] = [];
        let hasDuplicate = false;
        let hasOverlong = false;

        for (const raw of text.split('\n')) {
            const trimmed = raw.trim();
            if (!trimmed) continue;
            if (trimmed.length > MAX_MEMORY_LENGTH) {
                hasOverlong = true;
                continue;
            }
            const key = normalizeEntryText(trimmed);
            if (seen.has(key) || hasDuplicateInArea(existingEntries, trimmed)) {
                hasDuplicate = true;
                continue;
            }
            seen.add(key);
            lines.push(trimmed);
        }
        return { lines, hasDuplicate, hasOverlong };
    }, [text, existingEntries]);

    const toggleSuggestionChip = (chip: string) => {
        if (hasDuplicateInArea(existingEntries, chip)) return;
        const currentLines = text
            .split('\n')
            .map(l => l.trim())
            .filter(Boolean);
        const chipKey = normalizeEntryText(chip);
        const existsIdx = currentLines.findIndex(l => normalizeEntryText(l) === chipKey);
        if (existsIdx >= 0) {
            currentLines.splice(existsIdx, 1);
        } else {
            currentLines.push(chip);
        }
        setText(currentLines.join('\n'));
        setFeedback(null);
    };

    const advance = () => {
        setText('');
        setFeedback(null);
        setStepIndex(i => i + 1);
    };

    const handleSaveAndNext = async () => {
        if (parsedLines.hasOverlong) {
            setFeedback(`Each memory must be ${MAX_MEMORY_LENGTH} characters or fewer.`);
            return;
        }
        if (parsedLines.lines.length === 0) {
            if (parsedLines.hasDuplicate) {
                setFeedback('Already saved in this area.');
                return;
            }
            advance();
            return;
        }

        setSaving(true);
        setFeedback(null);
        try {
            const category = AREA_CATEGORY[current.areaId];
            for (const line of parsedLines.lines) {
                await change.mutateAsync(addEntryChange(category, line));
            }
            setSavedInSession(n => n + parsedLines.lines.length);
            advance();
        } catch (err) {
            setFeedback(
                err instanceof Error ? err.message : 'Could not save right now. Try again.'
            );
        } finally {
            setSaving(false);
        }
    };

    const handleSuggestionDecision = async (suggestion: Suggestion, accept: boolean) => {
        try {
            if (accept) {
                await change.mutateAsync({
                    kind: 'accept',
                    entryId: suggestion.entry.id,
                    version: suggestion.entry.record.version,
                });
                setSavedInSession(n => n + 1);
            } else {
                await change.mutateAsync({ kind: 'dismiss', entryId: suggestion.entry.id });
            }
        } catch (err) {
            setFeedback(err instanceof Error ? err.message : 'Action failed. Try again.');
        }
    };

    const hasNewLines = parsedLines.lines.length > 0;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <button
                type="button"
                aria-label="Close dialog"
                tabIndex={-1}
                className="absolute inset-0 bg-slate-900/40 cursor-default"
                onClick={onClose}
            />
            <div role="dialog" aria-modal="true" aria-labelledby="build-memory-question">
                <div className="relative w-full max-w-[390px] max-h-[86vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl font-poppins">
                    <div className="flex items-start justify-between gap-2 mb-1">
                        <span className="text-xs font-semibold text-indigo-600">{meta.title}</span>
                        <button
                            type="button"
                            aria-label="Close"
                            onClick={onClose}
                            className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    <h2
                        id="build-memory-question"
                        className="text-lg font-semibold text-slate-900 leading-snug mb-3"
                    >
                        {prompt.question}
                    </h2>

                    <div className="flex flex-wrap gap-1.5 mb-3">
                        {prompt.suggestions.map(chip => {
                            const alreadySaved = hasDuplicateInArea(existingEntries, chip);
                            const selected = text
                                .split('\n')
                                .some(l => normalizeEntryText(l) === normalizeEntryText(chip));
                            return (
                                <button
                                    key={chip}
                                    type="button"
                                    disabled={alreadySaved}
                                    onClick={() => toggleSuggestionChip(chip)}
                                    className={`rounded-full px-3 py-1.5 text-xs font-medium border transition-colors text-left ${
                                        alreadySaved
                                            ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                                            : selected
                                              ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                    }`}
                                >
                                    {alreadySaved ? `${chip} · Added` : chip}
                                </button>
                            );
                        })}
                    </div>

                    <textarea
                        rows={3}
                        value={text}
                        onChange={e => {
                            setText(e.target.value);
                            setFeedback(null);
                        }}
                        placeholder="Type your own answer (one memory per line)…"
                        aria-label="Your answer"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />

                    {(feedback || parsedLines.hasDuplicate || parsedLines.hasOverlong) && (
                        <p role="status" className="mt-1.5 text-xs text-amber-700">
                            {feedback ||
                                (parsedLines.hasOverlong
                                    ? `Each memory must be ${MAX_MEMORY_LENGTH} characters or fewer.`
                                    : 'Duplicate lines will be skipped.')}
                        </p>
                    )}

                    {areaSuggestions.length > 0 && (
                        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2">
                            <p className="text-[11px] font-semibold text-amber-900">
                                Suggested for {meta.title}
                            </p>
                            {areaSuggestions.map(s => (
                                <div
                                    key={s.entry.id}
                                    className="flex items-center justify-between gap-2 text-xs text-slate-800"
                                >
                                    <span className="flex-1 min-w-0">{entryText(s.entry)}</span>
                                    <button
                                        type="button"
                                        onClick={() => void handleSuggestionDecision(s, false)}
                                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600"
                                    >
                                        Dismiss
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => void handleSuggestionDecision(s, true)}
                                        className="rounded-lg bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white"
                                    >
                                        Accept
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="mt-4 pt-3 border-t border-slate-100">
                        {!progress.allFilled && (
                            <div className="mb-2">
                                <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
                                    <span className="font-semibold text-slate-800">
                                        {progress.full} of {MEMORY_AREAS.length} areas filled
                                    </span>
                                    <span>
                                        {model.savedCount} saved
                                        {savedInSession > 0 ? ` (+${savedInSession} new)` : ''}
                                    </span>
                                </div>
                                <div className="flex gap-1" aria-hidden="true">
                                    {AREA_IDS.map((id, idx) => (
                                        <span
                                            key={id}
                                            className={`h-1.5 flex-1 rounded-full ${
                                                idx < progress.full
                                                    ? 'bg-emerald-500'
                                                    : idx < progress.full + progress.partial
                                                      ? 'bg-emerald-300'
                                                      : 'bg-slate-200'
                                            }`}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}
                        {progress.allFilled && (
                            <p className="text-xs font-semibold text-slate-700 mb-2">
                                {model.savedCount} memories saved
                                {savedInSession > 0 ? ` (+${savedInSession} new)` : ''}
                            </p>
                        )}

                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={onClose}
                                className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                            >
                                Finish
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => void handleSaveAndNext()}
                                className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 ${
                                    hasNewLines
                                        ? 'bg-emerald-600 hover:bg-emerald-700'
                                        : 'bg-indigo-600 hover:bg-indigo-700'
                                }`}
                            >
                                {saving ? 'Saving…' : hasNewLines ? 'Save & next' : 'Next'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
