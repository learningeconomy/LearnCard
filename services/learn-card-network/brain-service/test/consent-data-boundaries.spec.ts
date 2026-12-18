import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import type { ConsentFlowDataQuery, ConsentFlowTermsInput } from '@learncard/types';
import { ConsentFlowTerms, ConsentFlowTransaction } from '@models';
import { neogma } from '@instance';
import { suspendExpiredConsentFlowTerms } from '@helpers/consentflow-deadline.helpers';
import { encodeConsentedDataCursor } from '@accesslayer/consentflowcontract/relationships/read';
import * as contractEvents from '@helpers/contract-events.helpers';
import { getUser } from './helpers/getClient';
import { minimalContract, minimalTerms, normalContract, normalFullTerms } from './helpers/contract';

describe('consented data boundaries', () => {
    let owner: Awaited<ReturnType<typeof getUser>>;
    let learner: Awaited<ReturnType<typeof getUser>>;
    let learnerDid: string;

    beforeEach(async () => {
        const suffix = randomBytes(5).toString('hex');
        owner = await getUser(randomBytes(32).toString('hex'));
        learner = await getUser(randomBytes(32).toString('hex'));
        await owner.clients.fullAuth.profile.createProfile({
            profileId: `boundary-owner-${suffix}`,
        });
        await learner.clients.fullAuth.profile.createProfile({
            profileId: `boundary-user-${suffix}`,
        });
        learnerDid = (await learner.clients.fullAuth.profile.getProfile())!.did;
    });

    const consent = async ({
        terms = normalFullTerms,
        expiresAt,
        contractExpiresAt,
        oneTime,
        minimal = false,
    }: {
        terms?: ConsentFlowTermsInput;
        expiresAt?: string;
        contractExpiresAt?: string;
        oneTime?: boolean;
        minimal?: boolean;
    } = {}) => {
        const contractUri = await owner.clients.fullAuth.contracts.createConsentFlowContract({
            name: 'Synthetic boundary contract',
            contract: minimal ? minimalContract : normalContract,
            expiresAt: contractExpiresAt,
        });
        const { termsUri } = await learner.clients.fullAuth.contracts.consentToContract({
            contractUri,
            terms,
            expiresAt,
            oneTime,
        });
        return { contractUri, termsUri };
    };

    const seedLegacyExpiry = async (
        kind: 'terms' | 'contract',
        contractUri: string,
        termsUri: string,
        expiresAt: string
    ) => {
        if (kind === 'terms') {
            await ConsentFlowTerms.update(
                { expiresAt },
                { where: { id: termsUri.split(':').at(-1)! } }
            );
            return;
        }
        // Legacy fixtures seed the accepted snapshot as well as the current request.
        await neogma.queryRunner.run(
            `MATCH (contract:ConsentFlowContract {id:$id})-[:HAS_VERSION]->(version:ConsentFlowContractVersion {version:1})
             SET contract.expiresAt = $expiresAt, version.expiresAt = $expiresAt`,
            { id: contractUri.split(':').at(-1)!, expiresAt }
        );
    };

    const readAll = async (
        contractUri: string,
        query: ConsentFlowDataQuery = {},
        pagination: { limit?: number; cursor?: string } = {}
    ) => [
        await owner.clients.fullAuth.contracts.getConsentedDataForContract({
            uri: contractUri,
            query,
            ...pagination,
        }),
        await owner.clients.fullAuth.contracts.getConsentedDataForDid({
            did: learnerDid,
            query: { ...query, id: contractUri.split(':').at(-1)! },
            ...pagination,
        }),
        await owner.clients.fullAuth.contracts.getConsentedData({ query, ...pagination }),
    ];

    it('returns live unexpired personal fields and selected credentials on every route', async () => {
        const { contractUri } = await consent({
            expiresAt: '2100-01-01T00:00:00+05:30',
            contractExpiresAt: '2100-01-01T00:00:00-05:00',
        });
        for (const response of await readAll(contractUri)) {
            expect(response.records).toHaveLength(1);
            expect(response.records[0]!.personal).toEqual(normalFullTerms.read.personal);
            expect(JSON.stringify(response)).toContain('achievement1');
        }
    });

    it.each([
        [{ name: true }, 1],
        [{ name: false }, 0],
        [{ missing: false }, 1],
        [{ name: true, missing: true }, 0],
    ] as const)(
        'filters personal field presence without treating empty strings as absent: %j',
        async (personal, count) => {
            const terms = structuredClone(normalFullTerms);
            terms.read.personal = { ...terms.read.personal, name: '' };
            const { contractUri } = await consent({ terms });
            for (const response of await readAll(contractUri, { personal })) {
                expect(response.records).toHaveLength(count);
            }
        }
    );

    it('treats legacy empty expiry strings as no expiry, including category expiry', async () => {
        const terms = structuredClone(normalFullTerms);
        terms.read.credentials.categories.Achievement!.shareUntil = '';
        const { contractUri, termsUri } = await consent({ terms });
        await learner.clients.fullAuth.contracts.updateConsentedContractTerms({
            uri: termsUri,
            terms,
            expiresAt: '',
        });
        for (const response of await readAll(contractUri, {
            credentials: { categories: { Achievement: true } },
        })) {
            expect(response.records).toHaveLength(1);
        }
        await learner.clients.fullAuth.contracts.syncCredentialsToContract({
            termsUri,
            categories: { Achievement: ['urn:blank-expiry:copy'] },
        });
    });

    it.each([true, false, undefined] as const)(
        'preserves anonymize presence filters for stored value %s',
        async anonymize => {
            const terms = structuredClone(normalFullTerms);
            if (anonymize === undefined) delete terms.read.anonymize;
            else terms.read.anonymize = anonymize;
            const { contractUri } = await consent({ terms });
            for (const filter of [true, false, undefined]) {
                // The per-DID query does not expose anonymize; check its two supported routes.
                const query = filter === undefined ? {} : { anonymize: filter };
                for (const response of [
                    await owner.clients.fullAuth.contracts.getConsentedDataForContract({
                        uri: contractUri,
                        query,
                        limit: 1,
                    }),
                    await owner.clients.fullAuth.contracts.getConsentedData({ query, limit: 1 }),
                ]) {
                    expect(response.records).toHaveLength(
                        filter === undefined || filter === (anonymize !== undefined) ? 1 : 0
                    );
                    expect(response.hasMore).toBe(false);
                }
            }
        }
    );

    it.each(['terms', 'contract'] as const)(
        'allows locked sync when %s expiry contains only whitespace',
        async kind => {
            const { contractUri, termsUri } = await consent();
            await seedLegacyExpiry(kind, contractUri, termsUri, '   ');
            await expect(
                learner.clients.fullAuth.contracts.syncCredentialsToContract({
                    termsUri,
                    categories: { Achievement: ['urn:whitespace-expiry:copy'] },
                })
            ).resolves.toBe(true);
        }
    );

    it('excludes withdrawn consent while retaining its audit history', async () => {
        const { contractUri, termsUri } = await consent();
        await learner.clients.fullAuth.contracts.withdrawConsent({ uri: termsUri });
        const history = await learner.clients.fullAuth.contracts.getConsentedContracts();
        expect(history.records.find(record => record.uri === termsUri)?.status).toBe('withdrawn');
        for (const response of await readAll(contractUri)) expect(response.records).toEqual([]);
    });

    it.each(['fresh consent', 'version review'] as const)(
        'does not restore withdrawn outcomes through %s',
        async path => {
            const { contractUri, termsUri } = await consent();
            const uri = 'lc:cloud:cloud.learncard.com:credential:withdrawn-outcome';
            const learnerContracts = learner.clients.fullAuth.contracts;
            await learnerContracts.updateReferralOutcome({ termsUri, uri });
            for (const response of await readAll(contractUri))
                expect(JSON.stringify(response.records)).toContain(uri);

            await learnerContracts.withdrawConsent({ uri: termsUri });
            const history = await learnerContracts.getConsentedContracts();
            const withdrawn = history.records.find(record => record.uri === termsUri);
            expect(withdrawn?.status).toBe('withdrawn');
            expect(withdrawn?.terms.outcomes).toBeUndefined();
            for (const response of await readAll(contractUri)) expect(response.records).toEqual([]);

            const terms = { ...normalFullTerms, outcomes: [uri] };
            if (path === 'version review') {
                // Simulate a term withdrawn before the active selections were cleared.
                await neogma.queryRunner.run(
                    'MATCH (terms:ConsentFlowTerms {id:$id}) SET terms.`terms.outcomes` = [$uri]',
                    { id: termsUri.split(':').at(-1)!, uri }
                );
                await learnerContracts.updateConsentedContractTerms({
                    uri: termsUri,
                    terms,
                    acceptVersion: 1,
                });
            } else {
                await learnerContracts.consentToContract({ contractUri, terms });
            }

            for (const response of await readAll(contractUri)) {
                expect(response.records).toHaveLength(1);
                expect(JSON.stringify(response.records)).not.toContain(uri);
            }
            const audit = await learnerContracts.getTermsTransactionHistory({ uri: termsUri });
            expect(audit.records).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ action: 'withdraw' }),
                    expect.objectContaining({ outcomeChange: { uri, remove: false } }),
                ])
            );
            await expect(learnerContracts.updateReferralOutcome({ termsUri, uri })).resolves.toBe(
                true
            );
        }
    );

    it('starts fresh without outcomes when renewing a consumed one-time consent', async () => {
        const { contractUri, termsUri } = await consent();
        const uri = 'lc:cloud:cloud.learncard.com:credential:one-time-outcome';
        const learnerContracts = learner.clients.fullAuth.contracts;
        await learnerContracts.updateReferralOutcome({ termsUri, uri });
        await learnerContracts.updateConsentedContractTerms({
            uri: termsUri,
            terms: normalFullTerms,
            oneTime: true,
        });
        expect((await learnerContracts.getConsentedContracts()).records[0]?.status).toBe(
            'consumed'
        );
        for (const response of await readAll(contractUri))
            expect(JSON.stringify(response.records)).toContain(uri);

        await learnerContracts.consentToContract({
            contractUri,
            terms: normalFullTerms,
            oneTime: false,
        });
        for (const response of await readAll(contractUri)) {
            expect(response.records).toHaveLength(1);
            expect(JSON.stringify(response.records)).not.toContain(uri);
        }
    });

    it.each(['terms', 'contract'] as const)('excludes expired %s on every route', async kind => {
        const past = '2000-01-01T00:00:00.000Z';
        const { contractUri, termsUri } = await consent({
            expiresAt: kind === 'terms' ? past : undefined,
        });
        // Seed an existing consent that subsequently expires, rather than consent to an expired contract.
        if (kind === 'contract') await seedLegacyExpiry(kind, contractUri, termsUri, past);
        for (const response of await readAll(contractUri)) expect(response.records).toEqual([]);
    });

    it('preserves one-time snapshots without permitting ongoing sync, then honors withdrawal', async () => {
        const { contractUri, termsUri } = await consent({ oneTime: true });
        const history = await learner.clients.fullAuth.contracts.getConsentedContracts();
        expect(history.records.find(record => record.uri === termsUri)?.status).toBe('consumed');
        for (const response of await readAll(contractUri)) {
            expect(response.records).toHaveLength(1);
            expect(JSON.stringify(response)).toContain('achievement1');
        }
        await expect(
            learner.clients.fullAuth.contracts.syncCredentialsToContract({
                termsUri,
                categories: { Achievement: ['urn:synthetic:new'] },
            })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        await learner.clients.fullAuth.contracts.withdrawConsent({ uri: termsUri });
        for (const response of await readAll(contractUri)) expect(response.records).toEqual([]);
    });

    it('persists suspension when a re-consent deadline has passed', async () => {
        const { termsUri } = await consent();
        const termsId = termsUri.split(':').at(-1)!;
        await ConsentFlowTerms.update(
            { status: 'needs_reconsent', reconsentDeadline: '2026-10-14T00:00:00.000Z' },
            { where: { id: termsId } }
        );

        await expect(suspendExpiredConsentFlowTerms('2026-10-15T00:00:00.000Z')).resolves.toEqual({
            suspended: 1,
        });
        const terms = await ConsentFlowTerms.findOne({ where: { id: termsId } });
        expect(terms?.dataValues.status).toBe('suspended');
        expect(terms?.dataValues.updatedAt).toBe('2026-10-15T00:00:00.000Z');
        await expect(suspendExpiredConsentFlowTerms('2026-10-15T00:00:00.000Z')).resolves.toEqual({
            suspended: 0,
        });
    });
    it('excludes consumed access without the explicit one-time flag', async () => {
        const { contractUri, termsUri } = await consent();
        await ConsentFlowTerms.update(
            { status: 'consumed' },
            { where: { id: termsUri.split(':').at(-1)! } }
        );
        for (const response of await readAll(contractUri)) expect(response.records).toEqual([]);
    });

    it('also expires one-time snapshots', async () => {
        const { contractUri } = await consent({ oneTime: true, expiresAt: '2000-01-01T00:00:00Z' });
        for (const response of await readAll(contractUri)) expect(response.records).toEqual([]);
    });

    it.each(['disabled', 'unspecified', 'expired'] as const)(
        'excludes %s category URIs and filters by permitted data on every route',
        async kind => {
            const terms = structuredClone(normalFullTerms);
            terms.read.credentials.categories.Achievement = {
                shared: ['urn:synthetic:blocked'],
                sharing: kind === 'expired' ? true : kind === 'disabled' ? false : undefined,
                shareUntil: kind === 'expired' ? '2000-01-01T00:00:00Z' : undefined,
            };
            const { contractUri } = await consent({ terms });
            for (const response of await readAll(contractUri)) {
                expect(response.records).toHaveLength(1);
                expect(response.records[0]!.personal).toEqual(normalFullTerms.read.personal);
                expect(JSON.stringify(response)).not.toContain('urn:synthetic:blocked');
                expect(JSON.stringify(response)).toContain('id1');
            }
            for (const response of await readAll(contractUri, {
                credentials: { categories: { Achievement: true } },
            })) {
                expect(response.records).toEqual([]);
            }
            for (const response of await readAll(contractUri, {
                credentials: { categories: { Achievement: false } },
            })) {
                expect(response.records).toHaveLength(1);
                expect(JSON.stringify(response)).not.toContain('urn:synthetic:blocked');
            }
        }
    );

    it('returns an empty credential collection for valid terms without categories', async () => {
        const { contractUri } = await consent({ terms: minimalTerms, minimal: true });
        const [byContract, byDid, aggregate] = await readAll(contractUri);
        expect(byContract!.records[0]!.credentials).toEqual({ categories: {} });
        expect(aggregate!.records[0]!.credentials).toEqual({ categories: {} });
        expect(byDid!.records[0]!.credentials).toEqual([]);
        expect(byDid!.records[0]!.personal).toEqual(minimalTerms.read.personal);
    });

    it('hides saved URIs when credential sharing is disabled globally', async () => {
        const terms = structuredClone(normalFullTerms);
        terms.read.credentials.sharing = false;
        const { contractUri } = await consent({ terms });
        for (const response of await readAll(contractUri)) {
            expect(response.records).toHaveLength(1);
            expect(JSON.stringify(response)).not.toContain('achievement1');
            expect(JSON.stringify(response)).not.toContain('id1');
        }
        for (const response of await readAll(contractUri, {
            credentials: { categories: { Achievement: true } },
        })) {
            expect(response.records).toEqual([]);
        }
        for (const response of await readAll(contractUri, {
            credentials: { categories: { Achievement: false } },
        })) {
            expect(response.records).toHaveLength(1);
        }
    });

    it.each(['terms', 'contract'] as const)(
        'excludes malformed legacy %s expiry without failing the query',
        async kind => {
            const { contractUri, termsUri } = await consent();
            await seedLegacyExpiry(kind, contractUri, termsUri, 'invalid-legacy-date');
            for (const response of await readAll(contractUri)) expect(response.records).toEqual([]);
        }
    );

    it('projects only requested categories consistently', async () => {
        const { contractUri } = await consent();
        for (const response of await readAll(contractUri, {
            credentials: { categories: { Achievement: true } },
        })) {
            expect(JSON.stringify(response)).toContain('achievement1');
            expect(JSON.stringify(response)).not.toContain('id1');
        }
    });

    it('keeps accepted snapshots isolated across consenters, contracts, and versions', async () => {
        const first = await consent({
            terms: {
                ...structuredClone(normalFullTerms),
                read: { ...normalFullTerms.read, personal: { name: 'first-grant' } },
            },
        });
        const changed = await owner.clients.fullAuth.contracts.updateConsentFlowContract({
            uri: first.contractUri,
            changes: { contract: { read: { personal: { email: { required: true } } } } },
            reason: 'Verify enrolled learners',
        });
        const secondLearner = await getUser(randomBytes(32).toString('hex'));
        await secondLearner.clients.fullAuth.profile.createProfile({
            profileId: `boundary-third-${randomBytes(5).toString('hex')}`,
        });
        await secondLearner.clients.fullAuth.contracts.consentToContract({
            contractUri: first.contractUri,
            terms: {
                ...structuredClone(normalFullTerms),
                read: {
                    ...normalFullTerms.read,
                    personal: { name: 'second-grant', email: 'second@example.test' },
                },
            },
        });
        const otherContract = await consent({
            terms: {
                ...structuredClone(normalFullTerms),
                read: { ...normalFullTerms.read, personal: { name: 'other-contract' } },
            },
        });

        const response = await owner.clients.fullAuth.contracts.getConsentedData({ limit: 10 });
        const names = response.records.map(record => record.personal?.name).sort();
        expect(names).toEqual(['first-grant', 'other-contract', 'second-grant']);
        expect(response.records).toHaveLength(3);

        const firstContract = await owner.clients.fullAuth.contracts.getConsentedDataForContract({
            uri: first.contractUri,
            limit: 10,
        });
        expect(firstContract.records.map(record => record.personal?.name).sort()).toEqual([
            'first-grant',
            'second-grant',
        ]);
        expect(
            firstContract.records.find(record => record.personal?.name === 'first-grant')?.personal
        ).toEqual({ name: 'first-grant' });
        expect(
            firstContract.records.find(record => record.personal?.name === 'second-grant')?.personal
        ).toEqual({ name: 'second-grant', email: 'second@example.test' });
        expect(changed.version).toBe(2);
        expect(otherContract.contractUri).not.toBe(first.contractUri);
    });

    it('filters expired terms and accepts opaque contract/profile cursors', async () => {
        const { contractUri, termsUri } = await consent();
        const secondLearner = await getUser(randomBytes(32).toString('hex'));
        await secondLearner.clients.fullAuth.profile.createProfile({
            profileId: `boundary-second-${randomBytes(5).toString('hex')}`,
        });
        await secondLearner.clients.fullAuth.contracts.consentToContract({
            contractUri,
            terms: normalFullTerms,
            expiresAt: '2000-01-01T00:00:00Z',
        });
        // Put the expired row first, so filtering after LIMIT would hide the live row.
        await ConsentFlowTerms.update(
            { updatedAt: '2001-01-01T00:00:00Z' },
            {
                where: { id: termsUri.split(':').at(-1)! },
            }
        );
        for (const response of await readAll(contractUri, {}, { limit: 1 })) {
            expect(response.records).toHaveLength(1);
            expect(response.hasMore).toBe(false);
        }
        const cursor = encodeConsentedDataCursor(
            '2001-01-01T00:00:00Z',
            termsUri.split(':').at(-1)!
        );
        for (const page of await Promise.all([
            owner.clients.fullAuth.contracts.getConsentedDataForContract({
                uri: contractUri,
                cursor,
                limit: 1,
            }),
            owner.clients.fullAuth.contracts.getConsentedData({ cursor, limit: 1 }),
        ])) {
            expect(page.records).toEqual([]);
        }
    });

    it('paginates per-DID data across contracts after excluding expired consent', async () => {
        const { termsUri } = await consent();
        await ConsentFlowTerms.update(
            { updatedAt: '2001-01-01T00:00:00Z' },
            { where: { id: termsUri.split(':').at(-1)! } }
        );
        await consent({ expiresAt: '2000-01-01T00:00:00Z' });
        const response = await owner.clients.fullAuth.contracts.getConsentedDataForDid({
            did: learnerDid,
            limit: 1,
        });
        expect(response.records).toHaveLength(1);
        expect(response.hasMore).toBe(false);
        const next = await owner.clients.fullAuth.contracts.getConsentedDataForDid({
            did: learnerDid,
            limit: 1,
            cursor: response.cursor,
        });
        expect(next.records).toEqual([]);
    });
    it('keyset-paginates tied timestamps and advances over expired scanned terms', async () => {
        const contractUri = await owner.clients.fullAuth.contracts.createConsentFlowContract({
            name: 'Tied-page regression',
            contract: normalContract,
        });
        const termIds: string[] = [];
        for (let index = 0; index < 51; index++) {
            const holder = await getUser(randomBytes(32).toString('hex'));
            await holder.clients.fullAuth.profile.createProfile({
                profileId: `tied-holder-${randomBytes(5).toString('hex')}`,
            });
            const { termsUri } = await holder.clients.fullAuth.contracts.consentToContract({
                contractUri,
                terms: {
                    ...normalFullTerms,
                    read: {
                        ...normalFullTerms.read,
                        personal: { name: `Holder ${index}` },
                    },
                },
            });
            termIds.push(termsUri.split(':').at(-1)!);
        }
        await owner.clients.fullAuth.contracts.updateConsentFlowContract({
            uri: contractUri,
            changes: { subtitle: 'One publication updates the entire cohort' },
        });
        const expired = await neogma.queryRunner.run(
            `MATCH (terms:ConsentFlowTerms) WHERE terms.id IN $ids
             WITH terms ORDER BY terms.id SKIP 24 LIMIT 1
             SET terms.expiresAt='2000-01-01T00:00:00Z'
             RETURN terms['terms.read.personal.name'] AS name`,
            { ids: termIds }
        );
        const expiredName = String(expired.records[0].get('name'));
        const expectedNames = new Set(
            Array.from({ length: 51 }, (_, index) => `Holder ${index}`).filter(
                name => name !== expiredName
            )
        );
        const readers = [
            (cursor?: string) =>
                owner.clients.fullAuth.contracts.getConsentedDataForContract({
                    uri: contractUri,
                    limit: 25,
                    cursor,
                }),
            (cursor?: string) =>
                owner.clients.fullAuth.contracts.getConsentedData({
                    limit: 25,
                    cursor,
                }),
        ];
        for (const read of readers) {
            const seenNames = new Set<string>();
            let cursor: string | undefined;
            do {
                const page = await read(cursor);
                for (const record of page.records) {
                    const name = record.personal.name;
                    expect(seenNames.has(name)).toBe(false);
                    seenNames.add(name);
                }
                if (!page.hasMore) break;
                expect(page.cursor).toBeDefined();
                expect(page.cursor).not.toBe(cursor);
                cursor = page.cursor;
            } while (cursor);
            expect(seenNames).toEqual(expectedNames);
        }
    });
    it('rejects malformed and obsolete date-only cursors with BAD_REQUEST', async () => {
        const { contractUri, termsUri } = await consent();
        const requests = [
            () =>
                owner.clients.fullAuth.contracts.getConsentedDataForContract({
                    uri: contractUri,
                    limit: 1,
                    cursor: '2025-01-01T00:00:00Z',
                }),
            () =>
                owner.clients.fullAuth.contracts.getConsentedData({
                    limit: 1,
                    cursor: 'not-a-cursor',
                }),
            () =>
                owner.clients.fullAuth.contracts.getConsentedDataForDid({
                    did: learnerDid,
                    limit: 1,
                    cursor: '2025-01-01T00:00:00Z',
                }),
            () =>
                learner.clients.fullAuth.contracts.getConsentedContracts({
                    limit: 1,
                    cursor: '2025-01-01T00:00:00Z',
                }),
            () =>
                learner.clients.fullAuth.contracts.getTermsTransactionHistory({
                    uri: termsUri,
                    limit: 1,
                    cursor: 'not-a-cursor',
                }),
        ];
        for (const request of requests) {
            await expect(request()).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        }
    });

    it('paginates tied holder-list, export, and between-profile cohorts with null update dates', async () => {
        const termsIds: string[] = [];
        for (let index = 0; index < 101; index++) {
            const { termsUri } = await consent();
            termsIds.push(termsUri.split(':').at(-1)!);
        }
        await neogma.queryRunner.run(
            `MATCH (terms:ConsentFlowTerms) WHERE terms.id IN $ids
             SET terms.updatedAt = '2020-01-01T00:00:00Z'`,
            { ids: termsIds }
        );
        const nullTimestampId = termsIds.at(-1)!;
        await neogma.queryRunner.run(
            `MATCH (terms:ConsentFlowTerms {id:$id}) REMOVE terms.updatedAt`,
            { id: nullTimestampId }
        );

        const seenTerms = new Set<string>();
        let cursor: string | undefined;
        do {
            const page = await learner.clients.fullAuth.contracts.getConsentedContracts({
                limit: 25,
                cursor,
            });
            for (const record of page.records) {
                expect(seenTerms.has(record.uri)).toBe(false);
                seenTerms.add(record.uri);
            }
            if (!page.hasMore) break;
            expect(page.cursor).toBeDefined();
            cursor = page.cursor;
        } while (cursor);
        expect(seenTerms.size).toBe(101);

        const exported = await learner.clients.fullAuth.credential.getHolderExportMetadata();
        expect(new Set(exported.consentRecords.map(record => record.termsUri))).toEqual(seenTerms);

        const betweenTerms = new Set<string>();
        cursor = undefined;
        do {
            const page = await owner.clients.fullAuth.contracts.getConsentedDataForDid({
                did: learnerDid,
                limit: 25,
                cursor,
            });
            for (const record of page.records) {
                expect(betweenTerms.has(record.termsUri)).toBe(false);
                betweenTerms.add(record.termsUri);
            }
            if (!page.hasMore) break;
            expect(page.cursor).toBeDefined();
            cursor = page.cursor;
        } while (cursor);
        expect(betweenTerms.size).toBe(101);
    });

    it('keeps tied transaction history complete in public pages and holder exports', async () => {
        const { termsUri } = await consent();
        const terms = structuredClone(normalFullTerms);
        for (let index = 0; index < 101; index++) {
            terms.read.personal.name = `Saved choice ${index}`;
            await learner.clients.fullAuth.contracts.updateConsentedContractTerms({
                uri: termsUri,
                terms,
            });
        }
        const tied = await neogma.queryRunner.run(
            `MATCH (transaction:ConsentFlowTransaction)-[:${ConsentFlowTransaction.getRelationshipByAlias('isFor').name}]->(:ConsentFlowTerms {id:$id})
             SET transaction.date='2020-01-01T00:00:00Z'
             RETURN transaction.id AS id`,
            { id: termsUri.split(':').at(-1)! }
        );
        const expected = new Set(tied.records.map(record => String(record.get('id'))));
        expect(expected.size).toBe(102);
        const seen = new Set<string>();
        let cursor: string | undefined;
        do {
            const page = await learner.clients.fullAuth.contracts.getTermsTransactionHistory({
                uri: termsUri,
                limit: 25,
                cursor,
            });
            for (const record of page.records) {
                expect(seen.has(record.id)).toBe(false);
                seen.add(record.id);
            }
            cursor = page.hasMore ? page.cursor : undefined;
        } while (cursor);
        expect(seen).toEqual(expected);
        const exported = await learner.clients.fullAuth.credential.getHolderExportMetadata();
        const record = exported.consentRecords.find(record => record.termsUri === termsUri);
        expect(record?.transactions).toHaveLength(expected.size);
        expect(new Set(record!.transactions.map(transaction => transaction.id))).toEqual(expected);
    });

    it('attaches outcomes only to their referral, appends concurrently, and preserves them on term edits', async () => {
        const { contractUri, termsUri } = await consent();
        const sibling = await consent({
            terms: {
                ...structuredClone(normalFullTerms),
                outcomes: ['lc:cloud:cloud.learncard.com:credential:unreviewed'],
            },
        });
        const uris = [
            'lc:cloud:cloud.learncard.com:credential:outcome-a',
            'lc:cloud:cloud.learncard.com:credential:outcome-b',
        ];
        await expect(
            owner.clients.fullAuth.contracts.updateReferralOutcome({
                termsUri,
                uri: 'lc:cloud:cloud.learncard.com:credential:owner-attempt',
            })
        ).rejects.toThrow();
        // Inspect queued payloads before delivery legitimately scrubs their sensitive contents.
        const dispatch = vi
            .spyOn(contractEvents, 'tryDispatchContractEvent')
            .mockResolvedValue(undefined);
        try {
            await Promise.all(
                uris.map(uri =>
                    learner.clients.fullAuth.contracts.updateReferralOutcome({ termsUri, uri })
                )
            );
            const audit = await neogma.queryRunner.run(
                `MATCH (transaction:ConsentFlowTransaction)-[:IS_FOR]->(terms:ConsentFlowTerms {id:$id})
                 MATCH (event:ConsentFlowEvent {id:transaction.id})
                 WHERE transaction.\`outcomeChange.uri\` IS NOT NULL
                 RETURN transaction.\`outcomeChange.uri\` AS uri,
                        transaction.\`outcomeChange.remove\` AS remove, event.payload AS payload`,
                { id: termsUri.split(':').at(-1)! }
            );
            expect(audit.records).toHaveLength(2);
            expect(audit.records.map(record => record.get('uri')).sort()).toEqual([...uris].sort());
            for (const record of audit.records) {
                const payload = JSON.parse(record.get('payload'));
                expect(payload.outcomeChange).toEqual({ uri: record.get('uri'), remove: false });
                expect(payload.terms).toBeUndefined();
            }
        } finally {
            dispatch.mockRestore();
        }

        const filtered = await readAll(contractUri, {
            credentials: { categories: { Achievement: true } },
        });
        for (const response of filtered) {
            const credentials = response.records[0]!.credentials;
            if (Array.isArray(credentials))
                expect(credentials.filter(item => item.category === 'Outcome')).toEqual([]);
            else expect(credentials.selected).toBeUndefined();
        }

        const terms = structuredClone(normalFullTerms);
        await learner.clients.fullAuth.contracts.updateConsentedContractTerms({
            uri: termsUri,
            terms,
        });
        await learner.clients.fullAuth.contracts.updateConsentedContractTerms({
            uri: termsUri,
            terms,
            acceptVersion: 1,
        });
        await learner.clients.fullAuth.contracts.syncCredentialsToContract({
            termsUri,
            categories: { Achievement: ['achievement1'] },
        });
        const recipientData = await owner.clients.fullAuth.contracts.getConsentedDataForDid({
            did: learnerDid,
            query: { id: contractUri.split(':').at(-1)! },
        });
        expect(recipientData.records[0]?.credentials).toEqual(
            expect.arrayContaining(uris.map(uri => ({ category: 'Outcome', uri })))
        );
        expect(recipientData.records[0]?.terms.outcomes).toEqual(expect.arrayContaining(uris));
        const contractData = await owner.clients.fullAuth.contracts.getConsentedDataForContract({
            uri: contractUri,
        });
        expect(contractData.records[0]?.credentials.selected).toEqual(
            expect.arrayContaining(uris.map(uri => ({ category: 'Outcome', uri })))
        );
        const siblingData = await owner.clients.fullAuth.contracts.getConsentedDataForDid({
            did: learnerDid,
            query: { id: sibling.contractUri.split(':').at(-1)! },
        });
        expect(
            siblingData.records[0]?.credentials.filter(item => item.category === 'Outcome')
        ).toEqual([]);

        await learner.clients.fullAuth.contracts.updateReferralOutcome({
            termsUri,
            uri: uris[0]!,
            remove: true,
        });
        const afterDetach = await owner.clients.fullAuth.contracts.getConsentedDataForDid({
            did: learnerDid,
            query: { id: contractUri.split(':').at(-1)! },
        });
        expect(afterDetach.records[0]?.credentials).not.toContainEqual({
            category: 'Outcome',
            uri: uris[0],
        });
        expect(afterDetach.records[0]?.terms.read.credentials.categories).toEqual(
            normalFullTerms.read.credentials.categories
        );
        await learner.clients.fullAuth.contracts.updateReferralOutcome({
            termsUri,
            uri: uris[1]!,
            remove: true,
        });
        const afterLastDetach = await owner.clients.fullAuth.contracts.getConsentedDataForDid({
            did: learnerDid,
            query: { id: contractUri.split(':').at(-1)! },
        });
        expect(afterLastDetach.records[0]?.terms.outcomes).toEqual([]);
        await learner.clients.fullAuth.contracts.updateConsentedContractTerms({
            uri: termsUri,
            terms,
        });
        const afterEdit = await owner.clients.fullAuth.contracts.getConsentedDataForDid({
            did: learnerDid,
            query: { id: contractUri.split(':').at(-1)! },
        });
        expect(afterEdit.records[0]?.terms.outcomes).toEqual([]);
    });

    it('preserves a generic Outcome category when no individual outcome is attached', async () => {
        const uri = 'lc:cloud:cloud.learncard.com:credential:category-outcome';
        const contractUri = await owner.clients.fullAuth.contracts.createConsentFlowContract({
            name: 'Generic Outcome category',
            contract: {
                read: {
                    personal: {},
                    credentials: { categories: { Outcome: { required: false } } },
                },
                write: { personal: {}, credentials: { categories: {} } },
            },
        });
        await learner.clients.fullAuth.contracts.consentToContract({
            contractUri,
            terms: {
                read: {
                    personal: {},
                    credentials: {
                        sharing: true,
                        categories: { Outcome: { sharing: true, shared: [uri] } },
                    },
                },
                write: { personal: {}, credentials: { categories: {} } },
            },
        });
        for (const response of await readAll(contractUri, {
            credentials: { categories: { Outcome: true } },
        })) {
            expect(response.records).toHaveLength(1);
            const credentials = response.records[0]!.credentials;
            if (Array.isArray(credentials))
                expect(credentials).toContainEqual({ category: 'Outcome', uri });
            else expect(credentials.categories.Outcome).toEqual([uri]);
        }
    });

    it('keeps outcomes selectable with category sharing disabled', async () => {
        const terms = structuredClone(normalFullTerms);
        terms.read.credentials.sharing = false;
        const { contractUri, termsUri } = await consent({ terms });
        const uri = 'lc:cloud:cloud.learncard.com:credential:independent';
        await learner.clients.fullAuth.contracts.updateReferralOutcome({ termsUri, uri });
        for (const response of await readAll(contractUri, {
            credentials: { categories: { Outcome: true } },
        })) {
            expect(response.records).toHaveLength(1);
            const credentials = response.records[0]!.credentials;
            const selected = Array.isArray(credentials) ? credentials : credentials.selected;
            expect(selected).toContainEqual({ category: 'Outcome', uri });
        }
    });

    it('enforces the cap under lock and leaves audit and version untouched for no-ops', async () => {
        const { termsUri } = await consent();
        const id = termsUri.split(':').at(-1)!;
        const existing = Array.from(
            { length: 99 },
            (_, i) => `lc:cloud:cloud.learncard.com:credential:seed-${i}`
        );
        await neogma.queryRunner.run(
            'MATCH (terms:ConsentFlowTerms {id:$id}) SET terms.`terms.outcomes` = $existing',
            { id, existing }
        );
        const candidates = [
            'lc:cloud:cloud.learncard.com:credential:cap-a',
            'lc:cloud:cloud.learncard.com:credential:cap-b',
        ];
        const results = await Promise.allSettled(
            candidates.map(uri =>
                learner.clients.fullAuth.contracts.updateReferralOutcome({ termsUri, uri })
            )
        );
        expect(
            results.filter(result => result.status === 'fulfilled' && result.value === true)
        ).toHaveLength(1);
        expect(results.filter(result => result.status === 'rejected')).toHaveLength(1);
        const snapshot = async () => {
            const result = await neogma.queryRunner.run(
                `MATCH (terms:ConsentFlowTerms {id:$id})
                 OPTIONAL MATCH (transaction:ConsentFlowTransaction)-[:IS_FOR]->(terms)
                 WITH terms, count(transaction) AS transactions
                 OPTIONAL MATCH (event:ConsentFlowEvent {termsId:$id})
                 RETURN terms.mutationVersion AS version, terms.\`terms.outcomes\` AS outcomes,
                        transactions, count(event) AS events`,
                { id }
            );
            const row = result.records[0]!;
            return {
                version: row.get('version')?.toString(),
                outcomes: row.get('outcomes') as string[],
                transactions: row.get('transactions').toNumber(),
                events: row.get('events').toNumber(),
            };
        };
        const before = await snapshot();
        expect(before.outcomes).toHaveLength(100);
        const attached = candidates.find(uri => before.outcomes.includes(uri))!;
        expect(
            await learner.clients.fullAuth.contracts.updateReferralOutcome({
                termsUri,
                uri: attached,
            })
        ).toBe(false);
        expect(
            await learner.clients.fullAuth.contracts.updateReferralOutcome({
                termsUri,
                uri: 'lc:cloud:cloud.learncard.com:credential:absent',
                remove: true,
            })
        ).toBe(false);
        expect(await snapshot()).toEqual(before);
        expect(
            await learner.clients.fullAuth.contracts.updateReferralOutcome({
                termsUri,
                uri: attached,
                remove: true,
            })
        ).toBe(true);
        expect((await snapshot()).outcomes).toHaveLength(99);
        const retries = await Promise.all(
            [0, 1].map(() =>
                learner.clients.fullAuth.contracts.updateReferralOutcome({
                    termsUri,
                    uri: attached,
                })
            )
        );
        expect(retries.sort()).toEqual([false, true]);
        const afterRetries = await snapshot();
        expect(afterRetries.outcomes.filter(uri => uri === attached)).toHaveLength(1);
        expect(afterRetries.transactions).toBe(before.transactions + 2);
        expect(afterRetries.events).toBe(before.events + 2);
    });

    it.each([
        { kind: 'unsupported scheme', uri: 'urn:encrypted:legacy-outcome' },
        { kind: 'oversized reference', uri: `legacy:${'a'.repeat(2050)}` },
    ])('allows only the learner to remove a legacy outcome reference ($kind)', async ({ uri }) => {
        const { contractUri, termsUri } = await consent();
        await neogma.queryRunner.run(
            'MATCH (terms:ConsentFlowTerms {id:$id}) SET terms.`terms.outcomes` = [$uri]',
            { id: termsUri.split(':').at(-1)!, uri }
        );
        await expect(
            owner.clients.fullAuth.contracts.updateReferralOutcome({
                termsUri,
                uri,
                remove: true,
            })
        ).rejects.toThrow('Profile does not own these terms');
        expect(
            await learner.clients.fullAuth.contracts.updateReferralOutcome({
                termsUri,
                uri,
                remove: true,
            })
        ).toBe(true);
        for (const response of await readAll(contractUri)) {
            expect(response.records).toHaveLength(1);
            expect(JSON.stringify(response.records[0])).not.toContain(uri);
        }
    });

    it.each([
        'urn:encrypted:outcome',
        'lc:cloud:cloud.learncard.com:profile:wrong',
        'lc:cloud:cloud.learncard.com:credential:bad/id',
        `lc:cloud:cloud.learncard.com:credential:${'a'.repeat(2050)}`,
    ])('rejects unsupported outcome URI %s', async uri => {
        const { termsUri } = await consent();
        await expect(
            learner.clients.fullAuth.contracts.updateReferralOutcome({ termsUri, uri })
        ).rejects.toThrow();
    });
});
