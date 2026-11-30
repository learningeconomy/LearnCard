import React from 'react';
import { IonIcon } from '@ionic/react';
import { codeSlashOutline } from 'ionicons/icons';
import { useHistory } from 'react-router-dom';
import { ModalTypes, switchedProfileStore, useGetProfile, useModal } from 'learn-card-base';

import { LearnCardRolesEnum } from '../onboarding/onboarding.helpers';
import * as m from '../../paraglide/messages.js';
import DeveloperRoleConfirmation from './DeveloperRoleConfirmation';
import CaretListItem from './CaretListItem';

const ProfileDeveloperProgram: React.FC = () => {
    const { data: profile, isPending, isError } = useGetProfile();
    const profileType = switchedProfileStore.use.profileType();
    const history = useHistory();
    const { closeAllModals, newModalWithToken, forceCloseModalByToken } = useModal();
    const isDeveloper =
        profile && 'role' in profile && profile.role === LearnCardRolesEnum.developer;

    const handleOpenProgram = (): void => {
        closeAllModals();
        history.push('/app-store/developer');
    };

    const handleBecomeDeveloper = (): void => {
        if (switchedProfileStore.get.profileType() === 'child' || profile?.type === 'child') return;
        // Shared with the dialog: block duplicate submits synchronously and native dismissal while saving.
        const saving = { current: false };
        const token = newModalWithToken(
            <DeveloperRoleConfirmation
                saving={saving}
                onClose={() => forceCloseModalByToken(token)}
            />,
            {
                className: '[--lc-gutter:24px] [&:is(aside)]:h-dvh! [&:is(aside)]:px-6!',
                sectionClassName:
                    'w-full! max-w-[420px]! max-h-full! [&:is(#center-modal>section)]:p-0! rounded-[20px]! shadow-[0_16px_48px_rgb(24_34_78/0.16)]!',
                onClose: () => !saving.current,
            },
            { desktop: ModalTypes.Center, mobile: ModalTypes.Center }
        );
    };

    if (profileType === 'child' || profile?.type === 'child' || isPending || isError || !profile) {
        return null;
    }

    return (
        <div className="[&>button]:focus-visible:outline-none [&>button]:focus-visible:ring-2 [&>button]:focus-visible:ring-emerald-500 [&>button]:focus-visible:rounded-[20px]">
            <CaretListItem
                icon={
                    <IonIcon
                        icon={codeSlashOutline}
                        aria-hidden="true"
                        className="block h-[30px] w-[30px] text-grayscale-900"
                    />
                }
                mainText={
                    isDeveloper
                        ? m['launchpad.becomeAnApp.developerProgram']()
                        : m['profile.developerProgram.chooseRole']()
                }
                onClick={isDeveloper ? handleOpenProgram : handleBecomeDeveloper}
            />
        </div>
    );
};

export default ProfileDeveloperProgram;
