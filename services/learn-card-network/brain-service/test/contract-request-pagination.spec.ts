import { randomBytes } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContractSentRequest } from '@learncard/types';
import { neogma } from '@instance';
import { getUser } from './helpers/getClient';
import { normalContract } from './helpers/contract';
import { openApiDocument } from '../src/openapi';
import { attachContractRequestInvitesForProfile } from '@helpers/contract-request-invites.helpers';

vi.setConfig({ hookTimeout: 60_000, testTimeout: 30_000 });

const actor = async (role: string) => {
    const user = await getUser(randomBytes(32).toString('hex'));
    const profileId = `page-${role}-${randomBytes(4).toString('hex')}`;
    await user.clients.fullAuth.profile.createProfile({ profileId });
    return { ...user, profileId };
};
type Actor = Awaited<ReturnType<typeof actor>>;
const identity = (row: ContractSentRequest) => row.requestId ?? row.profile!.profileId;

describe('sent-request database pagination', () => {
    let owner: Actor;
    let sender: Actor;
    let otherSender: Actor;
    let outsider: Actor;
    let contractUri: string;
    beforeAll(async () => {
        [owner, sender, otherSender, outsider] = await Promise.all([
            actor('owner'),
            actor('sender'),
            actor('other'),
            actor('outsider'),
        ]);
    });
    beforeEach(async () => {
        contractUri = await owner.clients.fullAuth.contracts.createConsentFlowContract({
            name: 'Synthetic pagination',
            contract: normalContract,
            recipients: [sender.profileId, otherSender.profileId],
        });
    });

    // Seed storage inputs in one statement; verified reads still use real route handlers and Neo4j.
    const seed = async (count: number) => {
        const suffix = randomBytes(4).toString('hex');
        const rows = Array.from({ length: count }, (_, index) => ({
            kind: index % 5,
            profileId: `page-target-${suffix}-${index}`,
            requestId: index % 5 === 0 ? null : `req-${suffix}-${String(index).padStart(5, '0')}`,
            requestedBy: index % 5 === 4 ? otherSender.profileId : sender.profileId,
            email: `page-${suffix}-${index}@example.test`,
        }));
        await neogma.queryRunner.run(
            `MATCH (c:ConsentFlowContract {id:$id})
             UNWIND $rows AS row
             FOREACH (_ IN CASE WHEN row.kind <> 2 THEN [1] ELSE [] END |
                 CREATE (p:Profile {profileId:row.profileId, displayName:row.profileId,
                     shortBio:'', bio:'', did:'did:key:synthetic',
                     notificationsWebhook:'https://private.example.test/secret'})
                 CREATE (c)-[r:REQUESTED_FOR {status:'pending', readStatus:'unseen', requestedAt:$date}]->(p)
                 SET r.requestId = row.requestId,
                     r.requestedBy = CASE WHEN row.kind = 0 THEN null ELSE row.requestedBy END,
                     r.addressedByEmail = row.kind = 3)
             FOREACH (_ IN CASE WHEN row.kind IN [2,3] THEN [1] ELSE [] END |
                 CREATE (c)-[:HAS_REQUEST_INVITE]->(i:ContractRequestInvite {
                     id:row.requestId, email:row.email, requestedBy:row.requestedBy,
                     requestedAt:$date, expiresAt:'2100-01-01T00:00:00.000Z', status:'pending'})
                 SET i.attachedProfileId = CASE WHEN row.kind = 3 THEN row.profileId ELSE null END)`,
            { id: contractUri.split(':').at(-1), rows, date: '2026-01-01T00:00:00.000Z' }
        );
        return rows;
    };
    const page = (limit?: number, cursor?: string, viewer = owner) =>
        viewer.clients.fullAuth.contracts.getPaginatedContractSentRequests({
            contractUri,
            limit,
            cursor,
        });
    const traverse = async (limit: number, viewer = owner) => {
        const rows: ContractSentRequest[] = [];
        const cursors = new Set<string>();
        let cursor: string | undefined;
        do {
            const result = await page(limit, cursor, viewer);
            expect(result.records.length).toBeLessThanOrEqual(limit);
            rows.push(...result.records);
            if (!result.hasMore) {
                expect(result.cursor).toBeUndefined();
                break;
            }
            expect(result.cursor).toBeTruthy();
            expect(cursors.has(result.cursor!)).toBe(false);
            cursors.add(result.cursor!);
            cursor = result.cursor;
        } while (cursor);
        return rows;
    };

    it('exports additive page schemas while preserving the legacy array response', () => {
        const paths = openApiDocument.paths!;
        const paginated = paths['/consent-flow-contracts/sent-requests/page']!.get!;
        expect(paginated.parameters).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    name: 'limit',
                    schema: expect.objectContaining({
                        type: 'integer',
                        minimum: 1,
                        maximum: 200,
                        default: 25,
                    }),
                }),
            ])
        );
        expect(paginated.responses!['200']).toMatchObject({
            content: {
                'application/json': {
                    schema: {
                        type: 'object',
                        properties: {
                            records: { type: 'array' },
                            hasMore: { type: 'boolean' },
                        },
                    },
                },
            },
        });
        expect(
            paths['/consent-flow-contracts/sent-requests']!.get!.responses!['200']
        ).toMatchObject({
            content: { 'application/json': { schema: { type: 'array' } } },
        });
    });
    it('returns an empty final page', async () => {
        expect(await page()).toEqual({ records: [], hasMore: false });
    });
    it('returns a single page with the same rows as the legacy array', async () => {
        await seed(4);
        const result = await page();
        expect(result.hasMore).toBe(false);
        expect(result.cursor).toBeUndefined();
        expect(result.records).toEqual(
            await owner.clients.fullAuth.contracts.getContractSentRequests({ contractUri })
        );
    });
    it('uses the existing default of 25', async () => {
        await seed(26);
        const first = await page();
        expect(first.records).toHaveLength(25);
        expect(first.hasMore).toBe(true);
        expect((await page(undefined, first.cursor)).records).toHaveLength(1);
    });
    it('returns exactly 200 rows as a final page without an extra cursor', async () => {
        await seed(200);
        const result = await page(200);
        expect(result.records).toHaveLength(200);
        expect(result.hasMore).toBe(false);
        expect(result.cursor).toBeUndefined();
    });
    it('traverses more than 200 mixed requests without duplicates or omissions', async () => {
        const seeded = await seed(251);
        const first = await page(200);
        expect(first.records).toHaveLength(200);
        expect(first.hasMore).toBe(true);
        const last = await page(200, first.cursor);
        expect(last.records).toHaveLength(51);
        expect(last.hasMore).toBe(false);
        expect(last.cursor).toBeUndefined();
        const all = [...first.records, ...last.records];
        expect(new Set(all.map(identity)).size).toBe(251);
        expect(all.map(identity).sort()).toEqual(
            seeded.map(row => row.requestId ?? row.profileId).sort()
        );
        const expected = await owner.clients.fullAuth.contracts.getContractSentRequests({
            contractUri,
        });
        expect(all.map(identity).sort()).toEqual(expected.map(identity).sort());
        expect(all.filter(row => !row.requestId)).toHaveLength(51);
        expect(all.filter(row => row.target && 'email' in row.target)).toHaveLength(100);
        expect(JSON.stringify(all)).not.toContain('private.example.test');
    });
    it('keeps tied timestamps and legacy rows stable across page boundaries', async () => {
        await seed(21);
        await neogma.queryRunner.run(
            `MATCH (:ConsentFlowContract {id:$id})-[r:REQUESTED_FOR]->()
             WHERE r.requestId IS NULL SET r.requestedAt = null`,
            { id: contractUri.split(':').at(-1) }
        );
        const oneAtATime = await traverse(1);
        const differentlySized = await traverse(7);
        expect(oneAtATime.map(identity)).toEqual(differentlySized.map(identity));
        expect(new Set(oneAtATime.map(identity)).size).toBe(21);
        expect(oneAtATime.filter(row => !row.requestedAt && !row.requestId)).toHaveLength(5);
        const attributedIds = oneAtATime.flatMap(row => (row.requestId ? [row.requestId] : []));
        expect(attributedIds).toEqual([...attributedIds].sort());
    });
    it('can repeat an invite after its storage identity changes during traversal', async () => {
        const seeded = await seed(4);
        const invitation = seeded[2]!;
        const target = await actor('attachment');
        await neogma.queryRunner.run(
            `MATCH (:ConsentFlowContract {id:$id})-[r:REQUESTED_FOR]->()
             WHERE r.requestId = $laterId SET r.requestedAt = '2100-01-01T00:00:00.000Z'`,
            { id: contractUri.split(':').at(-1), laterId: seeded[3]!.requestId }
        );
        const first = await page(3);
        expect(first.hasMore).toBe(true);
        expect(first.records.at(-1)).toMatchObject({
            requestId: invitation.requestId,
            target: { email: invitation.email },
        });
        await neogma.queryRunner.run(
            `MATCH (p:Profile {profileId:$profileId})
             CREATE (p)-[:HAS_CONTACT_METHOD]->(:ContactMethod {
                 id:$id, type:'email', value:$email, isVerified:true})`,
            {
                profileId: target.profileId,
                id: randomBytes(16).toString('hex'),
                email: invitation.email,
            }
        );
        expect(await attachContractRequestInvitesForProfile(target, 'localhost%3A3000')).toBe(1);
        const second = await page(3, first.cursor);
        expect(second.hasMore).toBe(false);
        expect(second.records[0]).toMatchObject({
            requestId: invitation.requestId,
            target: { email: invitation.email },
        });
        expect(second.records[0]!.profile).toBeUndefined();
        const all = [...first.records, ...second.records];
        expect(all.filter(row => row.requestId === invitation.requestId)).toHaveLength(2);
        const current = await owner.clients.fullAuth.contracts.getContractSentRequests({
            contractUri,
        });
        expect(current).toHaveLength(4);
        expect(current.filter(row => row.requestId === invitation.requestId)).toHaveLength(1);
    });
    it('includes visible alternate storage edges and excludes history-only rows', async () => {
        const rows = await seed(20);
        const types = [
            'PREVIOUS_VISIBLE_REQUEST',
            'PENDING_EMAIL_REQUEST',
            'CLOSED_DIRECT_REQUEST',
        ] as const;
        for (const [index, type] of types.entries()) {
            await neogma.queryRunner.run(
                `MATCH (c:ConsentFlowContract {id:$id})-[r:REQUESTED_FOR]->(p)
                 WHERE r.requestId = $requestId
                 CREATE (c)-[copy:${type}]->(p) SET copy = properties(r) DELETE r`,
                { id: contractUri.split(':').at(-1), requestId: rows[index * 5 + 1]!.requestId }
            );
        }
        const hidden = rows[16]!.requestId;
        await neogma.queryRunner.run(
            `MATCH (:ConsentFlowContract {id:$id})-[r:REQUESTED_FOR]->()
             WHERE r.requestId = $requestId SET r.requestHistoryOnly = true`,
            { id: contractUri.split(':').at(-1), requestId: hidden }
        );
        expect((await traverse(3)).map(identity).sort()).toEqual(
            rows
                .filter(row => row.requestId !== hidden)
                .map(row => row.requestId ?? row.profileId)
                .sort()
        );
    });
    it('filters recipient-specific visibility before applying page limits', async () => {
        const seeded = await seed(251);
        const rows = await traverse(17, sender);
        const expected = seeded.filter(row => row.kind !== 0 && row.kind !== 4);
        expect(rows.map(identity).sort()).toEqual(expected.map(row => row.requestId!).sort());
        expect(rows.every(row => row.requestedBy === sender.profileId)).toBe(true);
        for (const row of rows.filter(row => row.target && 'email' in row.target)) {
            expect(row).not.toHaveProperty('profile');
            expect(row.readStatus).toBeNull();
            expect(row.target).not.toHaveProperty('profile');
        }
        const other = await traverse(13, otherSender);
        expect(other.every(row => row.requestedBy === otherSender.profileId)).toBe(true);
    });
    it('matches legacy visibility and redaction for owners, writers and each recipient', async () => {
        await seed(51);
        const writer = await actor('writer');
        await neogma.queryRunner.run(
            `MATCH (c:ConsentFlowContract {id:$id}), (writer:Profile {profileId:$writer})
             CREATE (c)-[:CAN_WRITE]->(writer)
             CREATE (c)-[:HAS_REQUEST_INVITE]->(:ContractRequestInvite {
                 id:$inviteId, email:'other-recipient@example.test', requestedBy:$otherSender,
                 requestedAt:'2026-01-01T00:00:00.000Z',
                 expiresAt:'2100-01-01T00:00:00.000Z', status:'pending'})`,
            {
                id: contractUri.split(':').at(-1),
                writer: writer.profileId,
                inviteId: `parity-${randomBytes(5).toString('hex')}`,
                otherSender: otherSender.profileId,
            }
        );
        for (const viewer of [owner, writer, sender, otherSender]) {
            const legacy = await viewer.clients.fullAuth.contracts.getContractSentRequests({
                contractUri,
            });
            const paginated = await traverse(7, viewer);
            expect(paginated.map(row => JSON.stringify(row)).sort()).toEqual(
                legacy.map(row => JSON.stringify(row)).sort()
            );
            expect(paginated.some(row => row.target && 'email' in row.target)).toBe(true);
        }
        await expect(
            outsider.clients.fullAuth.contracts.getContractSentRequests({ contractUri })
        ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        await expect(page(7, undefined, outsider)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    });
    it('bounds database results on a representative 1001-request dataset', async () => {
        await seed(1001);
        const observed = vi.spyOn(neogma.queryRunner, 'run');
        const timings: number[] = [];
        let count = 0;
        let cursor: string | undefined;
        try {
            do {
                const start = performance.now();
                const result = await page(200, cursor);
                timings.push(performance.now() - start);
                count += result.records.length;
                cursor = result.hasMore ? result.cursor : undefined;
            } while (cursor);
            expect(count).toBe(1001);
            const queryResults = await Promise.all(
                observed.mock.calls.flatMap((args, index) =>
                    typeof args[0] === 'string' && args[0].includes('key LIMIT $limit')
                        ? [observed.mock.results[index]!.value]
                        : []
                )
            );
            expect(queryResults).toHaveLength(6);
            expect(queryResults.every(result => result.records.length <= 201)).toBe(true);
            const args = observed.mock.calls.find(
                args => typeof args[0] === 'string' && args[0].includes('key LIMIT $limit')
            )!;
            const profiled = await neogma.queryRunner.run(`PROFILE ${args[0]}`, args[1]);
            const operators = new Set<string>();
            type Plan = { operatorType: string; children?: Plan[] };
            const visit = (plan: Plan) => {
                operators.add(plan.operatorType);
                plan.children?.forEach(visit);
            };
            if (profiled.summary.profile) visit(profiled.summary.profile);
            console.log(
                'LC2376_PAGINATION_BENCHMARK',
                JSON.stringify({
                    dataset: count,
                    pages: timings.length,
                    routeMs: timings.map(ms => Math.round(ms * 100) / 100),
                    neo4jMs: queryResults.map(
                        result =>
                            Number(result.summary.resultAvailableAfter) +
                            Number(result.summary.resultConsumedAfter)
                    ),
                    returnedDbRows: queryResults.map(result => result.records.length),
                    queryOperators: [...operators].sort(),
                })
            );
        } finally {
            observed.mockRestore();
        }
    });
    it.each([0, -1, 1.5, 201])('rejects invalid page limit %s', async limit => {
        await expect(page(limit)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });
    it.each(['', 'garbage', 'v1.e30', 'v1.W10', 'v1.@@@@'])(
        'rejects malformed cursor %j',
        async cursor => {
            await expect(page(25, cursor)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        }
    );
    it('rejects cross-caller and cross-contract cursor reuse', async () => {
        await seed(6);
        const first = await page(1);
        await expect(page(1, first.cursor, sender)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        const another = await owner.clients.fullAuth.contracts.createConsentFlowContract({
            name: 'Other synthetic contract',
            contract: normalContract,
        });
        await expect(
            owner.clients.fullAuth.contracts.getPaginatedContractSentRequests({
                contractUri: another,
                limit: 1,
                cursor: first.cursor,
            })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });
    it('does not expose contract requests to an outsider, even with a valid cursor', async () => {
        await seed(6);
        const first = await page(1);
        await expect(page(1, first.cursor, outsider)).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
    });
});

describe('consented-data read limits', () => {
    let owner: Actor;
    let contractUri: string;
    beforeAll(async () => {
        owner = await actor('reader');
        contractUri = await owner.clients.fullAuth.contracts.createConsentFlowContract({
            name: 'Bounded data',
            contract: normalContract,
        });
    });
    const reads = (limit?: number) => [
        () =>
            owner.clients.fullAuth.contracts.getConsentedDataForContract({
                uri: contractUri,
                limit,
            }),
        () =>
            owner.clients.fullAuth.contracts.getConsentedDataForDid({
                did: owner.learnCard.id.did(),
                limit,
            }),
        () => owner.clients.fullAuth.contracts.getConsentedData({ limit }),
    ];
    it.each([0, -1, 1.5, 201])('rejects %s on each consented-data read variant', async limit => {
        for (const read of reads(limit))
            await expect(read()).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });
    it.each([undefined, 1, 200])('accepts the default and valid boundary %s', async limit => {
        for (const read of reads(limit))
            await expect(read()).resolves.toMatchObject({ hasMore: false, records: [] });
    });
});
