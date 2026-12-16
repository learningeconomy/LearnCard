/**
 * Resolves the redirect that should follow a completed onboarding signup.
 *
 * Only in-app absolute paths are resumed — an external or protocol-relative
 * value is ignored so a stale/tampered store value can never turn signup into
 * an open redirect. Returns null when there is nothing safe to resume.
 */
export const resolvePostOnboardingRedirect = (pendingRedirect: unknown): string | null => {
    if (typeof pendingRedirect !== 'string') return null;

    const trimmed = pendingRedirect.trim();

    if (
        !trimmed.startsWith('/') ||
        trimmed.startsWith('//') ||
        trimmed.includes('\\') ||
        Array.from(trimmed).some(character => character.charCodeAt(0) < 32)
    )
        return null;

    return trimmed;
};

export const resolveRecognitionConsentAfterOnboarding = (
    pathname: string,
    search: string
): string | null => {
    if (pathname !== '/login') return null;

    const destinations = new URLSearchParams(search).getAll('redirectTo');
    if (destinations.length !== 1) return null;

    const path = resolvePostOnboardingRedirect(destinations[0]);
    return path && /^\/recognition\/connect\?request=[A-Za-z0-9_-]{43}$/u.test(path) ? path : null;
};
