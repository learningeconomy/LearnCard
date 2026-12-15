import {
    AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX,
    RecognitionDraftInputValidator,
} from '@learncard/types';

export const RECOGNITION_DRAFT_GRANT_PREFIX = `${AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX}recognition:draft:`;
export const RECOGNITION_AUTHOR_SCOPE = 'recognition:author';
export const RECOGNITION_AUTHOR_GRANT_PREFIX = `${AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX}${RECOGNITION_AUTHOR_SCOPE}:`;
const RECOGNITION_SESSION_DESIGN_SCOPE_PREFIX = 'recognition:session:design:';
export const RECOGNITION_SESSION_DESIGN_GRANT_PREFIX = `${AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX}${RECOGNITION_SESSION_DESIGN_SCOPE_PREFIX}`;
const STAGING_OPT_IN_SESSION_DESIGN_SCOPE_PREFIX = `${RECOGNITION_SESSION_DESIGN_SCOPE_PREFIX}staging-opt-in:`;
export const RECOGNITION_STAGING_OPT_IN_SESSION_DESIGN_GRANT_PREFIX = `${AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX}recognition:session:design-staging-opt-in:`;

export const isRecognitionAuthorScope = (scope: string): boolean =>
    scope.trim() === RECOGNITION_AUTHOR_SCOPE;

export const getRecognitionSessionDesignScope = (
    scope: string
): { recipientProfileId: string; weeklyLimit: number } | undefined => {
    if (!scope.startsWith(RECOGNITION_SESSION_DESIGN_SCOPE_PREFIX)) return;
    const parsed = /^([a-z0-9_-]{3,40}):([1-5])$/u.exec(
        scope.slice(RECOGNITION_SESSION_DESIGN_SCOPE_PREFIX.length)
    );
    if (!parsed?.[1] || !parsed[2]) return;
    return { recipientProfileId: parsed[1], weeklyLimit: Number(parsed[2]) };
};

export const getStagingOptInSessionDesignScope = (
    scope: string
): { weeklyLimit: number; providerWeeklyLimit: number } | undefined => {
    if (!scope.startsWith(STAGING_OPT_IN_SESSION_DESIGN_SCOPE_PREFIX)) return;
    const parsed = /^([1-5]):([1-9]|[1-4][0-9]|50)$/u.exec(
        scope.slice(STAGING_OPT_IN_SESSION_DESIGN_SCOPE_PREFIX.length)
    );
    if (!parsed) return;
    return { weeklyLimit: Number(parsed[1]), providerWeeklyLimit: Number(parsed[2]) };
};

const RECOGNITION_SCOPE_PREFIX = 'recognition:';
const DRAFT_SCOPE_PREFIX = `${RECOGNITION_SCOPE_PREFIX}draft:`;
const splitScopes = (scope: string): string[] => scope.trim().split(/\s+/);

export const hasRecognitionScope = (scope: string): boolean =>
    splitScopes(scope).some(token => token.startsWith(RECOGNITION_SCOPE_PREFIX));

/** Only a list of exact draft permissions can authorize the Recognition draft route. */
export const getRecognitionDraftTemplateIds = (scope: string): Set<string> | undefined => {
    const templates = new Set<string>();

    for (const token of splitScopes(scope)) {
        if (!token.startsWith(DRAFT_SCOPE_PREFIX)) return undefined;

        const result = RecognitionDraftInputValidator.shape.boostId.safeParse(
            token.slice(DRAFT_SCOPE_PREFIX.length)
        );
        if (!result.success) return undefined;
        templates.add(result.data);
    }

    return templates;
};
