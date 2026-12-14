import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { neogma } from '@instance';
import { ensureClrChildEndorsementConstraints } from '../src/models/clr-child-endorsement-constraints';
import {
    getOwnedClrEndorsementVisibility,
    getVisibleClrEndorsementCounts,
    getVisibleClrEndorsements,
    registerClrEndorsementShare,
    setClrEndorsementVisibility,
} from '../src/accesslayer/clr-child-endorsements';

const owner = `clr-owner-${randomUUID()}`;
const other = `clr-owner-${randomUUID()}`;
const quotaOwner = `clr-owner-${randomUUID()}`;
const expiryOwner = `clr-owner-${randomUUID()}`;
const targetId = `urn:learncard:clr-child:sha256:${'a'.repeat(64)}`;
const otherTarget = `urn:learncard:clr-child:sha256:${'b'.repeat(64)}`;
const share = { kind: 'legacy' as const, id: `presentation:${randomUUID()}` };
const capability = 'c'.repeat(64);
const envelopeIv = 'A'.repeat(16);

beforeAll(async () => {
    await ensureClrChildEndorsementConstraints();
    await neogma.queryRunner.run(
        'CREATE (:Profile {profileId:$owner}), (:Profile {profileId:$other}), (:Profile {profileId:$quotaOwner}), (:Profile {profileId:$expiryOwner})',
        { owner, other, quotaOwner, expiryOwner }
    );
});
afterAll(async () => {
    await neogma.queryRunner.run(
        'MATCH (n) WHERE n.owner IN $owners OR n.profileId IN $owners OR n.ownerProfileId IN $owners DETACH DELETE n',
        { owners: [owner, other, quotaOwner, expiryOwner] }
    );
    await neogma.queryRunner.getDriver().close();
});

