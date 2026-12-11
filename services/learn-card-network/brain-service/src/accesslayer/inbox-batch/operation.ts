import { createHash } from 'node:crypto';

/**
 * Admission request ids of keyed inbox.issue calls are derived with this prefix. It is not
 * reserved: a batch caller may send any requestId, including one that starts with it. The two
 * namespaces are kept apart by the persisted `operation`, never by the requestId: a keyed
 * single call's job is stored with `operation = 'inbox.issue'` and its admission only looks at
 * such jobs; a batch job has no `operation` and its admission only looks at those.
 */
export const INBOX_ISSUE_REQUEST_ID_PREFIX = 'inbox.issue:';

/** The persisted operation of a keyed single request's job. */
export const INBOX_ISSUE_OPERATION = 'inbox.issue';

/**
 * A replay record whose `requestHash` binds the item's body fingerprint to the tenant and
 * domain it was issued in carries this scope. Records written before it was introduced hold the
 * body fingerprint alone.
 */
export const REPLAY_HASH_SCOPE = 'context';

export type ReplayContext = { domain?: string | null; tenant?: { id?: string } | null };

/** The replay identity of one item: its body fingerprint in its tenant and domain. */
export const bindReplayContext = (bodyHash: string, context: ReplayContext): string =>
    createHash('sha256')
        .update(
            JSON.stringify([
                'inbox-item',
                bodyHash,
                context.domain ?? null,
                context.tenant?.id ?? null,
            ])
        )
        .digest('hex');
