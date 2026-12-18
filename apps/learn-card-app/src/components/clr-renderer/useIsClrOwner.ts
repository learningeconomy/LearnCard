import { useEffect, useState } from 'react';
import { useGetCurrentLCNUser } from 'learn-card-base';
import { walletStore } from 'learn-card-base/stores/walletStore';
import { isClrKeyDid, ownsClrSubject } from './clrLearnerIdentity';

export const useIsClrOwner = (subjectDid?: string): boolean => {
    const { currentLCNUser } = useGetCurrentLCNUser();
    const profileDid = currentLCNUser && 'did' in currentLCNUser ? currentLCNUser.did : undefined;
    const wallet = walletStore.use.wallet();
    const [verified, setVerified] = useState<{
        wallet: typeof wallet;
        profileDid: string;
        subjectDid: string;
    }>();

    useEffect(() => {
        setVerified(undefined);
        if (!wallet || !profileDid || !subjectDid || !isClrKeyDid(subjectDid)) return;
        let active = true;
        void ownsClrSubject(wallet, profileDid, subjectDid).then(
            owned => {
                if (active && owned) setVerified({ wallet, profileDid, subjectDid });
            },
            () => {
                if (active) setVerified(undefined);
            }
        );
        return () => {
            active = false;
        };
    }, [wallet, profileDid, subjectDid]);

    return Boolean(
        subjectDid &&
        profileDid &&
        (subjectDid === profileDid ||
            (verified &&
                verified.wallet === wallet &&
                verified.profileDid === profileDid &&
                verified.subjectDid === subjectDid))
    );
};