describe('CLR endorsement grants', () => {
    it('isolates owners, capabilities, revisions and targets and removes hidden entries immediately', async () => {
        const input = { share, capability, targetIds: [targetId] };
        expect(await registerClrEndorsementShare(owner, input)).toBe(true);
        expect(
            await registerClrEndorsementShare(other, { ...input, targetIds: [otherTarget] })
        ).toBe(false);
        await setClrEndorsementVisibility(owner, {
            targetId,
            endorsementId: 'endorsement-1',
            ciphertext: 'opaque',
        });
        await setClrEndorsementVisibility(other, {
            targetId,
            endorsementId: 'endorsement-2',
            ciphertext: 'foreign',
        });
        expect(await getVisibleClrEndorsements(share, capability, targetId)).toEqual(['opaque']);
        expect(await getVisibleClrEndorsements(share, 'd'.repeat(64), targetId)).toEqual([]);
        expect(await getVisibleClrEndorsements(share, capability, otherTarget)).toEqual([]);
        expect(await getVisibleClrEndorsements(share, capability, targetId, other)).toEqual([]);
        expect(await getOwnedClrEndorsementVisibility(owner, targetId)).toEqual(['endorsement-1']);
        expect(
            await registerClrEndorsementShare(owner, { ...input, targetIds: [otherTarget] })
        ).toBe(true);
        expect(await getVisibleClrEndorsements(share, capability, targetId)).toEqual([]);
        await registerClrEndorsementShare(owner, input);
        await setClrEndorsementVisibility(owner, {
            targetId,
            endorsementId: 'endorsement-1',
            ciphertext: null,
        });
        expect(await getVisibleClrEndorsements(share, capability, targetId)).toEqual([]);
        expect(await getOwnedClrEndorsementVisibility(owner, targetId)).toEqual([]);
        const managed = {
            kind: 'managed' as const,
            id: randomUUID(),
            contentVersion: 1,
            envelopeIv,
        };
        await registerClrEndorsementShare(owner, {
            share: managed,
            capability,
            targetIds: [targetId],
        });
        await setClrEndorsementVisibility(owner, {
            targetId,
            endorsementId: 'endorsement-1',
            ciphertext: 'opaque',
        });
        expect(
            await getVisibleClrEndorsements(
                { ...managed, contentVersion: 2 },
                capability,
                targetId,
                owner
            )
        ).toEqual([]);
    });

    it('counts only requested, granted and published endorsements for the exact owner and revision', async () => {
        const managed = {
            kind: 'managed' as const,
            id: randomUUID(),
            contentVersion: 1,
            envelopeIv,
        };
        const allowed = `urn:learncard:clr-child:sha256:${'e'.repeat(64)}`;
        const excluded = `urn:learncard:clr-child:sha256:${'f'.repeat(64)}`;
        const requested = [allowed, excluded];
        await registerClrEndorsementShare(owner, {
            share: managed,
            capability,
            targetIds: [allowed],
        });
        await setClrEndorsementVisibility(owner, {
            targetId: allowed,
            endorsementId: 'first',
            ciphertext: 'one',
        });
        await setClrEndorsementVisibility(owner, {
            targetId: allowed,
            endorsementId: 'second',
            ciphertext: 'two',
        });
        await setClrEndorsementVisibility(owner, {
            targetId: excluded,
            endorsementId: 'ungranted',
            ciphertext: 'three',
        });
        await setClrEndorsementVisibility(other, {
            targetId: allowed,
            endorsementId: 'foreign',
            ciphertext: 'other',
        });

        await expect(
            getVisibleClrEndorsementCounts(managed, capability, requested, owner)
        ).resolves.toEqual([{ targetId: allowed, count: 2 }]);
        await expect(
            getVisibleClrEndorsementCounts(managed, capability, [excluded], owner)
        ).resolves.toEqual([]);
        await expect(
            getVisibleClrEndorsementCounts(managed, capability, requested, other)
        ).resolves.toEqual([]);
        await expect(
            getVisibleClrEndorsementCounts(managed, 'd'.repeat(64), requested, owner)
        ).resolves.toEqual([]);
        await expect(
            getVisibleClrEndorsementCounts(
                { ...managed, contentVersion: 2 },
                capability,
                requested,
                owner
            )
        ).resolves.toEqual([]);
        await setClrEndorsementVisibility(owner, {
            targetId: allowed,
            endorsementId: 'first',
            ciphertext: null,
        });
        await expect(
            getVisibleClrEndorsementCounts(managed, capability, requested, owner)
        ).resolves.toEqual([{ targetId: allowed, count: 1 }]);
    });
    it('reclaims only the oldest legacy projection at quota, without touching other shares', async () => {
        const oldest = { kind: 'legacy' as const, id: `presentation:${randomUUID()}` };
        const foreign = { kind: 'legacy' as const, id: `presentation:${randomUUID()}` };
        const managed = {
            kind: 'managed' as const,
            id: randomUUID(),
            contentVersion: 1,
            envelopeIv,
        };
        const newest = { kind: 'legacy' as const, id: `presentation:${randomUUID()}` };
        const input = { capability, targetIds: [targetId] };
        await setClrEndorsementVisibility(quotaOwner, {
            targetId,
            endorsementId: 'quota',
            ciphertext: 'quota-visible',
        });
        await setClrEndorsementVisibility(other, {
            targetId,
            endorsementId: 'foreign-quota',
            ciphertext: 'foreign-visible',
        });
        expect(await registerClrEndorsementShare(quotaOwner, { ...input, share: oldest })).toBe(
            true
        );
        expect(await registerClrEndorsementShare(other, { ...input, share: foreign })).toBe(true);
        expect(await registerClrEndorsementShare(quotaOwner, { ...input, share: managed })).toBe(
            true
        );
        await neogma.queryRunner.run(
            `CREATE (:ShareLink {id:$managedId, ownerProfileId:$owner, contentVersion:1,
                        status:'active', activeEnvelopeIv:$envelopeIv})
             WITH 1 AS ignored
             MATCH (g:ClrEndorsementGrant {owner:$owner, shareId:$oldestId})
             SET g.createdAt = 1
             WITH 1 AS ignored
             UNWIND range(1, 998) AS n
             CREATE (:ClrEndorsementGrant {key:$prefix + toString(n), owner:$owner, kind:'legacy',
                 shareId:$prefix + toString(n), createdAt:2})`,
            {
                owner: quotaOwner,
                envelopeIv,
                managedId: managed.id,
                oldestId: oldest.id,
                prefix: randomUUID(),
            }
        );

        expect(await registerClrEndorsementShare(quotaOwner, { ...input, share: foreign })).toBe(
            false
        );
        expect(await registerClrEndorsementShare(quotaOwner, { ...input, share: oldest })).toBe(
            true
        );
        expect(await getVisibleClrEndorsements(oldest, capability, targetId, quotaOwner)).toEqual([
            'quota-visible',
        ]);
        expect(await registerClrEndorsementShare(quotaOwner, { ...input, share: newest })).toBe(
            true
        );
        expect(await getVisibleClrEndorsements(oldest, capability, targetId, quotaOwner)).toEqual(
            []
        );
        expect(await getVisibleClrEndorsements(newest, capability, targetId, quotaOwner)).toEqual([
            'quota-visible',
        ]);
        expect(await getVisibleClrEndorsements(managed, capability, targetId, quotaOwner)).toEqual([
            'quota-visible',
        ]);
        expect(await getVisibleClrEndorsements(foreign, capability, targetId, other)).toContain(
            'foreign-visible'
        );
        const count = await neogma.queryRunner.run(
            'MATCH (g:ClrEndorsementGrant {owner:$owner}) RETURN count(g) AS count',
            { owner: quotaOwner }
        );
        expect(count.records[0].get('count').toNumber()).toBe(1000);
    });

    it('cleans expired committed grants while retaining active shares and recent preparations', async () => {
        const expired = {
            kind: 'managed' as const,
            id: randomUUID(),
            contentVersion: 1,
            envelopeIv,
        };
        const active = {
            kind: 'managed' as const,
            id: randomUUID(),
            contentVersion: 1,
            envelopeIv,
        };
        const preparation = {
            kind: 'managed' as const,
            id: randomUUID(),
            contentVersion: 1,
            envelopeIv,
        };
        const input = { capability, targetIds: [targetId] };
        await setClrEndorsementVisibility(expiryOwner, {
            targetId,
            endorsementId: 'expiry',
            ciphertext: 'visible',
        });
        for (const share of [expired, active, preparation]) {
            expect(await registerClrEndorsementShare(expiryOwner, { ...input, share })).toBe(true);
        }
        await neogma.queryRunner.run(
            `CREATE (:ShareLink {id:$expired, ownerProfileId:$owner, contentVersion:1,
                        status:'active', activeEnvelopeIv:$envelopeIv, expiresAt:$past}),
                    (:ShareLink {id:$active, ownerProfileId:$owner, contentVersion:1,
                        status:'active', activeEnvelopeIv:$envelopeIv, expiresAt:$future})
             WITH 1 AS ignored
             MATCH (g:ClrEndorsementGrant {owner:$owner, shareId:$active})
             SET g.createdAt = 1`,
            {
                owner: expiryOwner,
                envelopeIv,
                expired: expired.id,
                active: active.id,
                past: '2000-01-01T00:00:00.000Z',
                future: '2999-01-01T00:00:00.000Z',
            }
        );
        const trigger = { kind: 'legacy' as const, id: `presentation:${randomUUID()}` };
        expect(await registerClrEndorsementShare(expiryOwner, { ...input, share: trigger })).toBe(
            true
        );
        expect(await getVisibleClrEndorsements(expired, capability, targetId, expiryOwner)).toEqual(
            []
        );
        expect(await getVisibleClrEndorsements(active, capability, targetId, expiryOwner)).toEqual([
            'visible',
        ]);
        expect(
            await getVisibleClrEndorsements(preparation, capability, targetId, expiryOwner)
        ).toEqual(['visible']);
    });
});
