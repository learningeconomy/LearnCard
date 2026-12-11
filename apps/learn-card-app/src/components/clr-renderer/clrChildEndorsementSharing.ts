import {
    CLR_ENDORSEMENT_GRANT_TARGET_LIMIT,
    decodeBase64Url,
    encodeBase64Url,
    VCValidator,
    type VC,
} from '@learncard/types';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import { getSingleClrSubject } from 'learn-card-base/helpers/credentials/clr/selectors';
import { stringify } from 'learn-card-base/helpers/jsonHelpers';
import { z } from 'zod';
import {
    digestClrEndorsementValue,
    getClrEndorsementTargetsForShare,
    hexClrEndorsementDigest,
    type ClrChildEndorsementTarget,
} from './clrChildEndorsementTarget';

type Register = BespokeLearnCard['invoke']['registerClrEndorsementShare'];
type ReadVisible = BespokeLearnCard['invoke']['getVisibleClrEndorsements'];
type ReadVisibleCounts = BespokeLearnCard['invoke']['getVisibleClrEndorsementCounts'];
type WriteVisible = BespokeLearnCard['invoke']['setClrEndorsementVisibility'];

export type ClrEndorsementShareAccess = Omit<
    Parameters<ReadVisible>[0],
    'targetId' | 'capability' | 'accessToken'
> & {
    linkSecret: string;
    getAccessToken?: (rejectedToken?: string) => Promise<string | undefined>;
};

const sharedEndorsement = z.object({
    endorsement: z.custom<VC>(value => VCValidator.safeParse(value).success),
    relationship: z.object({ label: z.string(), type: z.string() }).nullish(),
});
export type ClrChildSharedEndorsement = z.infer<typeof sharedEndorsement>;

const deriveCapability = async (linkSecret: string): Promise<string> =>
    hexClrEndorsementDigest(await digestClrEndorsementValue('share-access', linkSecret));

const readWithShareAccess = async <T>(
    getAccessToken: ClrEndorsementShareAccess['getAccessToken'],
    passcode: string | undefined,
    read: (credentials: { accessToken?: string; passcode?: string }) => Promise<T>
): Promise<T> => {
    const token = await getAccessToken?.();
    try {
        return await read(token !== undefined ? { accessToken: token } : { passcode });
    } catch (error) {
        if (
            !token ||
            !getAccessToken ||
            typeof error !== 'object' ||
            error === null ||
            !('data' in error) ||
            typeof error.data !== 'object' ||
            error.data === null ||
            !('code' in error.data) ||
            error.data.code !== 'UNAUTHORIZED'
        )
            throw error;
        const refreshed = await getAccessToken(token);
        if (!refreshed) throw error;
        return read({ accessToken: refreshed });
    }
};

/** Read the share's published counts without downloading each endorsement or repeating passcode checks. */
export const readSharedClrEndorsementCounts = async (
    wallet: { invoke: { getVisibleClrEndorsementCounts: ReadVisibleCounts } },
    targetIds: string[],
    { linkSecret, getAccessToken, passcode, ...access }: ClrEndorsementShareAccess
) => {
    const capability = await deriveCapability(linkSecret);
    return readWithShareAccess(getAccessToken, passcode, credentials =>
        wallet.invoke.getVisibleClrEndorsementCounts({
            ...access,
            ...credentials,
            capability,
            targetIds: targetIds.slice(0, CLR_ENDORSEMENT_GRANT_TARGET_LIMIT),
        })
    );
};

/** Keep the read token distinct from the key that decrypts the immutable share. */
export const registerClrEndorsementShare = async (
    invoke: { registerClrEndorsementShare: Register },
    access: ClrEndorsementShareAccess,
    credentials: readonly VC[],
    learnerDid: string
): Promise<void> => {
    const targetIds = (await getClrEndorsementTargetsForShare(credentials, learnerDid)).slice(
        0,
        CLR_ENDORSEMENT_GRANT_TARGET_LIMIT
    );
    if (!targetIds.length) return;
    await invoke.registerClrEndorsementShare({
        share: access.share,
        capability: await deriveCapability(access.linkSecret),
        targetIds,
    });
};

const getContentKey = async (target: ClrChildEndorsementTarget) =>
    crypto.subtle.importKey(
        'raw',
        await digestClrEndorsementValue('attachment', stringify(target.credential)),
        'AES-GCM',
        false,
        ['encrypt', 'decrypt']
    );

export const isEndorsementOfClrChild = (
    endorsement: unknown,
    targetId: string
): endorsement is VC =>
    VCValidator.safeParse(endorsement).success &&
    (endorsement as VC).type.includes('EndorsementCredential') &&
    getSingleClrSubject(endorsement as VC)?.id === targetId;

export const setSharedClrChildEndorsement = async (
    invoke: { setClrEndorsementVisibility: WriteVisible },
    target: ClrChildEndorsementTarget,
    endorsementId: string,
    entry: ClrChildSharedEndorsement | null
): Promise<void> => {
    let ciphertext: string | null = null;
    if (entry) {
        if (!isEndorsementOfClrChild(entry.endorsement, target.id)) {
            throw new Error('Endorsement does not match the signed child');
        }
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const key = await getContentKey(target);
        const plaintext = new TextEncoder().encode(JSON.stringify(sharedEndorsement.parse(entry)));
        const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
        const bytes = new Uint8Array(iv.length + sealed.byteLength);
        bytes.set(iv);
        bytes.set(new Uint8Array(sealed), iv.length);
        ciphertext = encodeBase64Url(bytes);
    }
    await invoke.setClrEndorsementVisibility({ targetId: target.id, endorsementId, ciphertext });
};

/** Fetch fresh projections for a single item; the signed CLR never contains them. */
export const readSharedClrChildEndorsements = async (
    wallet: {
        invoke: Pick<BespokeLearnCard['invoke'], 'getVisibleClrEndorsements' | 'verifyEndorsement'>;
    },
    target: ClrChildEndorsementTarget,
    { linkSecret, getAccessToken, passcode, ...access }: ClrEndorsementShareAccess
): Promise<ClrChildSharedEndorsement[]> => {
    const capability = await deriveCapability(linkSecret);
    const ciphertexts = await readWithShareAccess(getAccessToken, passcode, credentials =>
        wallet.invoke.getVisibleClrEndorsements({
            ...access,
            ...credentials,
            capability,
            targetId: target.id,
        })
    );
    if (!ciphertexts.length) return [];
    const key = await getContentKey(target);
    const decoder = new TextDecoder();
    const entries = await Promise.allSettled(
        ciphertexts.map(async ciphertext => {
            const bytes = decodeBase64Url(ciphertext);
            if (!bytes || bytes.length < 28) return undefined;
            const plaintext = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: new Uint8Array(bytes.subarray(0, 12)) },
                key,
                new Uint8Array(bytes.subarray(12))
            );
            const entry = sharedEndorsement.parse(JSON.parse(decoder.decode(plaintext)));
            if (!isEndorsementOfClrChild(entry.endorsement, target.id)) return undefined;
            const verification = await wallet.invoke.verifyEndorsement(entry.endorsement);
            return verification.errors.length || !verification.checks.includes('proof')
                ? undefined
                : entry;
        })
    );
    return entries.flatMap(result =>
        result.status === 'fulfilled' && result.value ? [result.value] : []
    );
};
