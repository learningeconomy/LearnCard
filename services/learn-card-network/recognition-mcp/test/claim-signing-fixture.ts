import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

import { initLearnCard } from '@learncard/init';
import { JWEValidator, UnsignedVCValidator } from '@learncard/types';

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : undefined;

const readRequestBody = async (request: IncomingMessage): Promise<unknown> => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
        chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};

export const startRecognitionClaimSigner = async (
    ownerDid: string,
    didkit: Uint8Array,
    knownWalletDids: string[] = []
) => {
    const localDid = /^did:web:(?:localhost|127\.0\.0\.1)%3a\d+(?=:|$)/i.exec(ownerDid)?.[0];
    if (!localDid) throw new Error('The signing fixture requires a loopback Brain owner DID');

    const signer = await initLearnCard({ seed: randomBytes(32).toString('hex'), didkit });
    const name = 'recognition';
    const did = signer.id.did();
    let successfulIssues = 0;

    const server = createServer(async (request, response) => {
        if (request.method !== 'POST' || request.url !== '/credentials/issue') {
            response.writeHead(404).end();
            return;
        }

        let body: Record<string, unknown> | undefined;
        try {
            body = asRecord(await readRequestBody(request));
        } catch {
            response.writeHead(400).end('Invalid signing request body');
            return;
        }

        const authority = asRecord(body?.signingAuthority);
        if (
            authority?.ownerDid !== ownerDid ||
            authority?.name !== name ||
            authority?.did !== did
        ) {
            response.writeHead(400).end('Unexpected signing authority');
            return;
        }

        const credential = UnsignedVCValidator.safeParse(body?.credential);
        const recipients = asRecord(body?.encryption)?.recipients;
        const isLocalRecipient = (recipient: unknown): recipient is string =>
            typeof recipient === 'string' &&
            (recipient.startsWith(`${localDid}:`) || knownWalletDids.includes(recipient));
        if (
            !credential.success ||
            (body?.encryption !== undefined &&
                (!Array.isArray(recipients) ||
                    !recipients.includes(ownerDid) ||
                    !recipients.every(isLocalRecipient)))
        ) {
            response.writeHead(400).end('Invalid credential or loopback encryption recipients');
            return;
        }

        try {
            const issuer = credential.data.issuer;
            const signed = await signer.invoke.issueCredential({
                ...credential.data,
                issuer: typeof issuer === 'string' ? did : { ...issuer, id: did },
            });

            // The SDK adds the signing authority as an encryption recipient, as LCA API does.
            const delivery = Array.isArray(recipients)
                ? JWEValidator.parse(
                      await signer.invoke.createDagJwe(signed, [...new Set(recipients)])
                  )
                : signed;
            const payload = JSON.stringify(delivery);
            successfulIssues++;
            response.writeHead(200, { 'content-type': 'application/json' }).end(payload);
        } catch {
            response
                .writeHead(500)
                .end('Signing fixture could not sign and encrypt the credential');
        }
    });

    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
    const { port } = server.address() as AddressInfo;

    return {
        endpoint: `http://127.0.0.1:${port}`,
        name,
        did,
        get successfulIssues() {
            return successfulIssues;
        },
        close: () =>
            new Promise<void>((resolve, reject) => {
                server.close(error => (error ? reject(error) : resolve()));
            }),
    };
};
