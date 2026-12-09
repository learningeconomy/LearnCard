import {
    RecognitionTemplatePreviewValidator,
    type RecognitionTemplatePreviewResult,
} from '@learncard/types';

import type { AchievementTemplateError } from './achievement-template-validation';

const FIELD_MESSAGES = {
    name_required: 'Enter a badge name.',
    invalid_url: 'Use an HTTP, HTTPS, or URN reference.',
    invalid_ctid:
        'Use a Credential Engine identifier in the format ce-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.',
} satisfies Record<AchievementTemplateError['code'], string>;

/** Validate a proposed badge and return its display fields for review. */
export const previewRecognitionTemplate = (input: unknown): RecognitionTemplatePreviewResult => {
    const parsed = RecognitionTemplatePreviewValidator.safeParse(input);
    if (!parsed.success) {
        return {
            valid: false,
            errors: parsed.error.issues.flatMap(issue => {
                const segments = issue.path.map(String);
                if (issue.code === 'unrecognized_keys') {
                    return issue.keys.map(key => ({
                        path: [...segments, key].join('.'),
                        code: 'invalid_field' as const,
                        message: 'This field is unsupported for a badge preview.',
                    }));
                }
                const path = segments.join('.');
                let code: AchievementTemplateError['code'] | undefined;
                if (issue.code === 'too_small' && path === 'name') {
                    code = 'name_required';
                } else if (issue.code === 'invalid_format') {
                    if (path === 'criteria.id' || /^alignment\.\d+\.targetUrl$/.test(path)) {
                        code = 'invalid_url';
                    } else if (path === 'ctid') {
                        code = 'invalid_ctid';
                    }
                }
                return [
                    {
                        path,
                        code: code ?? 'invalid_field',
                        message: code ? FIELD_MESSAGES[code] : issue.message,
                    },
                ];
            }),
        };
    }

    return { valid: true, preview: parsed.data };
};
