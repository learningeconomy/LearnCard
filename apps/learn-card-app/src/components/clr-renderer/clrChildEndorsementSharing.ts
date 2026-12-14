import {
    CLR_ENDORSEMENT_GRANT_TARGET_LIMIT,
    decodeBase64Url,
    encodeBase64Url,
    VCValidator,
    type VC,
    type VisibleClrEndorsementCounts,
} from '@learncard/types';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import type { ClrNormalizedModel } from 'learn-card-base/helpers/credentials/clr/types';
import { getSingleClrSubject } from 'learn-card-base/helpers/credentials/clr/selectors';
import { stringify } from 'learn-card-base/helpers/jsonHelpers';
import { z } from 'zod';
import {
    digestClrEndorsementValue,
    getSharedClrModels,
    getClrTargetsForModels,
    hexClrEndorsementDigest,
    type ClrChildEndorsementTarget,
} from './clrChildEndorsementTarget';
import { isClrKeyDid, ownsClrSubject, type ClrIdentityWallet } from './clrLearnerIdentity';

type Register = BespokeLearnCard['invoke']['registerClrEndorsementShare'];
type ReadVisible = BespokeLearnCard['invoke']['getVisibleClrEndorsements'];
type ReadVisibleCounts = BespokeLearnCard['invoke']['getVisibleClrEndorsementCounts'];
type WriteVisible = BespokeLearnCard['invoke']['setClrEndorsementVisibility'];

export type ClrEndorsementShareAccess = Omit<
    Parameters<ReadVisible>[0],
    'targetId' | 'capability' | 'accessToken'
> & {
    linkSecret: string;
    getBatches?: () => Promise<ReadonlyMap<string, number>>;
    getAccessToken?: (rejectedToken?: string) => Promise<string | undefined>;
};

const sharedEndorsement = z.object({
    endorsement: z.custom<VC>(value => VCValidator.safeParse(value).success),
    relationship: z.object({ label: z.string(), type: z.string() }).nullish(),
});
export type ClrChildSharedEndorsement = z.infer<typeof sharedEndorsement>;

// Reusing a capability replaces its grant. Keep batch zero compatible with existing links.
const deriveCapability = async (
    linkSecret: string,
    batch: number,
    subjectDid?: string
): Promise<string> =>
    hexClrEndorsementDigest(
        await digestClrEndorsementValue(
            subjectDid && isClrKeyDid(subjectDid)
                ? `share-access:${subjectDid}:${batch}`
                : batch
                  ? `share-access:${batch}`
                  : 'share-access',
            linkSecret
        )
    );

/** Only large bundles need a lookup. Counts and drawers share it for the lifetime of the snapshot. */
export const createClrEndorsementBatchLookup = (models: readonly ClrNormalizedModel[]) => {
    if (
        models.reduce((sum, model) => sum + model.records.length, 0) <=
        CLR_ENDORSEMENT_GRANT_TARGET_LIMIT
    )
        return undefined;

    const load = async () => {
        const batches = new Map<string, number>();
        const learners = new Set(models.map(model => model.collection.subjectId?.value));
        for (const learner of learners) {
            if (!learner) continue;
            const ids = await getClrTargetsForModels(models, learner);
            for (let i = CLR_ENDORSEMENT_GRANT_TARGET_LIMIT; i < ids.length; i++) {
                batches.set(ids[i], Math.floor(i / CLR_ENDORSEMENT_GRANT_TARGET_LIMIT));
            }
        }
        return batches;
    };
    let pending: ReturnType<typeof load> | undefined;
    return () => (pending ??= load());
};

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
    { linkSecret, getBatches, getAccessToken, passcode, share }: ClrEndorsementShareAccess,
    subjectDid?: string
) => {
    const readBatch = async (batch: number, ids: string[]) => {
        const capability = await deriveCapability(linkSecret, batch, subjectDid);
        return readWithShareAccess(getAccessToken, passcode, credentials =>
            wallet.invoke.getVisibleClrEndorsementCounts({
                share,
                ...credentials,
                capability,
                targetIds: ids,
            })
        );
    };
    const batches = await getBatches?.();
    if (!batches?.size && targetIds.length <= CLR_ENDORSEMENT_GRANT_TARGET_LIMIT)
        return readBatch(0, targetIds);

    const groups = new Map<number, string[]>();
    for (const [index, id] of targetIds.entries()) {
        const batch = batches
            ? (batches.get(id) ?? 0)
            : Math.floor(index / CLR_ENDORSEMENT_GRANT_TARGET_LIMIT);
        const group = groups.get(batch);
        if (group) group.push(id);
        else groups.set(batch, [id]);
    }
    const counts: VisibleClrEndorsementCounts = [];
    for (const [batch, ids] of groups) counts.push(...(await readBatch(batch, ids)));
    return counts;
};

/** Keep the read token distinct from the key that decrypts the immutable share. */
export const registerClrEndorsementShare = async (
    wallet: ClrIdentityWallet & { invoke: { registerClrEndorsementShare: Register } },
    access: ClrEndorsementShareAccess,
    credentials: readonly VC[],
    profileDid: string
): Promise<void> => {
    const models = getSharedClrModels(credentials);
    // A single bundle can contain both profile and controller records. Each subject
    // has its own batch numbering, so neither can replace the other's grant.
    const subjects = new Set(models.map(model => model.collection.subjectId?.value));
    for (const subjectDid of subjects) {
        if (!subjectDid || !(await ownsClrSubject(wallet, profileDid, subjectDid))) continue;
        const ids = await getClrTargetsForModels(models, subjectDid);
        for (let start = 0; start < ids.length; start += CLR_ENDORSEMENT_GRANT_TARGET_LIMIT) {
            await wallet.invoke.registerClrEndorsementShare({
                share: access.share,
                capability: await deriveCapability(
                    access.linkSecret,
                    start / CLR_ENDORSEMENT_GRANT_TARGET_LIMIT,
                    subjectDid
                ),
                targetIds: ids.slice(start, start + CLR_ENDORSEMENT_GRANT_TARGET_LIMIT),
            });
        }
    }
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
    { linkSecret, getBatches, getAccessToken, passcode, share }: ClrEndorsementShareAccess
): Promise<ClrChildSharedEndorsement[]> => {
    const batch = (await getBatches?.())?.get(target.id) ?? 0;
    const capability = await deriveCapability(linkSecret, batch, target.learnerDid);
    const ciphertexts = await readWithShareAccess(getAccessToken, passcode, credentials =>
        wallet.invoke.getVisibleClrEndorsements({
            share,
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
