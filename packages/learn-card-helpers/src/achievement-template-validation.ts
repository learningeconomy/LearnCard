import {
    ACHIEVEMENT_TEMPLATE_CTID_PATTERN,
    ACHIEVEMENT_TEMPLATE_REFERENCE_PATTERN,
} from '@learncard/types';

export interface AchievementTemplateFields {
    name?: string | undefined;
    criteria?: { id?: string | undefined } | undefined;
    alignment?: { targetUrl?: string | undefined }[] | undefined;
    ctid?: string | undefined;
}

export type AchievementTemplateError = {
    path: string;
    code: 'name_required' | 'invalid_url' | 'invalid_ctid';
};

/** Validates the URL schemes used by criteria, alignments, and evidence. */
export const isAchievementTemplateReference = (value: string): boolean =>
    ACHIEVEMENT_TEMPLATE_REFERENCE_PATTERN.test(value);

/** Validates static achievement fields. Omit fields supplied dynamically. */
export const validateAchievementTemplateFields = (
    achievement: AchievementTemplateFields
): AchievementTemplateError[] => {
    const errors: AchievementTemplateError[] = [];

    if (achievement.name === '') {
        errors.push({ path: 'name', code: 'name_required' });
    }
    if (achievement.criteria?.id && !isAchievementTemplateReference(achievement.criteria.id)) {
        errors.push({ path: 'criteria.id', code: 'invalid_url' });
    }
    achievement.alignment?.forEach(({ targetUrl }, index) => {
        if (targetUrl && !isAchievementTemplateReference(targetUrl)) {
            errors.push({ path: `alignment.${index}.targetUrl`, code: 'invalid_url' });
        }
    });
    if (achievement.ctid && !ACHIEVEMENT_TEMPLATE_CTID_PATTERN.test(achievement.ctid)) {
        errors.push({ path: 'ctid', code: 'invalid_ctid' });
    }

    return errors;
};
