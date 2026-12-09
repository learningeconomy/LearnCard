import { webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { describe, expect, it, vi } from 'vitest';
import { generateLearnCard } from '@learncard/core';
import { getDidKitPlugin } from '@learncard/didkit-plugin';
import { getDidKeyPlugin } from '@learncard/didkey-plugin';
import { getDidWebPlugin } from '@learncard/did-web-plugin';
import type { JWKWithPrivateKey } from '@learncard/types';

import { hash } from '../helpers';

const wasm = readFile(
    new URL('../../../didkit/src/didkit/pkg/didkit_wasm_bg.wasm', import.meta.url)
);

const MESSAGE = 'category:"Achievement"';

// Every digest below was computed by running origin/main's `hash` helper (which read
// `id.keypair('secp256k1').d`, the raw seed on main) against real DIDKit WASM wallets.
// They are pinned literals: any drift in key material or PBKDF2/HMAC parameters breaks
// existing LearnCloud index lookups and must fail here.
const SEED_VECTORS: ReadonlyArray<{ label: string; seed: string; digest: string }> = [
    {
        label: 'full seed, repeating 0xaa',
        seed: 'a'.repeat(64),
        digest: 'e3294d73449b03afb13cedf911bb0993b3a4669d58e0999dcd7914005c40f114',
    },
    {
        label: 'full seed, repeating 0x7f',
        seed: '7f'.repeat(32),
        digest: 'bbbaf6b34d9c47f01e8d3077fcf7fb96a8639bbabbf33d722192722ef8b81ce4',
    },
    {
        label: 'full seed, 16 leading zero bytes',
        seed: `${'00'.repeat(16)}${'12'.repeat(16)}`,
        digest: '4390e4a6b5c65654e772b8962bba94a5a9f1114bffb8b8eec80677510df8d025',
    },
    {
        label: 'short seed "1"',
        seed: '1',
        digest: '78959e3852afe24bdc7f2b6c05f75d6f27706f5582f940b2d148f9fdae7fd222',
    },
    {
        label: 'short seed "abc123"',
        seed: 'abc123',
        digest: '48527c1de8c9432ec98bcd50fef477db0cfcb967aaf5b60f0bdac92230c59a4f',
    },
    {
        label: 'short seed, 62 hex chars',
        seed: 'f'.repeat(62),
        digest: 'fe1b1445b0777ab888f70785073dc64666abcff4215411608dbbc67ed8dd0ae7',
    },
];

// origin/main digest for a custom ID plane whose secp256k1 key is 0x11 * 32 (independent
// of any seed). Same digest with or without an ed25519 key, since main only read secp256k1.
const IMPORTED_SECP256K1_DIGEST =
    '174aa1a759f5a65dc051fe705010e851d41d6efadc0e6024d15eb91cd2a7ae38';

const cryptoPlugin = {
    name: 'Crypto',
    methods: { crypto: () => webcrypto as unknown as Crypto },
};

const didkitLearnCard = async () => {
    const base = await (await generateLearnCard()).addPlugin(cryptoPlugin as never);

    return base.addPlugin(await getDidKitPlugin(await wasm));
};

const seedLearnCard = async (seed: string) => {
    const didkit = await didkitLearnCard();

    return didkit.addPlugin(await getDidKeyPlugin(didkit, seed, 'key'));
};

const didWebSeedLearnCard = async (seed: string) => {
    const didkey = await seedLearnCard(seed);

    return didkey.addPlugin(await getDidWebPlugin(didkey, 'did:web:example.com:users:golden'));
};

const customIdPlanePlugin = (
    pairs: Partial<Record<string, JWKWithPrivateKey>>,
    methods: Record<string, () => unknown> = {}
) => {
    const keypair = vi.fn((_learnCard: unknown, algorithm = 'ed25519') => {
        const pair = pairs[algorithm];
        if (!pair) throw new Error('Unsupported algorithm');

        return pair;
    });

    return {
        keypair,
        plugin: {
            name: 'Custom ID',
            id: { did: () => 'did:example:custom', keypair },
            methods,
        } as never,
    };
};

const customIdPlaneLearnCard = async (
    pairs: Partial<Record<string, JWKWithPrivateKey>>,
    methods: Record<string, () => unknown> = {}
) => {
    const didkit = await didkitLearnCard();
    const { keypair, plugin } = customIdPlanePlugin(pairs, methods);

    return { learnCard: await didkit.addPlugin(plugin), keypair };
};

const importedKeys = async () => {
    const { methods } = await getDidKitPlugin(await wasm);

    return {
        secp256k1: methods.generateSecp256k1KeyFromBytes(
            {} as never,
            new Uint8Array(32).fill(0x11)
        ),
        ed25519: methods.generateEd25519KeyFromBytes({} as never, new Uint8Array(32).fill(0x22)),
    };
};

describe('LearnCloud hash helper', () => {
    it.each(SEED_VECTORS)(
        'matches origin/main for a did:key seed wallet ($label)',
        async ({ seed, digest }) => {
            expect(await hash((await seedLearnCard(seed)) as never, MESSAGE)).toBe(digest);
        }
    );

    it.each(SEED_VECTORS)(
        'matches origin/main for a did:web seed wallet ($label)',
        async ({ seed, digest }) => {
            const learnCard = await didWebSeedLearnCard(seed);

            expect(learnCard.id.did()).toBe('did:web:example.com:users:golden');
            expect(await hash(learnCard as never, MESSAGE)).toBe(digest);
        }
    );

    it('keeps the active secp256k1.d when getKey belongs to no key in use (unrelated 0xaa getKey)', async () => {
        const { learnCard } = await customIdPlaneLearnCard(await importedKeys(), {
            getKey: () => 'aa'.repeat(32),
        });

        expect((learnCard.invoke as { getKey: () => string }).getKey()).toBe('aa'.repeat(32));
        expect(await hash(learnCard as never, MESSAGE)).toBe(IMPORTED_SECP256K1_DIGEST);
    });

    it('keeps the active secp256k1.d when a provider ahead of DIDKey owns secp256k1', async () => {
        const { secp256k1 } = await importedKeys();
        const didkit = await didkitLearnCard();
        const custom = await didkit.addPlugin(customIdPlanePlugin({ secp256k1 }).plugin);
        const learnCard = await custom.addPlugin(
            await getDidKeyPlugin(custom as never, 'a'.repeat(64), 'key')
        );

        expect(learnCard.id.keypair('secp256k1')).toBe(secp256k1);
        expect(await hash(learnCard as never, MESSAGE)).toBe(IMPORTED_SECP256K1_DIGEST);
    });

    it('uses the owning DIDKey seed when a later plugin overrides invoke.getKey', async () => {
        const didkey = await seedLearnCard('a'.repeat(64));
        const learnCard = await didkey.addPlugin({
            name: 'Shadowing getKey',
            methods: { getKey: () => 'bb'.repeat(32) },
        } as never);

        expect((learnCard.invoke as { getKey: () => string }).getKey()).toBe('bb'.repeat(32));
        expect(await hash(learnCard as never, MESSAGE)).toBe(
            'e3294d73449b03afb13cedf911bb0993b3a4669d58e0999dcd7914005c40f114'
        );
    });

    it("keeps main's secp256k1.d input when the owning provider's getKey throws", async () => {
        const { learnCard } = await customIdPlaneLearnCard(await importedKeys(), {
            getKey: () => {
                throw new Error('seed export disabled');
            },
        });

        expect(() => (learnCard.invoke as { getKey: () => string }).getKey()).toThrow(
            'seed export disabled'
        );
        expect(await hash(learnCard as never, MESSAGE)).toBe(IMPORTED_SECP256K1_DIGEST);
    });

    it('does not swallow keypair errors when the provider cannot give secp256k1', async () => {
        const { learnCard } = await customIdPlaneLearnCard({}, { getKey: () => 'aa'.repeat(32) });

        await expect(hash(learnCard as never, MESSAGE)).rejects.toThrow();
    });

    it('falls back to secp256k1.d for an ID plane without getKey', async () => {
        const { learnCard, keypair } = await customIdPlaneLearnCard(await importedKeys());

        expect(learnCard.invoke).not.toHaveProperty('getKey');
        expect(await hash(learnCard as never, MESSAGE)).toBe(IMPORTED_SECP256K1_DIGEST);
        expect(keypair).toHaveBeenCalledWith(expect.anything(), 'secp256k1');
        expect(keypair.mock.calls.every(([, algorithm]) => algorithm === 'secp256k1')).toBe(true);
    });

    it('works for an ID plane with no ed25519 key', async () => {
        const { secp256k1 } = await importedKeys();
        const { learnCard } = await customIdPlaneLearnCard({ secp256k1 });

        expect(() => learnCard.id.keypair('ed25519')).toThrow();
        expect(await hash(learnCard as never, MESSAGE)).toBe(IMPORTED_SECP256K1_DIGEST);
    });

    it('uses custom invoke.hash when present without reading any key', async () => {
        const keypair = vi.fn();
        const getKey = vi.fn();
        const learnCard = {
            id: { keypair },
            invoke: {
                hash: vi.fn(async () => 'custom-digest'),
                getKey,
                crypto: () => webcrypto as unknown as Crypto,
            },
        } as never;

        expect(await hash(learnCard, 'hello')).toBe('custom-digest');
        expect(keypair).not.toHaveBeenCalled();
        expect(getKey).not.toHaveBeenCalled();
    });
});
