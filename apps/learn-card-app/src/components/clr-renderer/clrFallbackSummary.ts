/**
 * Defensive, display-only summary of a CLR, used when the full transcript view fails to
 * render. It reads the raw credential (never the normalized model, which may be what
 * failed) and tolerates any shape: every field is optional and every wrong type is skipped.
 */
export type ClrFallbackSummary = {
    title?: string;
    issuerName?: string;
    /** Names of the records and achievements in the CLR, in document order, de-duplicated. */
    items: string[];
};

/** Plenty for a readable list; a CLR with more is still summarized, just not exhaustively. */
export const CLR_FALLBACK_MAX_ITEMS = 200;
/** Bounds the work on hostile input (deeply nested or cyclic objects). */
const MAX_DEPTH = 6;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const asList = (value: unknown): unknown[] =>
    Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];

/** A display string from a plain string or a language map (`{ en: '...' }`). */
const text = (value: unknown): string | undefined => {
    if (typeof value === 'string') return value.trim() || undefined;
    if (isObject(value)) {
        const first = Object.values(value).find(
            (entry): entry is string => typeof entry === 'string' && entry.trim() !== ''
        );
        return first?.trim();
    }
    return undefined;
};

const issuerName = (issuer: unknown): string | undefined =>
    isObject(issuer) ? text(issuer.name) : undefined;

export const getClrFallbackSummary = (credential: unknown): ClrFallbackSummary => {
    const items: string[] = [];
    const seen = new Set<string>();
    const visited = new Set<unknown>();
    const add = (name: string | undefined): void => {
        if (!name || seen.has(name) || items.length >= CLR_FALLBACK_MAX_ITEMS) return;
        seen.add(name);
        items.push(name);
    };

    const visitAchievement = (achievement: unknown): void => {
        if (isObject(achievement)) add(text(achievement.name));
    };

    const visitSubject = (subject: unknown, depth: number): void => {
        if (!isObject(subject) || visited.has(subject)) return;
        visited.add(subject);
        asList(subject.achievement).forEach(visitAchievement);
        // Some CLRs list records as associations or results rather than nested credentials.
        asList(subject.result).forEach(result => {
            if (isObject(result)) visitAchievement(result.achievement);
        });
        asList(subject.verifiableCredential).forEach(child => visitCredential(child, depth + 1));
    };

    const visitCredential = (vc: unknown, depth: number): void => {
        if (!isObject(vc) || depth > MAX_DEPTH || visited.has(vc)) return;
        visited.add(vc);
        const subjects = asList(vc.credentialSubject);
        const named = subjects.some(
            subject => isObject(subject) && asList(subject.achievement).some(isObject)
        );
        // A nested credential is listed by its achievement's name, or by its own name.
        if (depth > 0 && !named) add(text(vc.name));
        subjects.forEach(subject => visitSubject(subject, depth));
    };

    const summary: ClrFallbackSummary = { items };
    if (!isObject(credential)) return summary;
    try {
        summary.title = text(credential.name);
        summary.issuerName = issuerName(credential.issuer);
        visitCredential(credential, 0);
    } catch {
        // A getter or proxy that throws: show whatever was collected.
    }
    return summary;
};
