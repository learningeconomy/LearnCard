import React from 'react';
import { ModalTypes, useModal } from 'learn-card-base';

import DataSharingDrawer, { type DataSharingDrawerProps } from './DataSharingDrawer';

/**
 * Opens Amy's Data Sharing experience in a right-loading drawer on desktop
 * and a full-screen modal on mobile (ModalTypes.Right), returning to the exact
 * LearnCard profile/page spot when Close is tapped.
 */
export const useOpenDataSharingDrawer = () => {
    const { newModal, closeModal } = useModal({
        desktop: ModalTypes.Right,
        mobile: ModalTypes.Right,
    });

    return (props?: Omit<DataSharingDrawerProps, 'onClose'>) =>
        newModal(<DataSharingDrawer {...props} onClose={() => closeModal()} />);
};

export default useOpenDataSharingDrawer;
