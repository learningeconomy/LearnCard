import {
    RecognitionTemplatePreviewInputValidator,
    type RecognitionTemplatePreviewResult,
} from '@learncard/types';

import { validateAchievementTemplateFields } from './achievement-template-validation';

const FIELD_MESSAGES = {
    name_required: 'Enter a badge name.',
    invalid_url: 'Use an HTTP, HTTPS, or URN reference.',
    invalid_ctid:
        'Use a Credential Engine identifier in the format ce-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.',
};

/** Validate a proposed badge and return its display fields for review. */
export const previewRecognitionTemplate = (input: unknown): RecognitionTemplatePreviewResult => {
    const parsed = RecognitionTemplatePreviewInputValidator.safeParse(input);
    if (!parsed.success) {
        return {
            valid: false,
            errors: parsed.error.issues.flatMap(issue => {
                const path = issue.path.map(String);
                if (issue.code === 'unrecognized_keys') {
                    return issue.keys.map(key => ({
                        path: [...path, key].join('.'),
                        code: 'invalid_field' as const,
                        message: 'This field is unsupported for a badge preview.',
                    }));
                }
                return [
                    {
                        path: path.join('.'),
                        code: 'invalid_field' as const,
                        message: issue.message,
                    },
                ];
            }),
        };
    }

    const errors = validateAchievementTemplateFields(parsed.data);
    if (errors.length > 0) {
        return {
            valid: false,
            errors: errors.map(error => ({ ...error, message: FIELD_MESSAGES[error.code] })),
        };
    }

    return { valid: true, preview: parsed.data };
};
