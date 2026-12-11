import { expect, it, vi } from 'vitest';
import { ensureClrChildEndorsementConstraints } from './clr-child-endorsement-constraints';

const run = vi.hoisted(() => vi.fn());
vi.mock('@instance', () => ({ neogma: { queryRunner: { run } } }));

it('recovers on the same instance after an exhausted startup attempt', async () => {
    const deadlock = Object.assign(new Error('Schema lock unavailable'), {
        code: 'Neo.TransientError.Transaction.DeadlockDetected',
    });
    run.mockRejectedValue(deadlock);

    const first = ensureClrChildEndorsementConstraints();
    const waitingWrite = ensureClrChildEndorsementConstraints();
    expect(await Promise.allSettled([first, waitingWrite])).toEqual([
        { status: 'rejected', reason: deadlock },
        { status: 'rejected', reason: deadlock },
    ]);
    expect(run).toHaveBeenCalledTimes(5);

    run.mockClear().mockResolvedValue(undefined);
    await Promise.all([
        ensureClrChildEndorsementConstraints(),
        ensureClrChildEndorsementConstraints(),
    ]);
    await ensureClrChildEndorsementConstraints();
    expect(run).toHaveBeenCalledTimes(4);
});
