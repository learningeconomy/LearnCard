import { describe, expect, it } from 'vitest';

import { createPhaseTimer } from './phaseTimer.helpers';

describe('createPhaseTimer', () => {
    it('reports each step since the previous one, and the total', () => {
        const times = [1000, 1250, 1300, 1700, 1700.4];
        const timer = createPhaseTimer(() => times.shift() as number);
        timer.step('a');
        timer.step('b');
        timer.step('c');
        expect(timer.summary()).toEqual({ a: 250, b: 50, c: 400, totalMs: 700 });
    });

    it('adds up a step that runs more than once', () => {
        const times = [0, 10, 30, 45, 45];
        const timer = createPhaseTimer(() => times.shift() as number);
        timer.step('db');
        timer.step('other');
        timer.step('db');
        expect(timer.summary()).toEqual({ db: 25, other: 20, totalMs: 45 });
    });
});
