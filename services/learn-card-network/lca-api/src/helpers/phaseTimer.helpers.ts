/**
 * Records how long each step of a request takes, for diagnostic timing logs.
 *
 * `step(name)` closes the step that ran since the previous call (or since the timer was
 * created). Repeated names add up, so a step that runs in several places is reported once.
 */
export interface PhaseTimer {
    step: (name: string) => void;
    /** Milliseconds per step, plus `totalMs` since the timer was created. */
    summary: () => Record<string, number>;
}

export const createPhaseTimer = (now: () => number = () => performance.now()): PhaseTimer => {
    const startedAt = now();
    let last = startedAt;
    const phases: Record<string, number> = {};
    return {
        step: name => {
            const at = now();
            phases[name] = (phases[name] ?? 0) + (at - last);
            last = at;
        },
        summary: () => {
            const rounded: Record<string, number> = {};
            for (const [name, ms] of Object.entries(phases)) rounded[name] = Math.round(ms);
            rounded.totalMs = Math.round(now() - startedAt);
            return rounded;
        },
    };
};
