import { ConsentFlowContractChangesValidator } from '@learncard/types';
import { describe, expect, it } from 'vitest';
import {
    classifyHcpChange,
    buildContractUpdatePreview,
    classifyContractChange,
    contractWriteMode,
    diffContractChange,
    hasOpenNewOptionsWindow,
} from '../src';
import type {
    ConsentFlowContract,
    ConsentFlowContractDiff,
    ConsentFlowContractScope,
} from '@learncard/types';

type Snapshot = Parameters<typeof classifyContractChange>[0];
const empty: ConsentFlowContract = {
    read: { credentials: { categories: {} }, personal: {} },
    write: { credentials: { categories: {} }, personal: {} },
};
const snapshot = (overrides: Partial<Snapshot> = {}): Snapshot => ({
    name: 'Acme',
    contract: empty,
    ...overrides,
});
const withRead = (key: string, required: boolean) =>
    ({
        read: { credentials: { categories: { [key]: { required } } }, personal: {} },
        write: { credentials: { categories: {} }, personal: {} },
    }) as ConsentFlowContract;
const cases: Array<[string, Snapshot, Snapshot, string]> = [
    ['unchanged', snapshot(), snapshot(), 'relaxed'],
    [
        'optional category addition',
        snapshot(),
        snapshot({ contract: withRead('transcripts', false) }),
        'expanded_optional',
    ],
    [
        'optional with default on remains optional',
        snapshot(),
        snapshot({
            contract: {
                ...withRead('x', false),
                read: {
                    credentials: { categories: { x: { required: false, defaultEnabled: true } } },
                    personal: {},
                },
            },
        }),
        'expanded_optional',
    ],
    [
        'required category addition',
        snapshot(),
        snapshot({ contract: withRead('x', true) }),
        'requires_consent',
    ],
    [
        'optional to required',
        snapshot({ contract: withRead('x', false) }),
        snapshot({ contract: withRead('x', true) }),
        'requires_consent',
    ],
    [
        'required to optional',
        snapshot({ contract: withRead('x', true) }),
        snapshot({ contract: withRead('x', false) }),
        'relaxed',
    ],
    ['scope removed', snapshot({ contract: withRead('x', true) }), snapshot(), 'relaxed'],
    [
        'redirect changed without new access',
        snapshot({ redirectUrl: 'https://example.com/before' }),
        snapshot({ redirectUrl: 'https://example.com/after' }),
        'relaxed',
    ],
    ['name changed', snapshot(), snapshot({ name: 'Acme 2' }), 'requires_consent'],
    [
        'reason changed',
        snapshot({ reasonForAccessing: 'old' }),
        snapshot({ reasonForAccessing: 'new' }),
        'requires_consent',
    ],
    ['guardian required', snapshot(), snapshot({ needsGuardianConsent: true }), 'requires_consent'],
    [
        'guardian relaxed',
        snapshot({ needsGuardianConsent: true }),
        snapshot({ needsGuardianConsent: false }),
        'relaxed',
    ],
    [
        'shorter expiry',
        snapshot({ expiresAt: '2030-01-01' }),
        snapshot({ expiresAt: '2029-01-01' }),
        'requires_consent',
    ],
    [
        'longer expiry',
        snapshot({ expiresAt: '2029-01-01' }),
        snapshot({ expiresAt: '2030-01-01' }),
        'relaxed',
    ],
    ['expiry added', snapshot(), snapshot({ expiresAt: '2030-01-01' }), 'requires_consent'],
    ['expiry cleared', snapshot({ expiresAt: '2030-01-01' }), snapshot(), 'relaxed'],
    [
        'autoboost added by URI',
        snapshot(),
        snapshot({ autoboosts: [{ uri: 'boost:1' }] }),
        'requires_consent',
    ],
    ['autoboost removed', snapshot({ autoboosts: [{ uri: 'boost:1' }] }), snapshot(), 'relaxed'],
    ['writer added', snapshot(), snapshot({ writers: ['did:key:z'] }), 'requires_consent'],
    [
        'presentation only',
        snapshot(),
        snapshot({ subtitle: 'new', description: 'new', image: 'img' }),
        'relaxed',
    ],
    [
        'optional plus required strongest wins',
        snapshot(),
        snapshot({
            contract: {
                ...withRead('optional', false),
                write: { credentials: { categories: { must: { required: true } } }, personal: {} },
            },
        }),
        'requires_consent',
    ],
    [
        'write addition optional stays quiet',
        snapshot(),
        snapshot({
            contract: {
                ...empty,
                write: {
                    credentials: { categories: { certificates: { required: false } } },
                    personal: {},
                },
            },
        }),
        'expanded_optional',
    ],
];

