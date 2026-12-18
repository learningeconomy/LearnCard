import { randomBytes } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import cache from '@cache';
import { getDidDocForProfile, getDidDocCacheKey } from '@cache/did-docs';
import * as profileUpdates from '@accesslayer/profile/update';
import * as profileReads from '@accesslayer/profile/read';
import { environment } from '@environment';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { getDidWeb } from '@helpers/did.helpers';
import { app as didApp } from '../src/dids';
import { getUser } from './helpers/getClient';

describe('profile rename DID-document cache', () => {
    let user: Awaited<ReturnType<typeof getUser>>;
    let oldId: string;
    let rawNewId: string;
    let newId: string;

    const request = (pathId: string) =>
        didApp.inject({ method: 'GET', url: `/users/${pathId}/did.json` });

    const seedLegacyAlias = async (profileId: string): Promise<void> => {
        // Simulate keys populated by the old HTTP endpoint, bypassing canonical lookup.
        await cache.set(
            getDidDocCacheKey(profileId),
            JSON.stringify({ id: 'did:example:stale-alias' })
        );
    };

    beforeAll(async () => {
        await didApp.ready();
    });

    beforeEach(async () => {
        const suffix = randomBytes(5).toString('hex');
        oldId = `rename-old-${suffix}`;
        rawNewId = `Rename:New-${suffix}`;
        newId = `rename%3Anew-${suffix}`;
        user = await getUser(randomBytes(32).toString('hex'));
        await user.clients.fullAuth.profile.createProfile({
            profileId: oldId,
            notificationsWebhook: 'https://synthetic.example/profile-webhook',
        });
        expect((await request(oldId)).statusCode).toBe(200);
        await cache.set(getDidDocCacheKey(newId), JSON.stringify({ id: 'did:example:stale-new' }));
        for (const alias of [oldId.toUpperCase(), oldId.replace('rename', 'Rename'), rawNewId])
            await seedLegacyAlias(alias);
        expect(await getDidDocForProfile(oldId)).toBeTruthy();
    });

    afterEach(() => vi.restoreAllMocks());

    const expectWarmCaches = async (): Promise<void> => {
        expect(await getDidDocForProfile(oldId)).toBeTruthy();
        expect(await getDidDocForProfile(newId)).toBeTruthy();
    };

    it('does not serve a deleted profile from a warmed canonical or legacy alias cache', async () => {
        await cache.set(
            getDidDocCacheKey(oldId.toUpperCase()),
            JSON.stringify({
                id: getDidWeb('localhost%3A3000', oldId),
            })
        );
        await user.clients.fullAuth.profile.deleteProfile();
        for (const spelling of [oldId, oldId.toUpperCase(), `%72${oldId.slice(1)}`]) {
            expect((await request(spelling)).statusCode).toBe(404);
        }
    });

    it('uses database resolution on a cache miss or unavailable cache', async () => {
        vi.spyOn(cache, 'get').mockResolvedValue(undefined);
        const lookup = vi.spyOn(profileReads, 'getProfileByProfileId');
        const response = await request(oldId);
        expect(response.statusCode).toBe(200);
        expect(response.json().id).toBe(getDidWeb('localhost%3A3000', oldId));
        expect(lookup).toHaveBeenCalledWith(oldId);
    });

    it('does not return a cached document for a different request hostname', async () => {
        const domain = environment.DOMAIN_NAME;
        environment.DOMAIN_NAME = undefined;
        try {
            const response = await didApp.inject({
                method: 'GET',
                url: `/users/${oldId}/did.json`,
                headers: { host: 'other.example.test' },
            });
            expect(response.statusCode).toBe(200);
            expect(response.json().id).toBe(getDidWeb('other.example.test', oldId));
        } finally {
            environment.DOMAIN_NAME = domain;
        }
    });

    it.each(['rename', 'delete'] as const)(
        'does not serve a stale document after %s persists but cache eviction is unavailable',
        async mutation => {
            // Cache.delete returns undefined on an unavailable cache rather than rejecting.
            vi.spyOn(cache, 'delete').mockResolvedValue(undefined);
            if (mutation === 'rename') {
                await user.clients.fullAuth.profile.updateProfile({ profileId: rawNewId });
            } else {
                await user.clients.fullAuth.profile.deleteProfile();
            }
            expect(await getProfileByProfileId(oldId)).toBeFalsy();
            expect(await getDidDocForProfile(oldId)).toBeTruthy();
            expect((await request(oldId)).statusCode).toBe(404);
        }
    );

    it('evicts the warmed old and normalized new IDs only after the renamed profile is saved', async () => {
        const deleteCache = vi.spyOn(cache, 'delete');
        await expect(
            user.clients.fullAuth.profile.updateProfile({ profileId: rawNewId })
        ).resolves.toBe(true);
        expect(await getProfileByProfileId(oldId)).toBeFalsy();
        expect(await getProfileByProfileId(rawNewId)).toMatchObject({ profileId: newId });
        expect(await getDidDocForProfile(oldId)).toBeFalsy();
        expect(await getDidDocForProfile(newId)).toBeFalsy();
        expect(deleteCache).toHaveBeenCalledWith([getDidDocCacheKey(oldId)]);
        expect(deleteCache).toHaveBeenCalledWith([getDidDocCacheKey(newId)]);
        for (const alias of [oldId, oldId.toUpperCase(), oldId.replace('rename', 'Rename')]) {
            expect((await request(alias)).statusCode).toBe(404);
        }
        for (const alias of [rawNewId, newId, encodeURIComponent(newId)]) {
            const response = await request(alias);
            expect(response.statusCode).toBe(200);
            expect(response.json()).toMatchObject({
                id: getDidWeb('localhost%3A3000', newId),
                verificationMethod: expect.arrayContaining([
                    expect.objectContaining({
                        id: `${getDidWeb('localhost%3A3000', newId)}#owner`,
                        publicKeyMultibase: user.learnCard.id.did().split(':')[2],
                    }),
                ]),
            });
        }
    });

    it('resolves supported old spellings to the same document despite legacy alias entries', async () => {
        const canonical = (await request(oldId)).json();
        for (const alias of [
            oldId.toUpperCase(),
            oldId.replace('rename', 'Rename'),
            `%72${oldId.slice(1)}`,
        ]) {
            const response = await request(alias);
            expect(response.statusCode).toBe(200);
            expect(response.json()).toEqual(canonical);
        }
    });

    it('ignores poisoned noncanonical new-ID keys after a successful rename', async () => {
        await user.clients.fullAuth.profile.updateProfile({ profileId: rawNewId });
        const canonical = (await request(newId)).json();
        for (const alias of [rawNewId, rawNewId.toUpperCase(), newId.toUpperCase()]) {
            await seedLegacyAlias(alias);
            const response = await request(encodeURIComponent(alias));
            expect(response.statusCode).toBe(200);
            expect(response.json()).toEqual(canonical);
        }
    });

    it.each(['literal%3Aname', 'literal%2Fname', 'literal%zzname'])(
        'preserves an existing literal percent-containing profile: %s',
        async prefix => {
            const other = await getUser(randomBytes(32).toString('hex'));
            const rawId = `${prefix}-${randomBytes(4).toString('hex')}`;
            await other.clients.fullAuth.profile.createProfile({ profileId: rawId });
            const profile = await other.clients.fullAuth.profile.getProfile();
            const response = await request(encodeURIComponent(profile!.profileId));
            expect(response.statusCode).toBe(200);
            expect(response.json().id).toBe(getDidWeb('localhost%3A3000', profile!.profileId));
        }
    );

    it("rejects a legacy alias document that occupies another profile's canonical key", async () => {
        const prefix = `encoded-${randomBytes(4).toString('hex')}`;
        const colonUser = await getUser(randomBytes(32).toString('hex'));
        const literalUser = await getUser(randomBytes(32).toString('hex'));
        await colonUser.clients.fullAuth.profile.createProfile({ profileId: `${prefix}:name` });
        await literalUser.clients.fullAuth.profile.createProfile({ profileId: `${prefix}%3Aname` });
        const colonProfile = (await colonUser.clients.fullAuth.profile.getProfile())!;
        const literalProfile = (await literalUser.clients.fullAuth.profile.getProfile())!;
        const literalDocument = (
            await request(encodeURIComponent(literalProfile.profileId))
        ).json();
        // The old endpoint could resolve this encoded spelling to the literal profile,
        // then cache its document under the colon profile's persisted ID.
        await cache.set(getDidDocCacheKey(colonProfile.profileId), JSON.stringify(literalDocument));
        const response = await request(`${prefix}:name`);
        expect(response.statusCode).toBe(200);
        expect(response.json().id).toBe(getDidWeb('localhost%3A3000', colonProfile.profileId));
        // Keep the existing lookup precedence when the literal percent ID exists.
        expect((await request(encodeURIComponent(colonProfile.profileId))).json()).toEqual(
            literalDocument
        );
    });

    it('keeps warmed entries when a profile ID collision rejects the rename', async () => {
        const other = await getUser(randomBytes(32).toString('hex'));
        const takenId = `rename-taken-${randomBytes(5).toString('hex')}`;
        await other.clients.fullAuth.profile.createProfile({ profileId: takenId });
        await expect(
            user.clients.fullAuth.profile.updateProfile({ profileId: takenId })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        await expectWarmCaches();
        expect((await request(oldId.toUpperCase())).json().id).toBe(
            getDidWeb('localhost%3A3000', oldId)
        );
    });

    it('keeps warmed entries when another update field fails validation', async () => {
        const other = await getUser(randomBytes(32).toString('hex'));
        await other.clients.fullAuth.profile.createProfile({
            profileId: `other-${randomBytes(5).toString('hex')}`,
            email: 'rename-cache-conflict@example.test',
        });
        await expect(
            user.clients.fullAuth.profile.updateProfile({
                profileId: rawNewId,
                email: 'rename-cache-conflict@example.test',
            })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        await expectWarmCaches();
    });

    it('does not invalidate caches before a failed database write', async () => {
        vi.spyOn(profileUpdates, 'updateProfile').mockRejectedValueOnce(
            new Error('synthetic failure')
        );
        await expect(
            user.clients.fullAuth.profile.updateProfile({ profileId: rawNewId })
        ).rejects.toThrow('synthetic failure');
        await expectWarmCaches();
        expect(await getProfileByProfileId(oldId)).toMatchObject({ profileId: oldId });
        expect((await request(oldId.toUpperCase())).json().id).toBe(
            getDidWeb('localhost%3A3000', oldId)
        );
    });

    it('preserves the private webhook and DID caches on an ordinary profile update', async () => {
        const document = (await request(oldId)).json();
        await user.clients.fullAuth.profile.updateProfile({ displayName: 'Updated profile' });
        const self = await user.clients.fullAuth.profile.getProfile();
        expect(self).toMatchObject({
            profileId: oldId,
            displayName: 'Updated profile',
            notificationsWebhook: 'https://synthetic.example/profile-webhook',
        });
        await expectWarmCaches();
        expect((await request(oldId.toUpperCase())).json()).toEqual(document);
    });
});
