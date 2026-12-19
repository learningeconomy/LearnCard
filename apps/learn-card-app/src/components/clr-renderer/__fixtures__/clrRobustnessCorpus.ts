/**
 * Synthetic CLR shapes for render-robustness tests. They are deliberately varied and
 * partly malformed (as real issuers' records can be), so they are not valid credentials and
 * are not part of the credential library. All names and identifiers are fictional.
 */

type Json = Record<string, unknown>;

const CONTEXT = [
    'https://www.w3.org/ns/credentials/v2',
    'https://purl.imsglobal.org/spec/clr/v2p0/context.json',
    'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
];
const SCHOOL = {
    id: 'did:example:sample-district',
    type: ['Profile'],
    name: 'Example School District',
};
const OTHER_SCHOOL = {
    id: 'did:example:sample-college',
    type: ['Profile'],
    name: 'Sample Community College',
};
const LEARNER = 'did:example:sample-student';

const clr = (overrides: Json): Json => ({
    '@context': CONTEXT,
    id: 'urn:uuid:00000000-0000-4000-8000-000000000001',
    type: ['VerifiableCredential', 'ClrCredential'],
    name: 'Sample Student Transcript',
    issuer: SCHOOL,
    validFrom: '2026-01-15T00:00:00Z',
    ...overrides,
});

const subject = (overrides: Json): Json => ({
    id: LEARNER,
    type: ['ClrSubject'],
    identifier: [
        {
            type: 'IdentityObject',
            hashed: false,
            identityType: 'name',
            identityHash: 'Sample Student',
        },
    ],
    ...overrides,
});

const course = (name: string, extra: Json = {}): Json => ({
    id: `urn:uuid:course-${name.length}-${name.slice(0, 8).replace(/\W/g, '')}`,
    type: ['Achievement'],
    achievementType: 'Course',
    name,
    criteria: { narrative: 'Complete the course.' },
    ...extra,
});

/** A nested AchievementCredential, optionally with a result and its description. */
const achievementCredential = (
    achievement: Json,
    { issuer = SCHOOL, result }: { issuer?: Json | string; result?: unknown } = {}
): Json => ({
    '@context': CONTEXT.filter(url => !url.includes('/clr/')),
    id: `urn:uuid:vc-${String(achievement.id ?? achievement.name)}`,
    type: ['VerifiableCredential', 'AchievementCredential'],
    name: achievement.name,
    issuer,
    validFrom: '2025-06-01T00:00:00Z',
    credentialSubject: {
        id: LEARNER,
        type: ['AchievementSubject'],
        achievement,
        ...(result === undefined ? {} : { result }),
    },
});

const letterGradeDescription = {
    id: 'urn:uuid:result-description-letter',
    type: ['ResultDescription'],
    name: 'Final grade',
    resultType: 'LetterGrade',
    allowedValue: ['F', 'D', 'C', 'B', 'A'],
    requiredValue: 'D',
};

const VERY_LONG = `${'Advanced Interdisciplinary Studies in Applied Problem Solving '.repeat(30)}(Honors)`;

export type ClrCorpusEntry = { label: string; credential: Json };

