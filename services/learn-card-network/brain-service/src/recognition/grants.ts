import {
    AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX,
    RecognitionDraftInputValidator,
} from '@learncard/types';

export const RECOGNITION_DRAFT_GRANT_PREFIX = `${AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX}recognition:draft:`;
export const RECOGNITION_AUTHOR_SCOPE = 'recognition:author';
export const RECOGNITION_AUTHOR_GRANT_PREFIX = `${AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX}${RECOGNITION_AUTHOR_SCOPE}:`;

export const isRecognitionAuthorScope = (scope: string): boolean =>
    scope.trim() === RECOGNITION_AUTHOR_SCOPE;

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
