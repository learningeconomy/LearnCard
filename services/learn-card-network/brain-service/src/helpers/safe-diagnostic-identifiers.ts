/** Restrict diagnostic fields to bounded identifiers, never arbitrary user input. */
export const safeRequestId = (value: unknown): string | undefined =>
    typeof value === 'string' && /^[A-Za-z0-9_=-]{1,128}$/.test(value) ? value : undefined;

export const safeProfileId = (value: unknown): string | undefined =>
    typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value) ? value : undefined;