describe('classifyContractChange', () => {
    it.each(cases)('%s', (_name, prev, next, expected) => {
        expect(classifyContractChange(prev, next)).toBe(expected);
    });
    it.each([
        ['read', 'credential', true],
        ['read', 'credential', false],
        ['read', 'personal', true],
        ['read', 'personal', false],
        ['write', 'credential', true],
        ['write', 'credential', false],
        ['write', 'personal', true],
        ['write', 'personal', false],
    ] as const)(
        'requires approval for %s %s reason changes (required=%s)',
        (area, type, required) => {
            for (const [oldReason, newReason] of [
                [undefined, 'Verify enrollment'],
                ['Verify enrollment', 'Personalize recommendations'],
                ['Verify enrollment', undefined],
            ]) {
                const previous = structuredClone(empty);
                const current = structuredClone(empty);
                const oldConfig = { required, reason: oldReason };
                const newConfig = { required, reason: newReason };
                if (type === 'credential') {
                    previous[area].credentials.categories.Transcript = oldConfig;
                    current[area].credentials.categories.Transcript = newConfig;
                } else {
                    previous[area].personal.name = oldConfig;
                    current[area].personal.name = newConfig;
                }
                expect(
                    classifyContractChange(
                        snapshot({ contract: previous }),
                        snapshot({ contract: current })
                    )
                ).toBe('requires_consent');
            }
        }
    );
});

describe('canWrite (LC-2423)', () => {
    const withWrite = (config?: { required: boolean; canWrite?: boolean }) =>
        snapshot({
            contract: {
                ...empty,
                write: {
                    credentials: { categories: config ? { Achievement: config } : {} },
                    personal: {},
                },
            },
        });

    it.each([
        ['true -> false is relaxed', { canWrite: true }, { canWrite: false }, 'relaxed'],
        ['missing -> false is relaxed', {}, { canWrite: false }, 'relaxed'],
        [
            'false -> true is expanded_optional',
            { canWrite: false },
            { canWrite: true },
            'expanded_optional',
        ],
        ['false -> missing is expanded_optional', { canWrite: false }, {}, 'expanded_optional'],
        ['missing -> true is unchanged', {}, { canWrite: true }, 'relaxed'],
    ] as const)('%s', (_name, before, after, expected) => {
        for (const required of [false, true]) {
            expect(
                classifyContractChange(
                    withWrite({ required, ...before }),
                    withWrite({ required, ...after })
                )
            ).toBe(expected);
        }
    });

    it('a new optional write category is expanded_optional with or without canWrite', () => {
        for (const canWrite of [undefined, false, true]) {
            expect(
                classifyContractChange(withWrite(), withWrite({ required: false, canWrite }))
            ).toBe('expanded_optional');
        }
    });

    it('lists a canWrite flip as a changed scope', () => {
        const diff = diffContractChange(
            withWrite({ required: false, canWrite: false }),
            withWrite({ required: false, canWrite: true })
        );
        expect(diff.changed).toEqual([
            {
                area: 'write',
                type: 'credential',
                key: 'Achievement',
                required: false,
                reason: undefined,
                canWrite: true,
            },
        ]);
    });

    it('contractWriteMode: write needs the terms flag and both canWrites', () => {
        const contract = (canWrite?: boolean) => ({
            write: {
                credentials: { categories: { Achievement: { required: false, canWrite } } },
                personal: {},
            },
        });
        const terms = (on: boolean, canWrite?: boolean) => ({
            write: {
                credentials: {
                    categories: { Achievement: on },
                    ...(canWrite === undefined ? {} : { canWrite: { Achievement: canWrite } }),
                },
            },
        });
        const mode = (c?: boolean, on = true, t?: boolean, m?: 'suggest') =>
            contractWriteMode({
                contract: contract(c),
                terms: terms(on, t),
                category: 'Achievement',
                mode: m,
            });

        expect(mode(undefined)).toBe('write');
        expect(mode(true, true, true)).toBe('write');
        expect(mode(false)).toBe('suggest');
        expect(mode(true, true, false)).toBe('suggest');
        expect(mode(true, true, true, 'suggest')).toBe('suggest');
        expect(mode(true, false, true)).toBe('refused');
        expect(
            contractWriteMode({ contract: contract(), terms: terms(true), category: 'Other' })
        ).toBe('refused');
    });
});