export const CLR_ROBUSTNESS_CORPUS: ClrCorpusEntry[] = [
    {
        label: 'flat achievements with letter grades and string credits',
        credential: clr({
            credentialSubject: subject({
                achievement: [
                    course('English 9', {
                        creditsAvailable: '1.0',
                        resultDescription: [letterGradeDescription],
                    }),
                    course('Algebra I', { creditsAvailable: 1 }),
                    course('Biology', { creditsAvailable: '0.5 credits' }),
                ],
            }),
        }),
    },
    {
        label: 'nested achievement credentials with results and numeric credits',
        credential: clr({
            credentialSubject: subject({
                verifiableCredential: [
                    achievementCredential(
                        course('World History', {
                            creditsAvailable: 1,
                            resultDescription: [letterGradeDescription],
                        }),
                        {
                            result: [
                                {
                                    type: ['Result'],
                                    resultDescription: 'urn:uuid:result-description-letter',
                                    value: 'A',
                                },
                            ],
                        }
                    ),
                    achievementCredential(course('Chemistry', { creditsAvailable: 0.5 }), {
                        result: [{ type: ['Result'], value: '92' }],
                    }),
                ],
            }),
        }),
    },
    {
        label: 'only the required fields',
        credential: {
            '@context': CONTEXT,
            type: ['VerifiableCredential', 'ClrCredential'],
            issuer: 'did:example:sample-district',
            credentialSubject: { id: LEARNER },
        },
    },
    {
        label: 'a start date in the future',
        credential: clr({
            validFrom: '2099-08-15T00:00:00Z',
            credentialSubject: subject({ achievement: [course('Graduation Requirements')] }),
        }),
    },
    {
        label: 'records from several issuers, one of them a bare DID',
        credential: clr({
            credentialSubject: subject({
                verifiableCredential: [
                    achievementCredential(course('Dual Enrollment Writing'), {
                        issuer: OTHER_SCHOOL,
                    }),
                    achievementCredential(course('Geometry')),
                    achievementCredential(course('Art Studio'), {
                        issuer: 'did:example:sample-arts-center',
                    }),
                ],
            }),
        }),
    },
    {
        label: 'result descriptions with rubric levels and unusual result types',
        credential: clr({
            credentialSubject: subject({
                verifiableCredential: [
                    achievementCredential(
                        course('Capstone Project', {
                            resultDescription: [
                                {
                                    id: 'urn:uuid:rubric',
                                    type: ['ResultDescription'],
                                    name: 'Rubric',
                                    resultType: 'RubricCriterionLevel',
                                    rubricCriterionLevel: [
                                        { id: 'urn:uuid:level-1', type: ['RubricCriterionLevel'] },
                                        {
                                            id: 'urn:uuid:level-2',
                                            type: ['RubricCriterionLevel'],
                                            name: 'Proficient',
                                        },
                                    ],
                                },
                                { type: ['ResultDescription'], resultType: 'ext:CustomScale' },
                            ],
                        }),
                        {
                            result: [
                                {
                                    type: ['Result'],
                                    resultDescription: 'urn:uuid:rubric',
                                    achievedLevel: 'urn:uuid:level-2',
                                },
                                { type: ['Result'], resultDescription: 'urn:uuid:missing' },
                            ],
                        }
                    ),
                ],
            }),
        }),
    },
    {
        label: 'very long names',
        credential: clr({
            name: VERY_LONG,
            issuer: { ...SCHOOL, name: `Example School District ${'North '.repeat(80)}` },
            credentialSubject: subject({ achievement: [course(VERY_LONG)] }),
        }),
    },
    {
        label: 'credentialSubject as an array',
        credential: clr({
            credentialSubject: [
                subject({ achievement: [course('Physical Education')] }),
                { id: LEARNER, type: ['ClrSubject'] },
            ],
        }),
    },
    {
        label: 'achievements and credentials with no name',
        credential: clr({
            name: undefined,
            credentialSubject: subject({
                achievement: [{ id: 'urn:uuid:nameless', type: ['Achievement'] }],
                verifiableCredential: [
                    {
                        type: ['VerifiableCredential', 'AchievementCredential'],
                        issuer: SCHOOL,
                        credentialSubject: { achievement: { type: ['Achievement'] } },
                    },
                ],
            }),
        }),
    },
    {
        label: 'unknown achievement types',
        credential: clr({
            credentialSubject: subject({
                achievement: [
                    course('Robotics Club', { achievementType: 'ext:Extracurricular' }),
                    course('Service Hours', { achievementType: 'Unknown', type: ['Custom'] }),
                    course('Seal of Biliteracy', { achievementType: 42 }),
                ],
            }),
        }),
    },
    {
        label: 'language maps, wrong types and empty lists',
        credential: clr({
            name: { en: 'Sample Student Record', es: 'Registro de muestra' },
            issuer: { id: SCHOOL.id, name: ['Example School District'] },
            credentialSubject: subject({
                achievement: [
                    null,
                    'urn:uuid:only-an-id',
                    course('Health', { creditsAvailable: null, resultDescription: {} }),
                    { name: 7, type: 'Achievement' },
                ],
                verifiableCredential: [],
                association: [{ type: 'Association', associationType: 'isChildOf' }],
            }),
        }),
    },
    {
        label: 'an academic transcript with terms and a GPA',
        credential: clr({
            credentialSubject: subject({
                verifiableCredential: [
                    achievementCredential(
                        course('Sample High School Diploma', { achievementType: 'Diploma' })
                    ),
                    ...['Fall 2025', 'Spring 2026'].flatMap((term, index) =>
                        ['Literature', 'Statistics'].map(name =>
                            achievementCredential(
                                course(`${name} ${index + 1}`, {
                                    creditsAvailable: index === 0 ? '1' : 1,
                                    resultDescription: [letterGradeDescription],
                                }),
                                {
                                    result: [
                                        {
                                            type: ['Result'],
                                            resultDescription: 'urn:uuid:result-description-letter',
                                            value: index === 0 ? 'B+' : 'A-',
                                        },
                                        { type: ['Result'], value: term },
                                    ],
                                }
                            )
                        )
                    ),
                ],
                result: [{ type: ['Result'], resultType: 'GradePointAverage', value: '3.6' }],
            }),
        }),
    },
];
