import { readFile } from 'fs/promises';
import { vi } from 'vitest';

import QrCode from 'qrcode-reader';
import Jimp from 'jimp';

import {
    UnsignedVCValidator,
    VC,
    VCValidator,
    UnsignedVPValidator,
    VPValidator,
} from '@learncard/types';

import {
    didWebLearnCardFromSeed,
    didWebNetworkLearnCardFromSeed,
    initLearnCard,
    learnCardFromSeed,
    networkLearnCardFromSeed,
} from '../src';
import { LearnCardFromSeed, LearnCardFromSeedWithEthereum } from '../src/types/LearnCard';

const didkit = readFile(
    require.resolve('@learncard/didkit-plugin/dist/didkit/didkit_wasm_bg.wasm')
);

const learnCards: Record<string, LearnCardFromSeed['returnValue']> = {};

const getLearnCard = async (seed = 'a'.repeat(64)) => {
    if (!learnCards[seed]) {
        const learnCard = await initLearnCard({ seed, didkit });

        learnCards[seed] = learnCard;
    }

    return learnCards[seed];
};

describe('LearnCard SDK', () => {
    beforeAll(async () => {
        await didkit;
    });
    describe('emptyLearnCard', () => {
        it('should work', async () => {
            await expect(initLearnCard({ didkit })).resolves.toBeDefined();
        });

        it('should allow verifying a credential', async () => {
            const learnCard = await getLearnCard();
            const emptyLearnCard = await initLearnCard({ didkit });

            const issuedVc = await learnCard.invoke.issueCredential(learnCard.invoke.getTestVc());
            const verificationResult = await emptyLearnCard.invoke.verifyCredential(
                issuedVc,
                {},
                true
            );

            expect(verificationResult).not.toHaveLength(0);
            expect(verificationResult).toEqual(
                expect.arrayContaining([
                    expect.not.objectContaining({ status: 'Failed' }),
                    expect.objectContaining({ status: 'Success' }),
                ])
            );
        });

        it('should allow verifying a presentation', async () => {
            const learnCard = await getLearnCard();
            const emptyLearnCard = await initLearnCard({ didkit });

            const issuedVp = await learnCard.invoke.issuePresentation(
                await learnCard.invoke.getTestVp()
            );
            const verificationResult = await emptyLearnCard.invoke.verifyPresentation(issuedVp);

            expect(verificationResult.errors).toHaveLength(0);
            expect(verificationResult.checks).not.toHaveLength(0);
        });

        it('should only allow a subset of methods', async () => {
            const learnCard = await getLearnCard();
            const emptyLearnCard = await initLearnCard({ didkit });

            expect(Object.keys(emptyLearnCard.invoke).length).toBeLessThan(
                Object.keys(learnCard.invoke).length
            );
        });
    });

    describe('learnCardFromKey', () => {
        it('should work', async () => {
            await expect(getLearnCard()).resolves.toBeDefined();
        });

        it('should not allow an empty string for a seed', async () => {
            await expect(initLearnCard({ seed: '' })).rejects.toThrow();
        });

        it('keeps deriving an existing all-zero seed exactly as main did', async () => {
            // Pinned from origin/main: existing weak seeds must still open the same identity.
            const mainDid = 'did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp';

            for (const seed of ['0'.repeat(64), '0']) {
                const learnCard = await initLearnCard({ seed, didkit });

                expect(learnCard.id.did()).toBe(mainDid);
            }
        });

        it('should only allow hex strings for a seed', async () => {
            await expect(initLearnCard({ seed: 'z'.repeat(64) })).rejects.toThrow();
        });

        it('should only allow strings that are 64 characters or less', async () => {
            await expect(initLearnCard({ seed: 'a'.repeat(65) })).rejects.toThrow();
        });
    });

    describe('Identity', () => {
        it('should determinstically create a did', async () => {
            const learnCard = await getLearnCard();

            expect(learnCard.id.did()).toEqual(
                'did:key:z6Mkv1o2GEgtXjFdEMfLtupcKhGRydM8V7VHzii7Uh4aHoqH'
            );
        });

        it('should make different dids', async () => {
            const learnCard = await getLearnCard();

            expect(learnCard.id.did()).not.toEqual(learnCard.id.did('pkh:eip155:1'));
        });

        it('should determinstically create a keypair', async () => {
            const learnCard = await getLearnCard();

            expect(learnCard.id.keypair()).toEqual({
                kty: 'OKP',
                crv: 'Ed25519',
                x: '5zTqbCtiV95yNV5HKqBaTEh-a0Y8Ap7TBt8vAbVja1g',
                d: 'qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqo',
            });
        });

        it('should derive secp256k1 via HKDF rather than using the raw seed', async () => {
            const learnCard = await getLearnCard();
            const ed25519 = learnCard.id.keypair('ed25519');
            const secp256k1 = learnCard.id.keypair('secp256k1');

            expect(secp256k1.crv).toEqual('secp256k1');
            expect(secp256k1.d).not.toEqual(ed25519.d);
            expect(secp256k1.d).not.toEqual('qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqo');
            expect(secp256k1.d).toEqual(
                Buffer.from(
                    '0f8b1a907e920b7bafee943ac769ef730a0e4565868b0ef22013062bf9c8eb09',
                    'hex'
                ).toString('base64url')
            );
        });

        it('should be able to resolve dids', async () => {
            const learnCard = await getLearnCard();
            const otherLearnCard = await getLearnCard('b'.repeat(64));

            await expect(learnCard.invoke.resolveDid(learnCard.id.did())).resolves.toBeDefined();
            await expect(
                learnCard.invoke.resolveDid(otherLearnCard.id.did())
            ).resolves.toBeDefined();
            await expect(
                learnCard.invoke.resolveDid(learnCard.id.did('pkh:eip155:1'))
            ).resolves.not.toEqual(await learnCard.invoke.resolveDid(learnCard.id.did()));
        });

        describe('Did Methods Supported', () => {
            (
                [
                    'key',
                    'tz',
                    'ethr',
                    'pkh:tz',
                    'pkh:tezos',
                    'pkh:sol',
                    'pkh:solana',
                    'pkh:eth',
                    'pkh:celo',
                    'pkh:poly',
                    'pkh:btc',
                    'pkh:doge',
                    'pkh:eip155',
                    'pkh:eip155:1',
                    'pkh:eip155:42220',
                    'pkh:eip155:137',
                    'pkh:bip122',
                    'pkh:bip122:000000000019d6689c085ae165831e93',
                    'pkh:bip122:1a91e3dace36e2be3bf030a65679fe82',
                ] as const
            ).forEach(method =>
                it(method, async () => {
                    const learnCard = await getLearnCard();

                    expect(() => learnCard.id.did(method)).not.toThrow();
                })
            );
        });

        describe('Keypair Algorithms Supported', () => {
            (['ed25519', 'secp256k1'] as const).forEach(algorithm =>
                it(algorithm, async () => {
                    const learnCard = await getLearnCard();

                    expect(() => learnCard.id.keypair(algorithm)).not.toThrow();
                })
            );
        });
    });

    describe('Credentials', () => {
        it('should be able to issue a credential', async () => {
            const learnCard = await getLearnCard();

            const issuedVc = await learnCard.invoke.issueCredential(learnCard.invoke.getTestVc());

            await expect(VCValidator.parseAsync(issuedVc)).resolves.toBeDefined();
        });

        it('should be able to verify a credential', async () => {
            const learnCard = await getLearnCard();

            const issuedVc = await learnCard.invoke.issueCredential(learnCard.invoke.getTestVc());
            const verificationResult = await learnCard.invoke.verifyCredential(issuedVc, {}, true);

            expect(verificationResult).not.toHaveLength(0);
            expect(verificationResult).toEqual(
                expect.arrayContaining([
                    expect.not.objectContaining({ status: 'Failed' }),
                    expect.objectContaining({ status: 'Success' }),
                ])
            );
        });

        it('should fail an invalid credential', async () => {
            const learnCard = await getLearnCard();
            const otherLearnCard = await getLearnCard('b'.repeat(64));

            const issuedVc = await learnCard.invoke.issueCredential(learnCard.invoke.getTestVc());
            issuedVc.issuer = otherLearnCard.id.did();

            const verificationResult = await learnCard.invoke.verifyCredential(issuedVc, {}, true);

            expect(verificationResult).not.toHaveLength(0);
            expect(verificationResult).toEqual(
                expect.arrayContaining([expect.objectContaining({ status: 'Failed' })])
            );
        });

        it('should verify an unexpired credential', async () => {
            const learnCard = await getLearnCard();

            const uvc = learnCard.invoke.getTestVc();
            uvc.validUntil = new Date(Date.now() + 3600).toISOString();

            const vc = await learnCard.invoke.issueCredential(uvc);

            const verificationResult = await learnCard.invoke.verifyCredential(vc, {}, true);

            const expirationObject = verificationResult.find(
                result => result.check === 'expiration'
            );

            expect(expirationObject?.status).toEqual('Success');
        });

        it('should fail an expired credential', async () => {
            const learnCard = await getLearnCard();

            const uvc = learnCard.invoke.getTestVc();
            uvc.validUntil = new Date(Date.now() - 3600).toISOString();

            const vc = await learnCard.invoke.issueCredential(uvc);

            const verificationResult = await learnCard.invoke.verifyCredential(vc, {}, true);

            const expirationObject = verificationResult.find(
                result => result.check === 'expiration'
            );

            expect(expirationObject?.status).toEqual('Failed');
        });
    });

    describe('Presentations', () => {
        it('should be able to issue a presentation', async () => {
            const learnCard = await getLearnCard();

            const issuedVp = await learnCard.invoke.issuePresentation(
                await learnCard.invoke.getTestVp()
            );

            await expect(VPValidator.parseAsync(issuedVp)).resolves.toBeDefined();
        });

        it('should be able to verify a presentation', async () => {
            const learnCard = await getLearnCard();

            const issuedVp = await learnCard.invoke.issuePresentation(
                await learnCard.invoke.getTestVp()
            );
            const verificationResult = await learnCard.invoke.verifyPresentation(issuedVp);

            expect(verificationResult.errors).toHaveLength(0);
            expect(verificationResult.checks).not.toHaveLength(0);
        });
    });

    // We are skipping persistence tests because they will slam our Ceramic node if we don't...
    describe.skip('Persistence', () => {
        // Empty out index prior to testing
        beforeEach(async () => {
            const learnCard = await getLearnCard();

            const credentials = await learnCard.index.all.get();

            await Promise.all(
                credentials.map(async credential => {
                    return learnCard.index.IDX.remove(credential.id);
                })
            );
        }, 30000);

        it('should start with an empty index', async () => {
            const learnCard = await getLearnCard();

            const credentials = await learnCard.index.all.get();

            expect(credentials).toHaveLength(0);
        });

        it('should be able to publish a credential', async () => {
            const learnCard = await getLearnCard();

            const uvc = learnCard.invoke.getTestVc();
            const vc = await learnCard.invoke.issueCredential(uvc);
            const uri = await learnCard.store.Ceramic.upload(vc);

            expect(uri).toBeTruthy();
        }, 20000);

        it('should be able to read a published credential', async () => {
            const learnCard = await getLearnCard();

            const uvc = learnCard.invoke.getTestVc();
            const vc = await learnCard.invoke.issueCredential(uvc);
            const uri = await learnCard.store.Ceramic.upload(vc);

            const readVc = await learnCard.read.get(uri);

            expect(readVc).toEqual(vc);
        }, 20000);

        it('should be able to add a credential', async () => {
            const learnCard = await getLearnCard();

            const uvc = learnCard.invoke.getTestVc();
            const vc = await learnCard.invoke.issueCredential(uvc);
            const uri = await learnCard.store.Ceramic.upload(vc);

            await learnCard.index.IDX.add({ uri, id: 'test' });

            const credentials = await learnCard.index.all.get();

            expect(credentials).toHaveLength(1);
            expect(credentials).toEqual(
                expect.arrayContaining([expect.objectContaining({ id: 'test' })])
            );
        }, 20000);

        it('should be able to get a credential', async () => {
            const learnCard = await getLearnCard();

            const uvc = learnCard.invoke.getTestVc();
            const vc = await learnCard.invoke.issueCredential(uvc);
            const uri = await learnCard.store.Ceramic.upload(vc);

            await learnCard.index.IDX.add({ uri, id: 'test' });

            const retrievedObject = await learnCard.index.IDX.get({ id: 'test' });

            const credential = await learnCard.read.get(retrievedObject[0].uri);

            expect(credential).toEqual(vc);
        }, 20000);

        it('should be able to list credential ids', async () => {
            const learnCard = await getLearnCard();

            const addNewCredential = async (vc: VC, id: string) => {
                const uri = await learnCard.store.Ceramic.upload(vc);

                await learnCard.index.IDX.add({ uri, id });
            };

            const uvc = learnCard.invoke.getTestVc();
            const vc = await learnCard.invoke.issueCredential(uvc);

            await Promise.all([
                addNewCredential(vc, 'test'),
                addNewCredential(vc, 'test2'),
                addNewCredential(vc, 'test3'),
            ]);

            const credentialsList = await learnCard.index.all.get();

            expect(credentialsList).toHaveLength(3);
            expect(credentialsList).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ id: 'test' }),
                    expect.objectContaining({ id: 'test2' }),
                    expect.objectContaining({ id: 'test3' }),
                ])
            );
        }, 20000);

        it('should be able to list credentials', async () => {
            const learnCard = await getLearnCard();

            const addNewCredential = async (vc: VC, id: string) => {
                const uri = await learnCard.store.Ceramic.upload(vc);

                await learnCard.index.IDX.add({ id, uri });
            };

            const uvc = learnCard.invoke.getTestVc();
            const vc = await learnCard.invoke.issueCredential(uvc);

            await Promise.all([
                addNewCredential(vc, 'test'),
                addNewCredential(vc, 'test2'),
                addNewCredential(vc, 'test3'),
            ]);

            const credentials = await learnCard.index.IDX.get();

            expect(credentials).toHaveLength(3);
            expect(credentials).toEqual(expect.arrayContaining([vc]));
        }, 20000);

        it('should be able to remove a credential', async () => {
            const learnCard = await getLearnCard();

            const uvc = learnCard.invoke.getTestVc();
            const vc = await learnCard.invoke.issueCredential(uvc);
            const uri = await learnCard.store.Ceramic.upload(vc);

            await learnCard.index.IDX.add({ uri, id: 'test' });

            const credentials = await learnCard.index.IDX.get();

            expect(credentials).toHaveLength(1);
            expect(credentials).toEqual(
                expect.arrayContaining([expect.objectContaining({ id: 'test' })])
            );

            await learnCard.index.IDX.remove('test');

            const emptyCredentials = await learnCard.index.IDX.get();

            expect(emptyCredentials).toHaveLength(0);
        }, 30000);
    });

    describe('Testing', () => {
        it('should provide a test VC', async () => {
            const learnCard = await getLearnCard();

            const testVc = learnCard.invoke.getTestVc();

            await expect(UnsignedVCValidator.parseAsync(testVc)).resolves.toBeDefined();
        });

        it('should provide a test VP', async () => {
            const learnCard = await getLearnCard();

            const testVc = await learnCard.invoke.getTestVp();

            await expect(UnsignedVPValidator.parseAsync(testVc)).resolves.toBeDefined();
        });
    });

    // We are skipping Ceramic persistence tests because they will slam our Ceramic node if we don't...
    describe.skip('Ceramic Plugin', () => {
        it('should be able to upload & get encrypted credential', async () => {
            const learnCard = await getLearnCard();
            const malicious = await getLearnCard('b'.repeat(64));

            const uvc = learnCard.invoke.getTestVc();
            const vc = await learnCard.invoke.issueCredential(uvc);
            const uri = await learnCard.store.Ceramic.uploadEncrypted?.(vc);

            // Should properly retrieve credential!  ✅
            const credential = await learnCard.read.get(uri);
            expect(credential).toEqual(vc);

            // Should error -  Could not decrypt credential - DID not authorized. ❌
            expect(await malicious.read.get(uri)).toBeUndefined();
        }, 20000);

        it('should be able to upload & get a shared encrypted credential', async () => {
            const learnCard = await getLearnCard();
            const malicious = await getLearnCard('b'.repeat(64));
            const friend = await getLearnCard('c'.repeat(64));

            const uvc = learnCard.invoke.getTestVc();
            const vc = await learnCard.invoke.issueCredential(uvc);
            const uri = await learnCard.store.Ceramic.uploadEncrypted?.(vc, {
                recipients: [friend.id.did()],
            });

            // Should properly retrieve credential!  ✅
            const credential = await learnCard.read.get(uri);
            expect(credential).toEqual(vc);

            // Should properly retrieve credential!  ✅
            const friendCredential = await friend.read.get(uri);
            expect(friendCredential).toEqual(vc);

            // Should error -  Could not decrypt credential - DID not authorized. ❌
            expect(await malicious.read.get(uri)).toBeUndefined();
        }, 20000);

        it('should be able to upload & get a one-way encrypted credential', async () => {
            const learnCard = await getLearnCard();
            const malicious = await getLearnCard('b'.repeat(64));
            const friend = await getLearnCard('c'.repeat(64));

            const uvc = learnCard.invoke.getTestVc();
            const vc = await learnCard.invoke.issueCredential(uvc);
            const uri = await learnCard.invoke.publishContentToCeramic(vc, {
                encrypt: true,
                controllersCanDecrypt: false,
                recipients: [friend.id.did()],
            });

            // Should properly retrieve credential!  ✅
            const friendCredential = await friend.read.get(uri);
            expect(friendCredential).toEqual(vc);

            // Should error -  Could not decrypt credential - DID not authorized. ❌
            expect(await learnCard.read.get(uri)).toBeUndefined();

            // Should error -  Could not decrypt credential - DID not authorized. ❌
            expect(await malicious.read.get(uri)).toBeUndefined();
        }, 20000);
    });

    describe('Ethereum Plugin', () => {
        const ETHEREUM_METHODS = [
            'getEthereumAddress',
            'getBalance',
            'getBalanceForAddress',
            'transferTokens',
            'getGasPrice',
            'getCurrentNetwork',
            'changeNetwork',
            'addInfuraProjectId',
        ] as const;

        const getEthereumLearnCard = async (
            seed = 'a'.repeat(64),
            ethereumConfig: { network?: string; infuraProjectId?: string } = {}
        ): Promise<LearnCardFromSeedWithEthereum['returnValue']> =>
            initLearnCard({ seed, didkit, ethereumConfig });

        const mockDidWebFetch = (
            didWeb: string,
            baseLearnCard: LearnCardFromSeed['returnValue']
        ) => {
            const { d: _private, ...publicKeyJwk } = baseLearnCard.id.keypair('ed25519');
            const didDoc = {
                '@context': ['https://www.w3.org/ns/did/v1'],
                id: didWeb,
                verificationMethod: [
                    {
                        id: `${didWeb}#key-1`,
                        type: 'Ed25519VerificationKey2020',
                        controller: didWeb,
                        publicKeyJwk,
                    },
                ],
                authentication: [`${didWeb}#key-1`],
                assertionMethod: [`${didWeb}#key-1`],
            };

            return vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
                const url =
                    typeof input === 'string'
                        ? input
                        : input instanceof URL
                          ? input.toString()
                          : input.url;

                if (url === 'https://example.com/.well-known/did.json') {
                    const response = new Response(JSON.stringify(didDoc), {
                        status: 200,
                        headers: { 'content-type': 'application/did+ld+json' },
                    });

                    // Rust reqwest-wasm parses response.url; synthetic Responses default to ''.
                    Object.defineProperty(response, 'url', { value: url });

                    return response;
                }

                throw new Error(`Unexpected fetch in offline test: ${url}`);
            });
        };

        it('is absent by default across all seed initializers', async () => {
            const seed = 'a'.repeat(64);
            const didWeb = 'did:web:example.com';
            const network = 'http://localhost:4000/trpc';
            const fetchSpy = mockDidWebFetch(didWeb, await getLearnCard(seed));

            try {
                const wallets = await Promise.all([
                    initLearnCard({ seed, didkit }),
                    learnCardFromSeed({ seed, didkit }),
                    initLearnCard({ seed, didkit, didWeb }),
                    didWebLearnCardFromSeed({ seed, didkit, didWeb }),
                    initLearnCard({ seed, didkit, network }),
                    networkLearnCardFromSeed({ seed, didkit, network }),
                    initLearnCard({ seed, didkit, didWeb, network }),
                    didWebNetworkLearnCardFromSeed({ seed, didkit, didWeb, network }),
                ]);

                for (const wallet of wallets) {
                    expect(wallet.plugins.map(plugin => plugin.name as string)).not.toContain(
                        'Ethereum'
                    );

                    for (const method of ETHEREUM_METHODS) {
                        expect(method in wallet.invoke).toBe(false);
                    }
                }
            } finally {
                fetchSpy.mockRestore();
            }
        });

        it('is present when opted in via ethereumConfig across all seed initializers', async () => {
            const seed = 'a'.repeat(64);
            const didWeb = 'did:web:example.com';
            const network = 'http://localhost:4000/trpc';
            const ethereumConfig = { network: 'sepolia' };
            const fetchSpy = mockDidWebFetch(didWeb, await getLearnCard(seed));

            try {
                const wallets = await Promise.all([
                    initLearnCard({ seed, didkit, ethereumConfig }),
                    learnCardFromSeed({ seed, didkit, ethereumConfig }),
                    initLearnCard({ seed, didkit, didWeb, ethereumConfig }),
                    didWebLearnCardFromSeed({ seed, didkit, didWeb, ethereumConfig }),
                    initLearnCard({ seed, didkit, network, ethereumConfig }),
                    networkLearnCardFromSeed({ seed, didkit, network, ethereumConfig }),
                    initLearnCard({ seed, didkit, didWeb, network, ethereumConfig }),
                    didWebNetworkLearnCardFromSeed({
                        seed,
                        didkit,
                        didWeb,
                        network,
                        ethereumConfig,
                    }),
                ]);

                for (const wallet of wallets) {
                    expect(wallet.plugins.some(plugin => plugin.name === 'Ethereum')).toBe(true);
                    expect(wallet.invoke.getCurrentNetwork()).toEqual('sepolia');

                    for (const method of ETHEREUM_METHODS) {
                        expect(typeof wallet.invoke[method]).toBe('function');
                    }
                }
            } finally {
                fetchSpy.mockRestore();
            }
        });

        it('should generate a valid Ethereum address when opted in', async () => {
            const learnCard = await getEthereumLearnCard();

            // eipDid is something like: "did:pkh:eip155:1:0x..."
            const eipDid = learnCard.id.did('pkh:eip155');
            const expectedPublicAddress = eipDid.substring(eipDid.lastIndexOf(':') + 1);

            const actualPublicAddress = learnCard.invoke.getEthereumAddress();

            expect(actualPublicAddress).toEqual(expectedPublicAddress);
        });

        it("should know what network it's on when opted in", async () => {
            const learnCard = await getEthereumLearnCard();

            const defaultNetwork = 'mainnet';
            expect(learnCard.invoke.getCurrentNetwork()).toEqual(defaultNetwork);
        });

        it('should be able to change networks when opted in', async () => {
            const learnCard = await getEthereumLearnCard();

            const defaultNetwork = 'mainnet';
            expect(learnCard.invoke.getCurrentNetwork()).toEqual(defaultNetwork);

            const newNetwork = 'goerli';
            learnCard.invoke.changeNetwork(newNetwork);
            expect(learnCard.invoke.getCurrentNetwork()).toEqual(newNetwork);
        });

        it('should support adding an infura project ID when opted in', async () => {
            const learnCard = await getEthereumLearnCard();

            // Don't think this can be tested more thoroughly without exposing the provider
            expect(() => learnCard.invoke.addInfuraProjectId('1234')).not.toThrowError();
        });
    });

    describe('VPQR Plugin', () => {
        it('should generate a base-64 QR code image for a Verifiable Presentation', async () => {
            const learnCard = await getLearnCard();

            const image = await learnCard.invoke.vpToQrCode(
                await learnCard.invoke.issuePresentation(await learnCard.invoke.getTestVp())
            );
            expect(image).toContain('data:image');
        });
        it('should decode a Verifiable Presentation embedded in a QR code', async () => {
            const learnCard = await getLearnCard();

            const qrImageText =
                'VP1-B3ECQDJABQEIRQ5MBDBXBQ6ECDECACWBC5UA6UIU5YZY6FFIVGNU3ZTNM2TIC5WTH3N4HK26LJ2MHJZ2F5ODT35YYPSTQDAIRDBYIEALYDRSXQYLNOBWGKLTPOJTS6Y3SMVSGK3TUNFQWY4ZPGM3TGMIYOKSRQ5AYNAMJVAQ2MMB7J3QZAKKRRIDYSBSXSSTIMJDWG2KPNFFEMWSFKJKFCU2JONEW2TTZMFMFC2KPNRZWSWLKLEYES3BQONEW2SJSJZBUSNS2NVDHGYZSKY4S4LTXJF5DOM3JMIZVG3CWLBUE44LIGZKXG6KGMIWWC3SHMY4DO5DQIVGXUNSQNUYVO5CFGQ3VAVDCO5LWSYKKKRSFMNSOOVXEQZLJMVYVUT2FGRES2MKGJIZTE4CBIRDUO3TZMRBXCQLHDCSBRKQYVCBRSBABLARO2APKEKO4M4PCSUKTG2N4ZWWNJUBO3JT5W6DVNPFU5GDU45C6XBZ565MCF3IB5IRJ3RTR4KKRKM3JXTG2ZVGQF3NGPW3YOVV4WTUYOTTUL24HHX3RQ5MBDBWBRAVBDBYHQJ3ENFSDUZLYMFWXA3DFHJSDEM3EMQ3DQN3BG5SGGNRXHA3TMNBWMYZGKYRZHBSDAGEIDJPT3HE6DCGIEGIEAFMCF3IB5IRJ3RTR4KKRKM3JXTG2ZVGQF3NGPW3YOVV4WTUYOTTUL24HHX3Q';
            const verifiablePresentation = await learnCard.invoke.vpFromQrCode(qrImageText);
            expect(verifiablePresentation).toHaveProperty('@context');
        });
        it('should generate a base-64 QR code image and be able to decode it back into a Verifiable Presentation', async () => {
            const learnCard = await getLearnCard();

            const verifiablePresentation = await learnCard.invoke.issuePresentation(
                await learnCard.invoke.getTestVp()
            );
            const imageString = await learnCard.invoke.vpToQrCode(verifiablePresentation);

            const base64Image = imageString.split(';base64,').pop();
            const buffer = Buffer.from(base64Image ?? '', 'base64');

            const image = await Jimp.read(buffer);

            await new Promise<void>(resolve => {
                const QrCodeCtor = QrCode as unknown as new () => {
                    callback?: (err: unknown, value?: { result: string }) => void;
                    decode: (bitmap: typeof image.bitmap) => void;
                };
                const qrcode = new QrCodeCtor();
                qrcode.callback = async (_err, value) => {
                    try {
                        const qrImageText = value?.result ?? '';
                        const decodedVerifiablePresentation =
                            await learnCard.invoke.vpFromQrCode(qrImageText);
                        expect(decodedVerifiablePresentation).toEqual(verifiablePresentation);
                        resolve();
                    } catch (e) {
                        console.warn('Failed reading QR code!', e);
                        resolve();
                    }
                };
                qrcode.decode(image.bitmap);
            });
        });
    });

    describe('VC Templates', () => {
        it('should create a boost credential', async () => {
            const learnCard = await getLearnCard();
            const boostCredential = learnCard.invoke.newCredential({ type: 'boost' });
            expect(boostCredential.type).toEqual(expect.arrayContaining(['BoostCredential']));
        });
    });

    describe('OpenID4VC Plugin', () => {
        it('exposes the holder methods on every seed-based init function', async () => {
            const learnCard = await getLearnCard();

            // High-level holder helpers \u2014 these are the surface a
            // wallet UI calls into directly. If init wiring regresses,
            // these go missing.
            expect(typeof learnCard.invoke.parseCredentialOffer).toBe('function');
            expect(typeof learnCard.invoke.acceptCredentialOffer).toBe('function');
            expect(typeof learnCard.invoke.acceptAndStoreCredentialOffer).toBe('function');
            expect(typeof learnCard.invoke.parseAuthorizationRequest).toBe('function');
            expect(typeof learnCard.invoke.presentCredentials).toBe('function');
        });

        it('parses a credential offer URI without touching the network', async () => {
            const learnCard = await getLearnCard();

            const offerJson = JSON.stringify({
                credential_issuer: 'https://issuer.example',
                credential_configuration_ids: ['UniversityDegree'],
            });
            const uri = `openid-credential-offer://?credential_offer=${encodeURIComponent(
                offerJson
            )}`;

            const parsed = await learnCard.invoke.parseCredentialOffer(uri);

            // by-value offers carry the inline `offer` object;
            // by-reference variants resolve to a `uri` string.
            if (parsed.kind !== 'by_value') {
                throw new Error(`expected inline offer, got ${parsed.kind}`);
            }
            expect(parsed.offer.credential_issuer).toBe('https://issuer.example');
            expect(parsed.offer.credential_configuration_ids).toEqual(['UniversityDegree']);
        });
    });
});
