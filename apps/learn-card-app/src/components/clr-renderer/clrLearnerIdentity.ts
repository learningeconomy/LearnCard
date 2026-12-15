import type { DidDocument } from '@learncard/types';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';

const webAuthority =
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?:%3a\d+)?$/i;

export const isClrProfileDid = (did: string): boolean => {
    const [scheme, method, authority, ...path] = did.split(':');
    if (scheme !== 'did' || method !== 'web' || !authority || !webAuthority.test(authority)) {
        return false;
    }

    // A service can have its own path (e.g. :brain). As in federation, the first
    // resource marker determines whether this is a user, app or manager DID.
    const resource = path.findIndex(
        part => part === 'users' || part === 'app' || part === 'manager'
    );
    return (
        path[resource] === 'users' &&
        resource === path.length - 2 &&
        path.every(part => part !== '.' && part !== '..' && /^[\w.~-]+$/.test(part))
    );
};
export const isClrKeyDid = (did: string): boolean => /^did:key:z[1-9A-HJ-NP-Za-km-z]+$/.test(did);

export type ClrIdentityWallet = {
    id: { did(method?: string): string };
    invoke: { resolveDid(did: string): Promise<DidDocument> };
};

/** A manager can authenticate for a switched profile without owning its personal credentials. */
export const isClrProfileController = async (
    invoke: ClrIdentityWallet['invoke'],
    profileDid: string,
    keyDid: string
): Promise<boolean> => {
    if (!isClrProfileDid(profileDid) || !isClrKeyDid(keyDid)) return false;
    const doc = await invoke.resolveDid(profileDid);
    if (doc.id !== profileDid) return false;
    return Array.isArray(doc.controller)
        ? doc.controller.includes(keyDid)
        : doc.controller === keyDid;
};

export const getClrLearnerProfile = async (
    wallet: BespokeLearnCard
): Promise<string | undefined> => {
    const profile = await wallet.invoke.getProfile();
    if (!profile || !('did' in profile) || !isClrProfileDid(profile.did)) return undefined;
    const active = wallet.id.did();
    if (active === profile.did) return profile.did;
    if (
        active !== wallet.id.did('key') ||
        !(await isClrProfileController(wallet.invoke, profile.did, active))
    )
        return undefined;
    return profile.did;
};

export const ownsClrSubject = async (
    wallet: ClrIdentityWallet,
    profileDid: string,
    subjectDid: string
): Promise<boolean> =>
    (isClrProfileDid(profileDid) && profileDid === subjectDid) ||
    (isClrKeyDid(subjectDid) &&
        wallet.id.did('key') === subjectDid &&
        (await isClrProfileController(wallet.invoke, profileDid, subjectDid)));
