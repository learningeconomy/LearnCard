/** Credential fixtures for the LC-2419 unit tests. */
export const HOLDER = 'did:key:z6MkHolder';

export const badge = (
    overrides: Record<string, unknown> = {},
    achievement: Record<string, unknown> = {}
) => ({
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    id: 'urn:uuid:11111111-1111-4111-8111-111111111111',
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    name: 'Intro to Python',
    issuer: { id: 'did:web:school.example', name: 'Example School' },
    validFrom: '2025-03-14T00:00:00Z',
    credentialSubject: {
        id: HOLDER,
        achievement: {
            id: 'https://school.example/achievements/python',
            type: ['Achievement'],
            achievementType: 'Course',
            name: 'Intro to Python',
            description: 'Completed a 10-week Python course.',
            ...achievement,
        },
    },
    ...overrides,
});