describe('diffContractChange', () => {
    it('keeps material non-scope changes alongside scope changes', () => {
        const diff = diffContractChange(
            snapshot({
                name: 'Original request',
                reasonForAccessing: 'Track progress',
                writers: ['alice'],
                autoboosts: [{ id: 'first-credential' }],
            }),
            snapshot({
                name: 'Updated request',
                reasonForAccessing: 'Recognize achievements',
                writers: ['bob', 'alice'],
                autoboosts: [{ id: 'second-credential' }],
                contract: withRead('Transcript', true),
            })
        );
        expect(diff.added).toEqual([
            { area: 'read', type: 'credential', key: 'Transcript', required: true },
        ]);
        expect(diff.details).toEqual(
            expect.arrayContaining([
                { field: 'name', before: 'Original request', after: 'Updated request' },
                {
                    field: 'reasonForAccessing',
                    before: 'Track progress',
                    after: 'Recognize achievements',
                },
                { field: 'writers', before: ['alice'], after: ['alice', 'bob'] },
                { field: 'autoboosts', before: ['first-credential'], after: ['second-credential'] },
            ])
        );
    });

    it('does not describe ordering, duplicate identities, or absent guardian defaults as changes', () => {
        const diff = diffContractChange(
            snapshot({ writers: ['alice', 'bob'], autoboosts: ['boost:a', 'boost:b'] }),
            snapshot({
                needsGuardianConsent: false,
                writers: ['bob', 'alice', 'alice'],
                autoboosts: [{ id: 'boost:b' }, { uri: 'boost:a' }],
            })
        );
        expect(diff).toEqual({ added: [], removed: [], changed: [] });
    });

    it('returns stable scope changes across read and write kinds', () => {
        const prev = snapshot({
            contract: {
                ...withRead('old', true),
                write: {
                    credentials: { categories: { retain: { required: false } } },
                    personal: {},
                },
            },
        });
        const next = snapshot({
            contract: {
                ...withRead('new', false),
                write: {
                    credentials: { categories: { retain: { required: true } } },
                    personal: {},
                },
            },
        });
        expect(diffContractChange(prev, next)).toEqual({
            added: [{ area: 'read', type: 'credential', key: 'new', required: false }],
            removed: [{ area: 'read', type: 'credential', key: 'old', required: true }],
            changed: [{ area: 'write', type: 'credential', key: 'retain', required: true }],
        });
    });
});

describe('existing-scope update previews', () => {
    const summarize = ({
        headline,
        subhead,
        primaryLabel,
    }: ReturnType<typeof buildContractUpdatePreview>) => ({
        headline,
        subhead,
        primaryLabel,
    });
    const preview = (diff: ConsentFlowContractDiff) =>
        buildContractUpdatePreview({ name: 'Acme', kind: 'requires_consent', diff });
    const generalReview = () =>
        preview({
            added: [],
            removed: [],
            changed: [],
            details: [
                {
                    field: 'reasonForAccessing',
                    before: 'Verify enrollment',
                    after: 'Track progress',
                },
            ],
        });

    it.each([1, 2])(
        'treats %i existing reason changes as a general review, not new access',
        count => {
            const previous = structuredClone(empty);
            const current = structuredClone(empty);
            for (let index = 0; index < count; index++) {
                const key = `Existing${index}`;
                previous.read.credentials.categories[key] = {
                    required: index === 0,
                    reason: 'Verify enrollment',
                };
                current.read.credentials.categories[key] = {
                    required: index === 0,
                    reason: 'Personalize learning',
                };
            }
            const before = snapshot({ contract: previous });
            const after = snapshot({ contract: current });
            expect(classifyContractChange(before, after)).toBe('requires_consent');
            const result = preview(diffContractChange(before, after));
            expect(summarize(result)).toEqual(summarize(generalReview()));
            expect(result.rows.map(row => row.change)).toEqual(Array(count).fill('changed'));
        }
    );

    it('uses a general review for mixed new scopes and existing reason changes', () => {
        const previous = withRead('Transcript', true);
        previous.read.credentials.categories.Transcript.reason = 'Verify enrollment';
        const current = structuredClone(previous);
        current.read.credentials.categories.Transcript.reason = 'Personalize learning';
        current.write.credentials.categories.Achievement = { required: true };
        const result = preview(
            diffContractChange(snapshot({ contract: previous }), snapshot({ contract: current }))
        );
        expect(summarize(result)).toEqual(summarize(generalReview()));
        expect(result.rows.map(row => row.change)).toEqual(['added', 'changed']);
    });

    it('does not describe an existing item becoming required as a newly added item', () => {
        const result = preview(
            diffContractChange(
                snapshot({ contract: withRead('Transcript', false) }),
                snapshot({ contract: withRead('Transcript', true) })
            )
        );
        expect(summarize(result)).toEqual(summarize(generalReview()));
        expect(result.rows[0]?.change).toBe('changed');
    });

    it.each(['read', 'write'] as const)(
        'retains new-access review for a genuinely added %s scope',
        area => {
            const contract = structuredClone(empty);
            contract[area].credentials.categories.Transcript = { required: true };
            const result = preview(diffContractChange(snapshot(), snapshot({ contract })));
            expect(result.headline).not.toBe(generalReview().headline);
            expect(result.rows[0]?.change).toBe('added');
        }
    );
});

