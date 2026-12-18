/**
 * Tests only: a self-signed P-256 TLS certificate built in memory (no openssl, no
 * checked-in keys), so CIMD fetches and the production-style e2e run over real https.
 * Pass `cert` as the client's `ca`.
 */
import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { isIP } from 'node:net';

const len = (n: number): Buffer => {
    if (n < 0x80) return Buffer.from([n]);
    const bytes: number[] = [];
    for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
    return Buffer.from([0x80 | bytes.length, ...bytes]);
};
const tlv = (tag: number, body: Buffer): Buffer =>
    Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const seq = (...items: Buffer[]) => tlv(0x30, Buffer.concat(items));
const set = (...items: Buffer[]) => tlv(0x31, Buffer.concat(items));
const oid = (dotted: string): Buffer => {
    const parts = dotted.split('.').map(Number);
    const out = [40 * parts[0]! + parts[1]!];
    for (const part of parts.slice(2)) {
        const chunk: number[] = [];
        let v = part;
        chunk.unshift(v & 0x7f);
        while ((v >>= 7) > 0) chunk.unshift((v & 0x7f) | 0x80);
        out.push(...chunk);
    }
    return tlv(0x06, Buffer.from(out));
};
const int = (value: Buffer) =>
    tlv(0x02, value[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), value]) : value);
const utf8 = (text: string) => tlv(0x0c, Buffer.from(text, 'utf8'));
const time = (date: Date) => {
    const iso = date.toISOString().replace(/[-:T]/g, '').slice(0, 14);
    return tlv(0x18, Buffer.from(`${iso}Z`, 'ascii')); // GeneralizedTime
};
const ipBytes = (ip: string): Buffer =>
    isIP(ip) === 4
        ? Buffer.from(ip.split('.').map(Number))
        : Buffer.from(
              ip
                  .split(':')
                  .flatMap(h => (h === '' ? [] : [h]))
                  .join('')
                  .padStart(32, '0'),
              'hex'
          );

export type TestTls = { key: string; cert: string };

export const createTestTls = (names: string[]): TestTls => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const ecdsaSha256 = seq(oid('1.2.840.10045.4.3.2'));
    const name = seq(set(seq(oid('2.5.4.3'), utf8('HCP OAuth test'))));
    const san = seq(
        ...names.map(entry =>
            isIP(entry) ? tlv(0x87, ipBytes(entry)) : tlv(0x82, Buffer.from(entry, 'ascii'))
        )
    );
    const extensions = tlv(
        0xa3,
        seq(
            seq(
                oid('2.5.29.19'),
                tlv(0x01, Buffer.from([0xff])),
                tlv(0x04, seq(tlv(0x01, Buffer.from([0xff]))))
            ),
            seq(oid('2.5.29.17'), tlv(0x04, san))
        )
    );
    const now = Date.now();
    const tbs = seq(
        tlv(0xa0, int(Buffer.from([2]))),
        int(Buffer.from(Array.from({ length: 8 }, () => Math.floor(Math.random() * 127) + 1))),
        ecdsaSha256,
        name,
        seq(time(new Date(now - 60_000)), time(new Date(now + 24 * 60 * 60 * 1000))),
        name,
        publicKey.export({ format: 'der', type: 'spki' }),
        extensions
    );
    const signature = sign('sha256', tbs, privateKey);
    const der = seq(tbs, ecdsaSha256, tlv(0x03, Buffer.concat([Buffer.from([0]), signature])));
    const cert = `-----BEGIN CERTIFICATE-----\n${der
        .toString('base64')
        .match(/.{1,64}/g)!
        .join('\n')}\n-----END CERTIFICATE-----\n`;
    return {
        key: createPrivateKey(privateKey.export({ format: 'pem', type: 'pkcs8' })).export({
            format: 'pem',
            type: 'pkcs8',
        }) as string,
        cert,
    };
};
