import { createHash } from 'node:crypto';
import cache from '@cache';

/**
 * Transcript requests the issuer answered (accepted, `none_yet`, or an ambiguous outcome where it
 * may have accepted) allowed per account per {@link BUDGET_WINDOW_SECONDS}. Attempts that never
 * reached a working issuer (unreachable, 429, 5xx) do not use it up.
 */
export const BUDGET_MAX_REQUESTS = 5;
/**
 * Raw request attempts allowed per account per {@link BUDGET_WINDOW_SECONDS}, whatever their
 * outcome. Higher than {@link BUDGET_MAX_REQUESTS}: it only stops a client hammering the route
 * while the issuer is failing.
 */
export const ATTEMPT_MAX_REQUESTS = 15;
export const BUDGET_WINDOW_SECONDS = 3600;

/**
 * Count one and return the window's total. The window starts at the first count and is never
 * extended; a key left without a TTL is repaired.
 */
const countScript = `
local count = redis.call('INCR', KEYS[1])
if redis.call('TTL', KEYS[1]) < 0 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count`;

const redis = () => cache.redis ?? cache.node;

/** The per-account cache key part: a hash, never the DID itself. */
export const getTranscriptAccountKey = (accountDid: string): string =>
    createHash('sha256').update(accountDid).digest('hex');

const count = async (key: string): Promise<number> => {
    const total = Number(await redis().eval(countScript, 1, key, BUDGET_WINDOW_SECONDS));
    // Fails closed: without a counted total nothing may reach the issuer.
    if (!Number.isFinite(total) || total < 1) throw new Error('Budget unavailable');
    return total;
};

/** Counts one raw attempt; true while the account is within {@link ATTEMPT_MAX_REQUESTS}. */
export const countTranscriptAttempt = async (accountKey: string): Promise<boolean> =>
    (await count(`transcripts:attempts:${accountKey}`)) <= ATTEMPT_MAX_REQUESTS;

/** Whether the account has used up its {@link BUDGET_MAX_REQUESTS} answered requests. */
export const isTranscriptBudgetSpent = async (accountKey: string): Promise<boolean> => {
    const used = Number((await redis().get(`transcripts:budget:${accountKey}`)) ?? 0);
    if (!Number.isFinite(used)) throw new Error('Budget unavailable');
    return used >= BUDGET_MAX_REQUESTS;
};

/** Counts one request the issuer answered against the account's budget. */
export const spendTranscriptBudget = async (accountKey: string): Promise<void> => {
    await count(`transcripts:budget:${accountKey}`);
};