describe('canonical contract preview scope copy', () => {
    const previewScope = (scope: ConsentFlowContractScope) =>
        buildContractUpdatePreview({
            name: 'Acme',
            kind: 'expanded_optional',
            diff: { added: [scope], removed: [], changed: [] },
        }).rows[0];
    it('uses explicit reasons first and does not invent descriptions for custom scopes', () => {
        expect(
            previewScope({
                area: 'write',
                type: 'credential',
                key: 'Skill',
                required: false,
                reason: 'Your chosen reason.',
            })
        ).toMatchObject({ subtitle: 'Your chosen reason.' });
        expect(
            previewScope({ area: 'read', type: 'credential', key: 'Custom Scope', required: false })
        ).toMatchObject({ label: 'Custom Scope', subtitle: '' });
    });

    it('uses a configured profile label in preview copy and a generic label without tenant context', () => {
        const scope: ConsentFlowContractScope = {
            area: 'read',
            type: 'credential',
            key: 'VerifiableData:vetpass:military-profile:branch',
            required: true,
        };
        const input = {
            name: 'Acme',
            kind: 'requires_consent' as const,
            diff: { added: [scope], removed: [], changed: [] },
        };
        const fallback = buildContractUpdatePreview(input);
        expect(fallback.headline).toBe('Acme is asking to see your profile information');
        expect(fallback.rows[0]).toMatchObject({ scope, label: 'profile information' });

        const labeled = buildContractUpdatePreview({
            ...input,
            getCredentialLabel: key => (key === scope.key ? 'Branch of service' : undefined),
        });
        expect(labeled.headline).toBe('Acme is asking to see your Branch of service');
        expect(labeled.rows[0]).toMatchObject({ scope, label: 'Branch of service' });
    });
});

describe('ConsentFlowContractChangesValidator', () => {
    it('preserves omitted read/write areas and nested maps in a read-only patch', () => {
        const patch = {
            contract: {
                read: {
                    credentials: {
                        categories: { Transcript: { required: true } },
                    },
                },
            },
        };
        expect(ConsentFlowContractChangesValidator.parse(patch)).toEqual(patch);
    });
});

describe('optional proposal window', () => {
    const now = Date.parse('2026-11-01T12:00:00.000Z');
    it.each([
        ['future', '2026-11-01T12:00:00.001Z', true],
        ['deadline', '2026-11-01T12:00:00.000Z', false],
        ['expired', '2026-11-01T11:59:59.999Z', false],
        ['invalid', 'not-a-date', false],
        ['acknowledged', undefined, false],
    ] as const)('handles the %s state', (_state, deadline, expected) => {
        expect(hasOpenNewOptionsWindow(deadline, now)).toBe(expected);
    });
});

describe('classifyHcpChange', () => {
    const base = {
        agents: ['did:key:agent'],
        categories: ['goals_and_constraints', 'education_learner_profile'],
        actions: ['read' as const],
        purposes: [{ code: 'https://purpose.example/tutor', description: 'Tutoring' }],
        duration: '4h' as const,
    };

    it('treats narrowing, and removing the section, as relaxed', () => {
        expect(classifyHcpChange(base, base)).toBe('relaxed');
        expect(classifyHcpChange(base, { ...base, categories: ['goals_and_constraints'] })).toBe(
            'relaxed'
        );
        expect(classifyHcpChange(base, { ...base, duration: '1h' })).toBe('relaxed');
        expect(classifyHcpChange(base, undefined)).toBe('relaxed');
        expect(classifyHcpChange(undefined, undefined)).toBe('relaxed');
    });

    it('asks for consent for anything that reaches further', () => {
        expect(classifyHcpChange(undefined, base)).toBe('requires_consent');
        expect(
            classifyHcpChange(base, { ...base, agents: [...base.agents, 'did:key:other'] })
        ).toBe('requires_consent');
        expect(
            classifyHcpChange(base, {
                ...base,
                categories: [...base.categories, 'general_preferences'],
            })
        ).toBe('requires_consent');
        expect(
            classifyHcpChange(base, {
                ...base,
                purposes: [{ code: 'https://purpose.example/tutor', description: 'Ads' }],
            })
        ).toBe('requires_consent');
        expect(classifyHcpChange(base, { ...base, duration: 'ongoing' })).toBe('requires_consent');
    });
});
