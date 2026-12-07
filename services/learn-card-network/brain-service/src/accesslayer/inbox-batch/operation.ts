/**
 * Admission request ids of keyed inbox.issue calls live in this namespace. It is reserved: the
 * batch route refuses a caller-supplied requestId that starts with it, so a job admitted with
 * it now is a keyed single request and is stored with `operation` saying so. A job stored
 * before that has no `operation` and is a batch, whatever its requestId.
 */
export const INBOX_ISSUE_REQUEST_ID_PREFIX = 'inbox.issue:';

/** The persisted operation of a keyed single request's job. */
export const INBOX_ISSUE_OPERATION = 'inbox.issue';
