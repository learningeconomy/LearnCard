import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { neogma } from '@instance';

import { credentialSources, searchHeldReadable } from '../src/hcp/v1/ports';
import { HeldSearchIncomplete } from '../src/hcp/v1/credentials/service';

const PROFILE = 'held-search-holder';
const HOLDER = {
    profileId: PROFILE,
    didWeb: 'did:web:localhost:users:held',
    domain: 'localhost%3A3000',
};
const COUNT = 2001;

/** `count` readable credentials received by the holder, ids held-search-00001.. */
const seed = async (count: number) =>
    neogma.queryRunner.run(
        `MERGE (p:Profile { profileId: $profileId })
         WITH p
         UNWIND range(1, $count) AS i
         WITH p, 'held-search-' + right('0000' + toString(i), 5) AS id
         CREATE (c:Credential { id: id, credential: '{"id":"urn:uuid:' + id + '","type":["VerifiableCredential"]}' })
         CREATE (c)-[:CREDENTIAL_RECEIVED]->(p)`,
        { profileId: PROFILE, count }
    );

const clear = async () =>
    neogma.queryRunner.run(
        `MATCH (c:Credential) WHERE c.id STARTS WITH 'held-search-' DETACH DELETE c
         WITH 1 AS done
         MATCH (p:Profile { profileId: $profileId }) DETACH DELETE p`,
        { profileId: PROFILE }
    );

describe('held-credential search for credentials without an id (gerardopar P2)', () => {
    beforeAll(async () => {
        await clear();
        await seed(COUNT);
    });
    afterAll(clear);

    it('pages past the first 2,000 candidates instead of stopping there', async () => {
        const held = await credentialSources.heldReadable(HOLDER);
        expect(held).toHaveLength(COUNT);
        expect(held.map(h => h.credential?.id)).toContain('urn:uuid:held-search-02001');
    });

    it('reports an incomplete search rather than a complete one when the page budget runs out', async () => {
        await expect(
            searchHeldReadable(HOLDER, undefined, { pageSize: 500, maxPages: 4 })
        ).rejects.toBeInstanceOf(HeldSearchIncomplete);
        await expect(
            searchHeldReadable(HOLDER, undefined, { pageSize: 500, maxPages: 5 })
        ).resolves.toHaveLength(COUNT);
    });
});
