/**
 * Plain-text formatting for credential About (`description`) and Criteria
 * (`criteria.narrative`).
 *
 * Only newlines and unordered lists are recognized. Everything else, including
 * other Markdown and HTML, stays literal text so callers can render it as
 * React text nodes.
 */

export type CredentialPlainTextNode =
    { type: 'text'; text: string } | { type: 'bullet'; text: string } | { type: 'blank' };

const BULLET_MARKERS = ['- ', '* '] as const;

/**
 * Split credential text into lines, blank lines, and unordered-list items.
 * A line is a bullet only when it begins with `- ` or `* `.
 */
export const parseCredentialPlainText = (input: string): CredentialPlainTextNode[] => {
    const normalized = input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    return normalized.split('\n').map((line): CredentialPlainTextNode => {
        if (line.length === 0) return { type: 'blank' };

        const marker = BULLET_MARKERS.find(prefix => line.startsWith(prefix));
        if (marker) return { type: 'bullet', text: line.slice(marker.length) };

        return { type: 'text', text: line };
    });
};

/** True when the string contains a newline or a single-line bullet. */
export const hasCredentialPlainTextFormatting = (input: unknown): boolean => {
    if (typeof input !== 'string' || input.length === 0) return false;
    if (input.includes('\n') || input.includes('\r')) return true;
    return BULLET_MARKERS.some(prefix => input.startsWith(prefix));
};
