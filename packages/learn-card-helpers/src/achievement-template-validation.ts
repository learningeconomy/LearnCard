interface AchievementTemplateFields {
    name?: string | undefined;
    criteria?: { id?: string | undefined } | undefined;
    alignment?: { targetUrl?: string | undefined }[] | undefined;
    ctid?: string | undefined;
}

type AchievementTemplateError = {
    path: string;
    code: 'name_required' | 'invalid_url' | 'invalid_ctid';
};

const REFERENCE_PATTERN = /^(https?:\/\/|urn:)/i;
const CTID_PATTERN = /^ce-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validates the URL schemes used by criteria, alignments, and evidence. */
export const isAchievementTemplateReference = (value: string): boolean =>
    REFERENCE_PATTERN.test(value);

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
    if (achievement.ctid && !CTID_PATTERN.test(achievement.ctid)) {
        errors.push({ path: 'ctid', code: 'invalid_ctid' });
    }

    return errors;
};
