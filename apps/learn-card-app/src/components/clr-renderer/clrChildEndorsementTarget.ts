import { ClrChildEndorsementTargetIdValidator, VCValidator, type VC } from '@learncard/types';
import { normalizeClrCredential } from 'learn-card-base/helpers/credentials/clr/normalize';
import { getSingleClrSubject } from 'learn-card-base/helpers/credentials/clr/selectors';
import type {
    ClrNormalizedModel,
    ClrNormalizedRecord,
} from 'learn-card-base/helpers/credentials/clr/types';
import { stringify } from 'learn-card-base/helpers/jsonHelpers';
import { isClrKeyDid, isClrProfileDid } from './clrLearnerIdentity';

const targetPrefix = 'urn:learncard:clr-child:sha256:';
const encoder = new TextEncoder();

export type ClrChildEndorsementTarget = { id: string; credential: VC; learnerDid: string };

export const isClrChildEndorsementTargetId = (value: unknown): value is string =>
    ClrChildEndorsementTargetIdValidator.safeParse(value).success;

export const digestClrEndorsementValue = (purpose: string, value: string) =>
    crypto.subtle.digest(
        'SHA-256',
        encoder.encode(`learncard:clr-endorsement:${purpose}:v1\0${value}`)
    );

export const hexClrEndorsementDigest = (digest: ArrayBuffer): string =>
    Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');

/** Only exact, independently signed records with one identifiable learner are requestable. */
export const getClrChildEndorsementTarget = async (
    credential: unknown,
    learnerDid?: string
): Promise<ClrChildEndorsementTarget | undefined> => {
    if (!VCValidator.safeParse(credential).success) return undefined;
    // Inspect the original object, not Zod's parsed copy, which can drop signed fields.
    const source = credential as VC;
    const subject = getSingleClrSubject(source);
    const did = subject?.id;
    if (
        typeof did !== 'string' ||
        (!isClrProfileDid(did) && !isClrKeyDid(did)) ||
        (learnerDid !== undefined && learnerDid !== did) ||
        !source.id ||
        !/^[a-z][a-z\d+.-]*:\S+$/i.test(source.id) ||
        (Array.isArray(source.proof) && !source.proof.length) ||
        !Array.isArray(source.type) ||
        source.type.some(
            type =>
                type === 'ClrCredential' ||
                type === 'EndorsementCredential' ||
                type === 'CertifiedBoostCredential'
        ) ||
        subject?.verifiableCredential != null
    )
        return undefined;

    const id =
        targetPrefix +
        hexClrEndorsementDigest(await digestClrEndorsementValue('target', stringify(source)));
    return { id, credential: source, learnerDid: did };
};

export const getClrRecordEndorsementTarget = (
    record: ClrNormalizedRecord | undefined,
    learnerDid?: string
): Promise<ClrChildEndorsementTarget | undefined> =>
    learnerDid &&
    record?.origins.some(origin => origin.kind === 'embeddedCredential' && !origin.definitionOnly)
        ? getClrChildEndorsementTarget(record.sourceCredential, learnerDid)
        : Promise.resolve(undefined);

export const getSharedClrModels = (credentials: readonly VC[]): ClrNormalizedModel[] =>
    credentials.flatMap(credential => {
        const source = credential.type?.includes('CertifiedBoostCredential')
            ? (credential.boostCredential as VC | undefined)
            : credential;
        return source?.type?.includes('ClrCredential') ? [normalizeClrCredential(source)] : [];
    });

export const getClrEndorsementTargetsForShare = (credentials: readonly VC[], learnerDid: string) =>
    getClrTargetsForModels(getSharedClrModels(credentials), learnerDid);

/** Registration and viewing must use the same signed snapshot order across the whole bundle. */
export const getClrTargetsForModels = async (
    models: readonly ClrNormalizedModel[],
    learnerDid: string
): Promise<string[]> => {
    const targets = await Promise.all(
        models.flatMap(model =>
            model.collection.subjectId?.value === learnerDid
                ? model.records.map(record => getClrRecordEndorsementTarget(record, learnerDid))
                : []
        )
    );
    return Array.from(new Set(targets.flatMap(target => (target ? [target.id] : []))));
};
