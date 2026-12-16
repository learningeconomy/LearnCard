import type { HcpEntry, HcpGrant } from 'learn-card-base/hcp/useHcp';

/** A whole HCP entry as entries.list returns it, for tests. */
export const testEntry = (
    id: string,
    category: string,
    value: string,
    options: { status?: HcpEntry['record']['status']; app?: string } = {}
): HcpEntry => ({
    '@context': ['https://hcp.example/spec/context/2.0'],
    schema: 'https://hcp.example/spec/entry/2.0',
    id,
    type: ['ContextEntry'],
    subject: { id: 'did:key:z6Mktest', relationship: null },
    content: { profile: 'https://hcp.example/spec/profiles/general-context/2.0', value },
    assertion: { declarationType: 'person-declared', confidence: null, validUntil: null },
    classification: { categories: [category], dimension: null },
    evidence: [],
    record: {
        status: options.status ?? 'active',
        version: 1,
        provenance: {
            assertedBy: { id: 'did:key:z6Mktest', assurance: 'authenticated' },
            assertedAt: '2026-12-14T12:00:00.000Z',
            source: 'learncard-app',
            submittedByClient: { id: 'did:key:z6Mkapp', name: options.app ?? 'Context Subject' },
            authorizedUnder: null,
            recordedByProvider: 'learncard',
            recordedAt: '2026-12-14T12:00:00.000Z',
        },
    },
});

type Access = { categories: string[]; actions: ('read' | 'write')[] };

/** Only the grant fields Your info reads (client name, categories, actions). */
export const testGrant = (
    name: string,
    categories: string[],
    actions: Access['actions'] = ['read'],
    moreAccess: Access[] = []
): HcpGrant =>
    ({
        grantId: `grant-${name}`,
        client: { name },
        access: [
            { categories, actions, purposes: [] },
            ...moreAccess.map(a => ({ ...a, purposes: [] })),
        ],
    }) as unknown as HcpGrant;

/** An entry classified under several categories. */
export const withCategories = (entry: HcpEntry, categories: string[]): HcpEntry => ({
    ...entry,
    classification: { ...entry.classification, categories },
});
